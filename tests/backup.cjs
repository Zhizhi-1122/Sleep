// Exercise V2 export and restore entirely in memory. No WeChat or real user data.
const test = require('node:test')
const assert = require('node:assert/strict')
const {randomBytes} = require('node:crypto')
const backup = require('../utils/backup.js')
const dreams = require('../utils/dreams.js')
const at = (d,h,m=0)=>new Date(2024,1,d,h,m).getTime()
function record(id, d, h=23, duration=480, kind='night'){
  const sleepAt=at(d,h)
  return {id,sleepAt,wakeAt:duration==null?null:sleepAt+duration*60000,durationMin:duration,kind}
}
function sample(){
  return {
    user_settings:{earlySleep:1380,earlyWake:420},
    sleep_records:[
      {...record('s1',21),habits:['咖啡','阅读'],feeling:4,lateReason:'赶论文，等“最后一班车”',estimated:true},
      record('s2',22,14,32,'nap')
    ],
    notes:[{id:'note1',dateKey:'2024-02-21',text:'雨停了，夜空很亮。🌙',mood:'bright',createdAt:at(21,22),backfill:false}],
    ...dreams.demo(at(25,20))
  }
}
function setup(t, initial=sample()){
  const old=global.wx
  const storage=new Map(Object.entries(structuredClone(initial)))
  global.wx={
    getStorageSync:key=>structuredClone(storage.get(key)),
    setStorageSync:(key,value)=>storage.set(key,structuredClone(value)),
    removeStorageSync:key=>storage.delete(key),
    getRandomValues({length,success}){success({randomValues:Uint8Array.from(randomBytes(length)).buffer})},
    arrayBufferToBase64:buf=>Buffer.from(buf).toString('base64'),
    base64ToArrayBuffer:value=>Uint8Array.from(Buffer.from(value,'base64')).buffer
  }
  t.after(()=>{if(old===undefined)delete global.wx;else global.wx=old})
  return storage
}

test('JSON 文件完整保留四类数据和作息设置，口令及缓存不导出',t=>{
  const storage=setup(t)
  storage.set('reports',[{text:'未导出周报'}])
  storage.set('sync_token','未导出令牌')
  storage.set('accessCode','未导出访问码')
  const file=backup.file()
  assert.doesNotMatch(file,/未导出/)
  const parsed=JSON.parse(file)
  assert.equal(parsed.format,'moonrest-v2')
  assert.ok(Number.isSafeInteger(parsed.savedAt))
  const d=backup.read(file)
  assert.deepEqual(d,sample())
  assert.match(backup.describe(d),/睡眠 2.*星语 1.*梦境 8.*未来信 2/)
  assert.equal(backup.diary(),'2024-02-21\n雨停了，夜空很亮。🌙')
})

test('损坏文件、重复 ID、无效计时、越界标签或心情、无效梦境和未来信均不写入',t=>{
  setup(t)
  const before=backup.snapshot()
  const edits=[
    d=>d.user_settings.earlySleep=1440,
    d=>d.user_settings.earlyWake=-1,
    d=>delete d.sleep_records,
    d=>d.sleep_records.push({...d.sleep_records[0]}),
    d=>d.sleep_records[0].id='',
    d=>d.sleep_records[0].durationMin=12,
    d=>d.sleep_records[0].wakeAt=d.sleep_records[0].sleepAt-1,
    d=>d.sleep_records[0].kind='未知',
    d=>d.sleep_records[0].habits=['标签'.repeat(22)],
    d=>d.sleep_records[0].feeling=5,
    d=>d.sleep_records.push(record('a',23,22,null),record('b',24,23,null)),
    d=>d.notes[0].dateKey='20240121',
    d=>d.notes[0].dateKey='2026-02-31',
    d=>d.notes[0].dateKey=['2024-02-21'],
    d=>d.notes[0].text=42,
    d=>d.dreams[0].dateKey='2024-02-30',
    d=>d.dreams[0].tags=[false],
    d=>d.dreams[0].pinnedAt='不是时间',
    d=>d.dreams.find(r=>!r.pinnedAt).pinnedAt=at(25,18),
    d=>d.future_letters[0].unlockAt=d.future_letters[0].createdAt,
    d=>d.future_letters[0].text=''
  ]
  for(const edit of edits){
    const doc=JSON.parse(backup.file())
    edit(doc.data)
    assert.throws(()=>backup.read(JSON.stringify(doc)),String(edit))
  }
  for(const invalid of ['','{','null','[]','{"format":"another-app","data":{}}']) {
    assert.throws(()=>backup.read(invalid))
  }
  assert.throws(()=>backup.read('a'.repeat(7000000)),/大小/)
  assert.deepEqual(backup.snapshot(),before)
})

test('CSV 输出本地时间、BOM、逗号引号与换行，公式前缀转为文本',t=>{
  const d=sample()
  d.sleep_records[0].lateReason=' =测试,"引号"\n下一行'
  d.sleep_records[1].lateReason='+表格'
  d.sleep_records.push(record('s3',23,0,20),record('s4',23,18,null))
  d.sleep_records.reverse()
  setup(t,d)
  const csv=backup.csv()
  assert.equal(csv[0],'\ufeff')
  assert.ok(csv.startsWith('\ufeff"类型","记录开始","记录结束","时长（分钟）"'))
  const rows=csv.split('\r\n')
  assert.equal(rows.length,5)
  assert.equal(rows[1],'"夜间","2024-02-21 23:00","2024-02-22 07:00","480","咖啡、阅读","精神很好","\' =测试,""引号""\n下一行","是"')
  assert.equal(rows[2],'"小憩","2024-02-22 14:00","2024-02-22 14:32","32","","","\'+表格","否"')
  assert.match(rows[3],/"2024-02-23 00:00","2024-02-23 00:20"/)
  assert.match(rows[4],/"2024-02-23 18:00","",""/)
})

test('合并预览保留本机设置、同 ID、同一夜及正在打卡的数据，可反复合并',t=>{
  const current=sample()
  current.sleep_records.push(record('open-here',25,23,null))
  const cache=setup(t,current)
  cache.set('reports',[{id:'oldReport'}])
  const incoming=sample()
  incoming.user_settings.earlySleep=1220
  incoming.sleep_records=[
    record('s1',20),record('duplicate-night',22,1,410),record('duplicate-nap',22,14,40,'nap'),
    record('other-nap',22,15,40,'nap'),record('open-there',24,21,null),record('third',23)
  ]
  incoming.notes[0].text='相同 ID 的另一条记录'
  incoming.notes.push({...incoming.notes[0],id:'new-note',text:'同一天写的另一句。'})
  incoming.future_letters.push({...incoming.future_letters[1],id:'new-letter'})
  incoming.dreams.push({...incoming.dreams.find(r=>!r.pinnedAt),id:'new-dream'})
  const result=backup.plan(incoming)
  assert.deepEqual(backup.snapshot(),current)
  assert.equal(result.count,5)
  assert.equal(result.skipped,15)
  const merged=result.merged
  assert.deepEqual(merged.user_settings,current.user_settings)
  assert.deepEqual(merged.notes[0],current.notes[0])
  assert.deepEqual(merged.sleep_records.map(r=>r.id),['s1','s2','open-here','other-nap','third'])
  backup.restore(merged)
  assert.equal(cache.has('reports'),false)
  assert.deepEqual(backup.snapshot(),merged)
  assert.equal(backup.plan(incoming).count,0)
  assert.deepEqual(backup.read(backup.file()),merged)
})

test('梦屿合并优先本机收藏，新梦按挂起时间补空位，超出的记录保留正文',t=>{
  const current=sample()
  const basePins=dreams.pinned(current.dreams)
  delete basePins[2].pinnedAt
  setup(t,current)
  const incoming=sample()
  incoming.dreams=dreams.pinned(incoming.dreams).map((row,i)=>({
    ...row,id:'imported_'+i,pinnedAt:at(25,18)-i
  })).reverse()
  const original=structuredClone(incoming)
  const {merged,count}=backup.plan(incoming)
  assert.deepEqual(incoming,original)
  assert.deepEqual(backup.snapshot(),current)
  assert.equal(count,3)
  assert.equal(merged.dreams.length,current.dreams.length+3)
  assert.ok(dreams.validate('dreams',merged.dreams))
  backup.restore(merged)
  assert.deepEqual(dreams.pinned().map(d=>d.id),['imported_0',basePins[0].id,basePins[1].id])
  for(const row of original.dreams){
    const copy={...row}
    if(copy.id!=='imported_0')delete copy.pinnedAt
    assert.deepEqual(dreams.dreams().find(d=>d.id===row.id),copy)
  }
  assert.deepEqual(backup.read(backup.file()),merged)
  assert.equal(backup.plan(incoming).count,0)
  const more=sample()
  more.dreams=[{...basePins[0],id:'overflow'}]
  const full=backup.plan(more)
  assert.equal(full.count,1)
  assert.equal(full.merged.dreams.at(-1).pinnedAt,undefined)
  assert.deepEqual(dreams.pinned(full.merged.dreams),dreams.pinned())
})

test('旧版无收藏备份可直接恢复，替换恢复完整保留原有挂岛选择',t=>{
  setup(t)
  const saved=backup.file()
  const legacy=JSON.parse(saved)
  for(const row of legacy.data.dreams)delete row.pinnedAt
  backup.restore(backup.read(JSON.stringify(legacy)))
  assert.deepEqual(dreams.pinned(),[])
  assert.equal(dreams.dreams().length,legacy.data.dreams.length)
  backup.restore(backup.read(saved))
  assert.deepEqual(dreams.pinned(),dreams.pinned(sample().dreams))
})

test('同一晚的短误触不能挡住有效记录恢复，凌晨的日期按夜晚归属',t=>{
  const current=sample()
  current.sleep_records=[record('short',21,23,5)]
  setup(t,current)
  const incoming=sample()
  incoming.sleep_records=[record('real',22,1,420)]
  const result=backup.plan(incoming)
  assert.equal(result.count,1)
  const store=require('../utils/store.js')
  assert.deepEqual(store.nights(result.merged.sleep_records).map(r=>r.id),['real'])
  backup.restore(result.merged)
  assert.equal(backup.plan(incoming).count,0)
})

test('覆盖恢复能清空本地多余记录，保留无关配置，并在写入失败时回滚',t=>{
  const cache=setup(t)
  const incoming=sample()
  incoming.sleep_records=[record('replacement',24)]
  incoming.notes=[]
  incoming.dreams=[]
  incoming.future_letters=[]
  incoming.user_settings={earlySleep:1280,earlyWake:480}
  cache.set('pref','不应被覆盖')
  cache.set('reports',[{id:'keep'}])
  const baseline=structuredClone(cache)
  const original=wx.setStorageSync
  let once=true
  wx.setStorageSync=(key,value)=>{
    if(once && key==='dreams'){once=false;throw Error('模拟容量不足')}
    original(key,value)
  }
  assert.throws(()=>backup.restore(incoming),/回退/)
  assert.deepEqual(cache,baseline)
  backup.restore(incoming)
  assert.deepEqual(backup.snapshot(),incoming)
  assert.equal(cache.get('pref'),'不应被覆盖')
  assert.equal(cache.has('reports'),false)
})

test('备份加密与解密往返、错误密码及缺少随机源均有明确提示',async t=>{
  setup(t)
  const file=backup.file()
  const pass='独立测试口令-'+randomBytes(12).toString('hex')
  const encrypted=await backup.encrypt(file,pass)
  assert.match(encrypted,/^MOON2\.[a-zA-Z0-9+/]+=*$/)
  assert.ok(!encrypted.includes('雨停了') && !encrypted.includes(pass))
  assert.deepEqual(backup.read(await backup.decrypt(encrypted,pass)),sample())
  await assert.rejects(backup.decrypt(encrypted,'输入的备份密码不正确'),/解密失败/)
  await assert.rejects(backup.decrypt(encrypted,''),/密码/)
  await assert.rejects(backup.decrypt('非加密备份',pass),/不支持/)
  await assert.rejects(backup.encrypt(file,'太短'),/至少/)
  delete wx.getRandomValues
  await assert.rejects(backup.encrypt(file,pass),/加密/)
})

test('浏览器下载与导入、微信文件分享结束后清理临时文件',async t=>{
  setup(t)
  const file=backup.file()
  await assert.rejects(backup.save('empty.txt',''),/没有/)
  wx.downloadText=(name,text)=>({name,text})
  wx.importText=async()=>file
  assert.deepEqual(await backup.save('backup.json',file),{name:'backup.json',text:file})
  assert.deepEqual(backup.read(await backup.pick()),sample())
  delete wx.downloadText
  delete wx.importText
  const files=new Map()
  wx.env={USER_DATA_PATH:'sandbox'}
  wx.getFileSystemManager=()=>({
    writeFileSync:(path,text)=>files.set(path,text),unlinkSync:path=>files.delete(path),
    readFileSync:path=>files.get(path)
  })
  wx.shareFileMessage=({filePath,success,complete})=>{
    assert.equal(files.get(filePath),file)
    success('ok');complete()
  }
  assert.equal(await backup.save('backup.json',file),'ok')
  assert.equal(files.size,0)
  wx.shareFileMessage=({fail,complete})=>{fail();complete()}
  await assert.rejects(backup.save('backup.json',file),/未导出/)
  assert.equal(files.size,0)
  wx.chooseMessageFile=({success})=>success({tempFiles:[{path:'sandbox/large.json',size:9000000}]})
  await assert.rejects(backup.pick(),/太大/)
})


test('浏览器和无 WebCrypto 的原生兼容路径能互相恢复中文加密备份',async t=>{
  setup(t)
  const password='测试跨端备份-星河-123456'
  const file=backup.file()
  const web=await backup.encrypt(file,password)
  const before=['crypto','TextEncoder','TextDecoder'].map(k=>[k,Object.getOwnPropertyDescriptor(global,k)])
  let native
  try{
    for(const [k] of before)Object.defineProperty(global,k,{configurable:true,value:undefined})
    native=await backup.encrypt(file,password)
    assert.equal(await backup.decrypt(web,password),file)
  }finally{
    for(const [k,x] of before)if(x)Object.defineProperty(global,k,x);else delete global[k]
  }
  assert.equal(await backup.decrypt(native,password),file)
})

test('浏览器恢复仅提交已知数据字段，不覆盖连接凭证',t=>{
  setup(t)
  wx.webPreview=true
  let written
  wx.replaceRecords=o=>{written=o}
  backup.restore({...sample(),private_connections:{cloudKey:'错误密钥'},other:'无关字段'})
  assert.deepEqual(written,sample())
})
