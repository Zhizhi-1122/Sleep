import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { openStore } from './store.mjs'
import { createAnalyst } from './ai.mjs'
import { ApiError, DATA_LIMIT, fields, requireInput } from './validate.mjs'

const HOST = '127.0.0.1'
const defaultPage = fileURLToPath(new URL('../枕星月眠 V2.html', import.meta.url))
const defaultDir = fileURLToPath(new URL('./.data', import.meta.url))
const actionPaths = new Set([
  '/api/connect',
  '/api/pair/create','/api/pair/join','/api/pair/read','/api/pair/send',
  '/api/pair/retract','/api/pair/leave','/api/backup/create','/api/backup/read',
  '/api/backup/write','/api/backup/delete','/api/ai/analyze'
])
const minuteLimits = new Map([
  ['/api/pair/create',15],['/api/pair/join',12],['/api/pair/send',18],
  ['/api/backup/create',8],['/api/backup/write',12],['/api/backup/read',30],
  ['/api/ai/analyze',6]
])

function settings(env) {
  const port = Number(env.MOON_PORT ?? 41729)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('MOON_PORT 无效。')
  const access = env.MOON_ACCESS_CODE || ''
  if (access && !/^[!-~]{16,128}$/.test(access)) {
    throw new Error('MOON_ACCESS_CODE 应为 16 至 128 位非空格可见 ASCII 字符。')
  }
  const publicUrl = env.MOON_PUBLIC_ORIGIN ? new URL(env.MOON_PUBLIC_ORIGIN) : null
  if (publicUrl && (publicUrl.href !== publicUrl.origin+'/' || publicUrl.protocol !== 'https:' || !access)) {
    throw new Error('公开站点请同时配置纯 HTTPS 源地址和服务访问码。')
  }
  return { port, access, publicUrl, dir:resolve(env.MOON_DATA_DIR || defaultDir) }
}

function matchesAccess(actual, expected) {
  if (!expected) return true
  if (typeof actual !== 'string' || actual.length !== expected.length) return false
  const a = Buffer.from(actual), b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a,b)
}

function rateLimit() {
  // All traffic reaches this process through loopback. Never rely on forwarded IP headers.
  const counters = new Map()
  let epoch = Date.now()
  return path => {
    const t = Date.now()
    if (t-epoch >= 60_000 || t < epoch) { epoch=t; counters.clear() }
    for (const [key,limit] of [['total',300], [path,minuteLimits.get(path)]]) {
      if (!limit) continue
      const n = counters.get(key) || 0
      if (n >= limit) throw new ApiError(429,'操作较频繁，请稍等一分钟。','RATE_LIMITED')
      counters.set(key,n+1)
    }
  }
}

function readInput(req, limit) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '') ||
      (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')) {
    throw new ApiError(415,'请使用 UTF-8 JSON 请求。','JSON_ONLY')
  }
  const tooLarge = new ApiError(413,'请求内容过大。','TOO_LARGE')
  if (Number(req.headers['content-length']) > limit) throw tooLarge
  return new Promise((done,fail)=>{
    const chunks = []
    let n = 0
    req.on('data',chunk=>{
      n += chunk.length
      if (n > limit) {
        if (n - chunk.length <= limit) fail(tooLarge)
        return
      }
      chunks.push(chunk)
    })
    req.on('end',()=>{
      if (n > limit) return
      try {
        const value = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)))
        requireInput(value && typeof value === 'object' && !Array.isArray(value))
        done(value)
      } catch {
        fail(new ApiError(400,'无法读取 JSON 对象，请检查格式。'))
      }
    })
    req.on('error',()=>fail(new ApiError(400,'请求已中断。')))
  })
}

function reply(res,status,obj) {
  if (res.writableEnded || res.destroyed) return
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
  res.end(JSON.stringify(obj))
}

export async function listenMoon({ env=process.env, now=Date.now, fetchImpl=fetch, page=defaultPage }={}) {
  const cfg = settings(env)
  const analyst = createAnalyst(env,fetchImpl)
  const store = openStore(cfg.dir, now)
  const checkRate = rateLimit()
  const server = createServer({
    headersTimeout:10_000, requestTimeout:20_000, connectionsCheckingInterval:2000,
    keepAliveTimeout:5000, maxHeaderSize:8192
  },async (req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','SAMEORIGIN')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Vary','Origin')
    try {
      const host = req.headers.host
      const allowed = [HOST+':'+req.socket.localPort,'localhost:'+req.socket.localPort]
      if (cfg.publicUrl) allowed.push(cfg.publicUrl.host)
      const origin = req.headers.origin
      const localOrigin = host === cfg.publicUrl?.host ? cfg.publicUrl?.origin : 'http://'+host
      if (!allowed.includes(host) || (origin !== undefined && origin !== localOrigin)) {
        throw new ApiError(403,'请在同一站点使用服务。','ORIGIN_DENIED')
      }
      const path = req.url
      checkRate(path)
      if (path === '/' && ['HEAD','GET'].includes(req.method)) {
        let content
        try { content = await readFile(page) }
        catch { throw new ApiError(503,'请先在项目目录运行 node web/build.mjs。','BUILD_REQUIRED') }
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':content.length})
        res.end(req.method === 'HEAD' ? undefined : content)
        return
      }
      if (path === '/api/status' && req.method === 'GET') {
        return reply(res,200,{ok:true,ai:!!analyst,accessRequired:!!cfg.access})
      }
      if (!actionPaths.has(path)) throw new ApiError(404,'未找到该接口。','NOT_FOUND')
      if (req.method !== 'POST') throw new ApiError(405,'此接口只接受 POST。','METHOD')
      const input = await readInput(req,path === '/api/backup/write' ? DATA_LIMIT + 2048 : 8192)
      const code = req.headers['x-access-code'] ?? input.accessCode
      delete input.accessCode
      if (!matchesAccess(code,cfg.access)) throw new ApiError(401,'需要正确的服务访问码。','ACCESS_DENIED')
      if (path === '/api/connect') {
        fields(input,[])
        return reply(res,200,{ok:true,ai:!!analyst})
      }
      const [, ,area,action] = path.split('/')
      if (area === 'ai') {
        if (!analyst) throw new ApiError(503,'服务未配置 AI，请使用本地回顾。','AI_DISABLED')
        return reply(res,200,await analyst(input))
      }
      return reply(res,200,store[area](action,input))
    } catch (e) {
      if (!req.complete) { res.setHeader('Connection','close'); req.resume() }
      if (e instanceof ApiError) {
        if (e.status === 429) res.setHeader('Retry-After','60')
        return reply(res,e.status,{error:e.message, code:e.code})
      }
      return reply(res,500,{error:'暂时无法保存或读取数据，请稍后再试。',code:'INTERNAL'})
    }
  })
  server.maxConnections=64
  try {
    await new Promise((resolve,reject)=>{
      server.once('error',reject)
      server.listen(cfg.port,HOST,()=>{server.off('error',reject);resolve()})
    })
  } catch (e) { store.close(); throw e }
  const purge = setInterval(()=>{
    try { store.purge() }
    catch { console.warn('定期清理未完成，请检查存储目录。') }
  },5*60_000)
  purge.unref()
  const url = 'http://'+HOST+':'+server.address().port
  return {
    url,
    close:async ()=>{
      clearInterval(purge)
      await new Promise(done=>server.close(done))
      store.close()
    }
  }
}

if (import.meta.main) {
  try {
    const live=await listenMoon()
    console.log('枕星月眠 V2 已启动 '+live.url+'/')
    const stop=()=>live.close().then(()=>process.exit(0))
    process.once('SIGINT',stop)
    process.once('SIGTERM',stop)
  } catch (e) {
    console.error(e.code === 'EADDRINUSE' ? '端口已占用，请更换 MOON_PORT。' :
      e.message.startsWith('MOON_') || e.message.startsWith('公开站点') ? e.message :
        '服务启动失败，请检查 Node 版本、运行参数及数据目录。')
    process.exitCode=1
  }
}
