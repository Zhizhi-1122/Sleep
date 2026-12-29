// Node 24 only. Real loopback HTTP, isolated SQLite, synthetic records and an in-memory AI provider.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {randomBytes} = require('node:crypto')
const {DatabaseSync} = require('node:sqlite')
const service = import('../server/server.mjs')
const H = 3600000

async function fixture(t, extraEnv={}, fetchImpl=null) {
  const {listenMoon} = await service
  const parent=fs.realpathSync(path.join(__dirname,'..','server'))
  const dir=fs.mkdtempSync(path.join(parent,'.test-'))
  const page=path.join(dir,'fixture.html')
  const sql=path.join(dir,'moon.sqlite')
  fs.writeFileSync(page,'<!doctype html><title>枕星月眠 V2 测试</title>')
  let time=Date.UTC(2026,11,29,12,0)
  const now=()=>time
  const env={MOON_PORT:'0',MOON_DATA_DIR:dir,...extraEnv}
  const spawn=()=>listenMoon({env,page,now,fetchImpl:fetchImpl || (()=>{throw Error('No external calls allowed')})})
  let live
  t.after(async ()=>{
    await live?.close()
    assert.equal(path.dirname(fs.realpathSync(dir)),parent)
    assert.match(path.basename(dir),/^\.test-[\w-]+$/)
    // Only remove the files this fixture creates.
    for(const name of ['fixture.html','moon.sqlite','moon.sqlite-journal','moon.sqlite-shm','moon.sqlite-wal']){
      const file=path.join(dir,name)
      if(fs.existsSync(file))fs.unlinkSync(file)
    }
    fs.rmdirSync(dir)
  })
  live=await spawn()
  async function post(endpoint, body={}, status=200, headers={}) {
    const res=await fetch(live.url+'/api/'+endpoint,{
      method:'POST',headers:{'Content-Type':'application/json',Origin:live.url,...headers},
      body:JSON.stringify(body)
    })
    const v=await res.json()
    assert.equal(res.status,status,endpoint+' received '+res.status+' '+(v.error || ''))
    if(status>=400)assert.match(v.error,/[\u4e00-\u9fff]/)
    return v
  }
  return {
    post,SQL:sql,get url(){return live.url},advance(ms){time+=ms},now,
    async restart(){await live.close();live=await spawn()}
  }
}

test('服务仅提供首页和约定 API，拒绝无效来源、非 JSON 和超长输入', async t=>{
  const {url,post}=await fixture(t)
  const page=await fetch(url+'/')
  assert.match(await page.text(),/枕星月眠 V2 测试/)
  assert.deepEqual(await (await fetch(url+'/api/status')).json(),{ok:true,ai:false,accessRequired:false})
  const hidden=await fetch(url+'/server/.data/moon.sqlite')
  assert.equal(hidden.status,404)
  assert.equal((await post('pair/create',{},403,{Origin:'null'})).code,'ORIGIN_DENIED')
  assert.equal((await post('pair/create',{},403,{Origin:'https://other.invalid'})).code,'ORIGIN_DENIED')
  await post('pair/create',{},415,{'Content-Type':'text/plain'})
  await post('pair/read',{token:'a'.repeat(9000)},413)
  assert.equal((await post('ai/analyze',{summary:{}},503)).code,'AI_DISABLED')
  assert.equal((await post('pair/read',{token:'small'},404)).code,'TOKEN_INVALID')
})

test('连接校验可在无访问码时使用，启用访问码后拒绝漏填和错码，验证成功不授予后续会话',async t=>{
  const open=await fixture(t)
  assert.deepEqual(await open.post('connect'),{ok:true,ai:false})
  assert.equal((await fetch(open.url+'/api/connect')).status,405)
  await open.post('connect',{notes:'不该接收'},400)

  const key=randomBytes(20).toString('hex')
  const {url,post}=await fixture(t,{MOON_ACCESS_CODE:key})
  assert.deepEqual(await (await fetch(url+'/api/status')).json(),{ok:true,ai:false,accessRequired:true})
  assert.equal((await post('connect',{},401)).code,'ACCESS_DENIED')
  const wrong={'X-Access-Code':key.slice(0,-1)+'Z'}
  assert.equal((await post('connect',{},401,wrong)).code,'ACCESS_DENIED')
  assert.deepEqual(await post('connect',{},200,{'X-Access-Code':key}),{ok:true,ai:false})
  assert.equal((await post('pair/create',{},401)).code,'ACCESS_DENIED')
})

test('邀请码一次有效，双方各自点亮和撤回，断开后口令一齐作废',async t=>{
  const f=await fixture(t), post=f.post
  const {token:a,code,expiresAt}=await post('pair/create')
  assert.equal(expiresAt,f.now()+H/2)
  assert.match(code,/^[A-Z2-9]{8}$/)
  assert.match(a,/^[a-zA-Z0-9_-]{43}$/)
  assert.deepEqual(await post('pair/read',{token:a}),{paired:false,me:null,other:null,code,expiresAt})
  const {token:b}=await post('pair/join',{code:code.toLowerCase()})
  assert.notEqual(a,b)
  assert.equal((await post('pair/join',{code},404)).code,'INVITE_INVALID')
  await post('pair/send',{token:a,message:'月亮看着你。',diary:'不共享'},400)
  await post('pair/send',{token:a,message:'⭐'.repeat(81)},400)
  const one=await post('pair/send',{token:a,message:'月亮看着你。'})
  assert.deepEqual(one,{paired:true,code:'',expiresAt:0,me:{at:f.now(),message:'月亮看着你。'},other:null})
  f.advance(3*H)
  const both=await post('pair/send',{token:b,message:''})
  assert.deepEqual(both.other,one.me)
  assert.equal(both.me.message,'')
  await f.restart()
  const after=await post('pair/read',{token:a})
  assert.deepEqual(after.other,both.me)
  assert.equal((await post('pair/retract',{token:a})).me,null)
  assert.equal((await post('pair/read',{token:b})).other,null)
  await post('pair/send',{token:a,message:'晚安'})
  f.advance(18*H)
  const gone=await post('pair/read',{token:a})
  assert.equal(gone.me,null)
  assert.equal(gone.other,null)
  assert.deepEqual(await post('pair/leave',{token:b}),{ok:true})
  await post('pair/read',{token:a},404)
  await post('pair/read',{token:b},404)
})

test('邀请码失效与 90 天无分享的配对释放',async t=>{
  const f=await fixture(t)
  const first=await f.post('pair/create')
  f.advance(H/2)
  await f.post('pair/join',{code:first.code},404)
  await f.post('pair/read',{token:first.token},404)
  const second=await f.post('pair/create')
  await f.post('pair/join',{code:second.code})
  f.advance(90*24*H)
  await f.post('pair/read',{token:second.token},404)
  await f.restart()
  const db=new DatabaseSync(f.SQL,{readOnly:true})
  try { assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pairings').get().n,0) }
  finally { db.close() }
})

test('客户端密文往返和不同步令牌隔离，冲突不覆盖，删除需当前版本',async t=>{
  const f=await fixture(t),post=f.post
  const {token,version}=await post('backup/create')
  const {token:other}=await post('backup/create')
  assert.equal(version,0)
  assert.deepEqual(await post('backup/read',{token}),{version:0,data:null,updatedAt:f.now()})
  await post('backup/write',{token,version,data:'不应保存的原文'},400)
  await post('backup/write',{token,version,data:'MOON2.abc'},400)
  await post('backup/write',{token,version,data:'MOON2.'+'A'.repeat(1048576)},413)
  const previous=global.wx
  global.wx={
    getRandomValues({length,success}){success({randomValues:Uint8Array.from(randomBytes(length)).buffer})},
    arrayBufferToBase64:buf=>Buffer.from(buf).toString('base64'),
    base64ToArrayBuffer:str=>Uint8Array.from(Buffer.from(str,'base64')).buffer
  }
  t.after(()=>{if(previous)global.wx=previous;else delete global.wx})
  const vault=require('../utils/vault.js')
  const phrase=randomBytes(24).toString('hex')
  const sample=JSON.stringify({notes:[{text:'虚构的测试句子。'}]})
  const data=await vault.seal(sample,phrase)
  const stored=await post('backup/write',{token,version,data})
  assert.deepEqual(stored,{version:1,updatedAt:f.now()})
  assert.equal((await post('backup/write',{token,version,data},409)).code,'VERSION_CONFLICT')
  await post('backup/delete',{token,version},409)
  await f.restart()
  const restored=await post('backup/read',{token})
  assert.equal(restored.data,data)
  assert.equal(await vault.open(restored.data,phrase),sample)
  assert.equal((await post('backup/read',{token:other})).data,null)
  const db=new DatabaseSync(f.SQL,{readOnly:true})
  try {
    const raw=JSON.stringify(db.prepare('SELECT * FROM vaults').all())
    assert.ok(!raw.includes(sample) && !raw.includes('虚构') && !raw.includes(token) && !raw.includes(phrase))
  }finally{db.close()}
  assert.deepEqual(await post('backup/delete',{token,version:1}),{ok:true})
  await post('backup/read',{token},404)
})

test('同一版的并发上传只有一个成功',async t=>{
  const f=await fixture(t)
  const {token,version}=await f.post('backup/create')
  const data='MOON2.'+randomBytes(99).toString('base64')
  const send=()=>fetch(f.url+'/api/backup/write',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,version,data})
  }).then(res=>res.status)
  assert.deepEqual((await Promise.all([send(),send()])).sort(),[200,409])
})

test('访问码独立，超过建库频次返回限流；未设置访问码不能启用公开域名',async t=>{
  const {listenMoon}=await service
  await assert.rejects(listenMoon({env:{MOON_PUBLIC_ORIGIN:'https://example.invalid',MOON_PORT:'0'}}),/访问码/)
  const accessCode=randomBytes(20).toString('hex')
  const {url,post}=await fixture(t,{MOON_ACCESS_CODE:accessCode})
  assert.equal((await (await fetch(url+'/api/status')).json()).accessRequired,true)
  await post('pair/create',{},401)
  await post('pair/create',{accessCode})
  await post('pair/create',{},200,{'X-Access-Code':accessCode})
  for(let i=0;i<8;i++)await post('backup/create',{accessCode})
  assert.equal((await post('backup/create',{accessCode},429)).code,'RATE_LIMITED')
})

test('AI 模拟服务仅接收聚合项和白名单标签，不转发私信、访问码或原始日期',async t=>{
  const seen=[]
  const accessCode=randomBytes(20).toString('hex')
  const f=await fixture(t,{
    MOON_AI_URL:'https://example.invalid/v1/chat/completions',MOON_AI_MODEL:'fixture',
    MOON_AI_KEY:'fixture-key',MOON_ACCESS_CODE:accessCode
  },async (url,opts)=>{
    seen.push(JSON.parse(opts.body))
    return Response.json({choices:[{message:{content:'最近六晚作息接近。'}}]})
  })
  const summary={nights:6,avgBed:'23:15',avgDurationMin:455,weekdayCount:3,weekendCount:3,
    weekendShiftMin:6,feelingCount:4,refreshedCount:3,habits:[{label:'阅读',count:3,otherCount:3,bedShiftMin:12}]}
  const call=(values,status)=>f.post('ai/analyze',{accessCode,summary:values},status)
  assert.deepEqual(await f.post('connect',{},200,{'X-Access-Code':accessCode}),{ok:true,ai:true})
  assert.equal(seen.length,0)
  await call({...summary,notes:'私人内容'},400)
  await call({...summary,avgBed:'昨天'},400)
  await call({...summary,habits:[{...summary.habits[0],label:'自由输入'}]},400)
  await call({...summary,habits:[{...summary.habits[0],at:Date.now()}]},400)
  assert.equal(seen.length,0)
  assert.equal((await call(summary,200)).text,'最近六晚作息接近。')
  assert.equal(seen.length,1)
  assert.deepEqual(JSON.parse(seen[0].messages[1].content),summary)
  assert.ok(!JSON.stringify(seen).includes(accessCode))
  const records=Array.from({length:35},(_,i)=>{
    const sleepAt=new Date(2026,0,i+1,22,i).getTime()
    return {id:'private_'+i,sleepAt,wakeAt:sleepAt+480*60000,durationMin:480,
      lateReason:'私密事由',diary:'不传输的文字',habits:[i%2?'阅读':'运动'],feeling:i%4+1}
  })
  const actual=require('../utils/insights.js').summary(records)
  assert.equal(actual.nights,30)
  assert.equal(actual.habits.length,2)
  await call(actual,200)
  assert.deepEqual(JSON.parse(seen[1].messages[1].content),actual)
  assert.doesNotMatch(JSON.stringify(seen[1]),/private_|私密事由|不传输的文字|sleepAt|wakeAt/)
})
