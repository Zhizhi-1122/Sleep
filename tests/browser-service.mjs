// Run after "node web/build.mjs": node tests/browser-service.mjs
// Uses installed playwright-core + a local Chrome/Edge. Never connects to a running app.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { listenMoon } from '../server/server.mjs'

const tests = realpathSync(dirname(fileURLToPath(import.meta.url)))
const require = createRequire(import.meta.url)
const password = 'test-only-月光与薄雾-2026'
const failures = []
let browser, service

function launch() {
  const { chromium } = require('playwright-core')
  const executablePath = [
    process.env.MOON_CHROME,
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
  ].find(p => p && existsSync(p))
  return chromium.launch({ executablePath, headless:true, args:['--disable-background-networking'] })
}

// Overlap by one logical night (different IDs) and one note ID (different text).
function fixture(id) {
  const dates = id === 'A' ? [1,2,3] : [3,4,5]
  const sleep_records = dates.map(day => {
    const sleepAt = Date.UTC(2025, 0, day, id === 'A' ? 15 : 14)
    return {id:id+day, kind:'night', sleepAt, wakeAt:sleepAt+28800000, durationMin:480}
  })
  const notes = ['shared',id].map((key,i) => ({
    id:key, dateKey:'2025-01-0'+dates[i], createdAt:sleep_records[i].sleepAt,
    text:'虚构星语-'+id+'-'+key
  }))
  const user_settings = {earlySleep:id === 'A' ? 1320 : 1380, earlyWake:420}
  const data = {sleep_records,notes,user_settings,dreams:[],future_letters:[]}
  return Buffer.from(JSON.stringify({format:'moonrest-v2',savedAt:Date.UTC(2025,0,7),data}))
}

async function device(id,origin=service.url) {
  const context = await browser.newContext({
    viewport:{width:1440,height:960}, locale:'zh-CN', timezoneId:'Asia/Shanghai',
    serviceWorkers:'block', reducedMotion:'reduce'
  })
  context.setDefaultTimeout(8000)
  await context.route('**/*', route => {
    if (route.request().url().startsWith(origin+'/')) return route.continue()
    failures.push('外部请求已阻止')
    return route.abort()
  })
  const page = await context.newPage()
  const calls = []
  context.on('weberror', e => failures.push(id+' '+e.error().message))
  context.on('request', req => {
    const url = new URL(req.url())
    if (!url.pathname.startsWith('/api/')) return
    const path = url.pathname.slice(5)
    calls.push(path)
    const body = req.postData() || ''
    if (path === 'connect' && (req.method() !== 'POST' || body !== '{}')) {
      failures.push(id+' 连接校验不应在消息体传递访问码或记录')
    }
    if (url.search || path.startsWith('ai/') || body.includes(password) || body.includes('虚构星语')) {
      failures.push(id+' 检测到非预期数据发送')
    }
    if (path === 'backup/write') {
      const dto = req.postDataJSON()
      if (Object.keys(dto).sort().join() !== 'data,token,version' || !/^MOON2\.[A-Za-z0-9+/]+=*$/.test(dto.data)) {
        failures.push(id+' 上传格式异常')
      }
    }
  })
  const pageResponse = await page.goto(origin+'/')
  assert.equal(pageResponse.status(),200,'请先用 node web/build.mjs 生成 V2 页面')
  await page.locator('[data-source="own"]').click()
  await page.locator('[data-tab="me"]').click()
  return controls(page,id,calls,origin)
}

async function controls(page,id,calls,origin=service.url) {
  const frame = page.frameLocator('#mini')
  const el = selector => frame.locator(selector)
  const open = async panel => {
    await el('[data-id="'+panel+'"]').click()
    await el('.m-overlay').waitFor()
  }
  const close = async () => {
    await el('.m-back').click()
    await el('.m-overlay').waitFor({state:'detached'})
  }
  const button = name => frame.getByRole('button',{name,exact:true}).click()
  const field = (name,value) => el('[data-field="'+name+'"]').fill(value)
  const expectText = (selector,pattern) => el(selector).filter({hasText:pattern}).first().waitFor()
  const note = pattern => expectText('.m-note',pattern)
  const action = name => el('[data-action="'+name+'"]').click()
  const confirm = async text => {
    const modal = el('dialog.wxp-dialog[open]')
    await modal.getByRole('button',{name:text,exact:true}).click()
    await modal.waitFor({state:'detached'})
  }
  const confirmed = async (name,text) => { await action(name); await confirm(text) }
  const api = async (path,trigger,status=200) => {
    const [res] = await Promise.all([
      page.waitForResponse(origin+'/api/'+path), trigger()
    ])
    assert.equal(res.status(),status,id+' '+path)
  }
  const connect = () => el('.m-overlay button').filter({hasText:'连接服务'}).click()
  await el('[data-id="pair"]').waitFor()
  return {page,id,el,open,close,button,field,expectText,note,action,confirm,confirmed,api,calls,connect}
}

async function prepare(d) {
  await d.open('vault')
  const [chooser] = await Promise.all([d.page.waitForEvent('filechooser'), d.button('选择备份并预览')])
  await chooser.setFiles({name:'synthetic.json',mimeType:'application/json',buffer:fixture(d.id)})
  await d.el('[data-op="replace"]').click()
  await d.confirm('确认')
  await d.note(/恢复完成/)
  await d.close()
  await d.open('ai')
  const time = d.id === 'A' ? '23:00' : '22:00'
  await d.expectText('.m-prose',new RegExp('3 晚.*'+time))
  await d.el('.m-link').click()
  const summary = JSON.parse(await d.el('.m-code').innerText())
  assert.equal(summary.nights,3)
  assert.equal(summary.avgDurationMin,480)
  assert.equal(summary.avgBed,time)
  assert.ok(!JSON.stringify(summary).includes('虚构星语'))
  assert.deepEqual(d.calls,[],'本地回顾和文件恢复不应发起服务请求')
  await d.connect()
  await d.expectText('.m-desc',/尚未配置 AI/)
  assert.deepEqual(d.calls,['status','connect'])
  await d.close()
  await d.open('pair')
}

async function pair(a,b) {
  await a.api('pair/create',()=>a.action('create'))
  const code = await a.el('.m-invite').innerText()
  assert.match(code,/^[A-Z0-9]{8}$/)
  await b.field('joinCode',code)
  await b.api('pair/join',()=>b.confirmed('join','加入'))
  const refresh = (d,status) => d.api('pair/read',()=>d.button('刷新星空'),status)
  await b.expectText('.pair-box',/等一颗星亮起/)
  await refresh(a)
  await a.expectText('.pair-box',/等一颗星亮起/)
  await a.field('message','晚安，明天见 🌙')
  await a.api('pair/send',()=>a.action('send'))
  await a.note(/晚安星已亮起/)
  await refresh(b)
  await b.expectText('.pair-box',/晚安，明天见 🌙/)
  await b.api('pair/send',()=>b.action('send'))
  await b.note(/晚安星已亮起/)
  await refresh(a)
  await a.expectText('.pair-box',/晚安，愿你做个好梦/)
  await a.api('pair/retract',()=>a.action('retract'))
  await a.expectText('.pair-box',/你还没有送出晚安/)
  await refresh(b)
  await b.expectText('.pair-box',/等一颗星亮起/)
  assert.doesNotMatch(await b.el('.pair-box').innerText(),/明天见/)
  await b.api('pair/leave',()=>b.confirmed('leave','解除'))
  await b.note(/已解除/)
  await refresh(a,404)
  await a.note(/失效/)
  for (const d of [a,b]) {
    await d.el('[data-action="create"]').waitFor()
    await d.close()
    await d.open('cloud')
  }
}

async function backup(a,b) {
  const upload = async (d,status=200) => {
    await d.field('password',password)
    await d.api('backup/write',()=>d.confirmed('write','上传'),status)
    await d.note(status === 200 ? /加密备份已上传/ : /另一台设备已更新/)
  }
  const read = async (d,key=password,status=200) => {
    await d.field('password',key)
    await d.api('backup/read',()=>d.action('read'),status)
  }
  const remove = (d,status=200) => d.api('backup/delete',()=>d.confirmed('delete','删除'),status)

  await a.api('backup/create',()=>a.action('create'))
  const token = await a.el('.m-code').innerText()
  assert.ok(/^[a-zA-Z0-9_-]{43}$/.test(token))
  await b.field('syncToken',token)
  await b.api('backup/read',()=>b.action('link'))
  await b.expectText('.m-caption',/第 0 版/)
  await upload(a)
  await a.expectText('.m-caption',/第 1 版/)
  await upload(b,409)
  await read(b,'test-wrong-password')
  await b.note(/解密失败/)
  assert.equal(await b.el('[data-op="merge"]').count(),0)
  await read(b)
  await b.expectText('.m-prose',/新增 3 条.*冲突记录 2 条/)
  await b.el('[data-op="merge"]').click()
  await b.confirm('确认')
  await b.note(/恢复完成/)
  await upload(b)
  await b.expectText('.m-caption',/第 2 版/)
  await remove(a,409)
  await a.note(/另一台设备已更新/)
  await read(a)
  await a.expectText('.m-desc',/睡眠 5.*星语 3/)
  await a.button('取消恢复')
  await remove(a)
  await a.note(/已断开空间/)
  await read(b,password,404)
  await b.note(/失效/)

  // Verify the surviving local records through the public file export, without
  // reading the frame's private page state or the browser's credential store.
  await b.close()
  await b.open('vault')
  await b.el('[data-id="json"]').click()
  const [download] = await Promise.all([b.page.waitForEvent('download'), b.confirm('导出')])
  const raw = readFileSync(await download.path(),'utf8')
  assert.ok(!raw.includes(token) && !raw.includes(password))
  const {data} = JSON.parse(raw)
  assert.deepEqual(data.sleep_records.map(x=>x.id).sort(),['A1','A2','B3','B4','B5'])
  assert.equal(data.notes.length,3)
  assert.equal(data.notes.find(x=>x.id==='shared').text,'虚构星语-B-shared')
  assert.equal(data.user_settings.earlySleep,1380)
}

async function companion(a) {
  await a.close()
  await a.page.locator('[data-source="demo"]').click()
  await a.expectText('.m-footer',/示例模式/)
  await a.open('pair')
  await a.connect()
  await a.api('pair/create',()=>a.action('create'))
  const code = await a.el('.m-invite').innerText()
  const [popup] = await Promise.all([
    a.page.context().waitForEvent('page'), a.button('另开示例窗口体验双人晚安')
  ])
  const peer = await controls(popup,'示例同伴',a.calls)
  await peer.expectText('.m-footer',/示例模式/)
  await peer.open('pair')
  await peer.connect()
  await peer.field('joinCode',code)
  await peer.api('pair/join',()=>peer.confirmed('join','加入'))
  await peer.expectText('.pair-box',/等一颗星亮起/)
  await peer.api('pair/send',()=>peer.action('send'))
  await peer.note(/晚安星已亮起/)
  await a.api('pair/read',()=>a.button('刷新星空'))
  await a.expectText('.pair-box',/晚安，愿你做个好梦/)
  await a.api('pair/leave',()=>a.confirmed('leave','解除'))
  await a.note(/已解除/)
  await popup.close()
}

async function checkAccess(dir) {
  const key = 'browser-service-fixture-code'
  const guarded = await listenMoon({
    env:{MOON_PORT:'0',MOON_DATA_DIR:join(dir,'guarded'),MOON_ACCESS_CODE:key}
  })
  try {
    const d = await device('访问码',guarded.url)
    await d.open('config')
    await d.connect()
    await d.note(/访问码/)
    await d.field('access',key+'-wrong')
    await d.api('connect',d.connect,401)
    await d.note(/访问码/)
    assert.equal(await d.el('.m-live').count(),0,'错误访问码不能显示已连接')
    await d.field('access',key)
    await d.api('connect',d.connect)
    await d.expectText('.m-live',/服务已连接/)
    await d.page.context().close()
  } finally {
    await guarded.close()
  }
}

const dir = mkdtempSync(join(tests,'.browser-service-'))
try {
  for(const key of ['TMPDIR','TMP','TEMP']) process.env[key] = dir
  service = await listenMoon({
    env:{MOON_PORT:'0',MOON_DATA_DIR:join(dir,'service')},
    fetchImpl:async () => {failures.push('外部模型请求已阻止');throw Error('offline')}
  })
  browser = await launch()
  const [a,b] = await Promise.all([device('A'),device('B')])
  await Promise.all([prepare(a),prepare(b)])
  console.log('✓ 两个独立浏览器上下文，导入测试文件，本地回顾无联网，未配置 AI')
  await pair(a,b)
  console.log('✓ 邀请、加入、双向晚安、撤回、解除、旧连接失效')
  await backup(a,b)
  console.log('✓ 空间创建与关联、加密读写、错误密码、冲突合并、过期版本保护、删除后保留本机数据')
  await companion(a)
  console.log('✓ 同机示例窗口独立加入、点亮、刷新、解除')
  await checkAccess(dir)
  console.log('✓ 独立服务缺码提示、错码保持断开、正确码才显示已连接')
  assert.deepEqual(failures,[])
} catch (e) {
  if (failures.length) console.error(failures.slice(0,6))
  throw e
} finally {
  await browser?.close()
  await service?.close()
  const actual = realpathSync(dir)
  assert.equal(dirname(actual),tests)
  assert.match(basename(actual),/^\.browser-service-[a-zA-Z0-9]{6}$/)
  rmSync(actual,{recursive:true,maxRetries:5,retryDelay:200})
}
