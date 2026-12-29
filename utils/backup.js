const store=require('./store.js')
const dreams=require('./dreams.js')
const settings=require('./settings.js')
const vault=require('./vault.js')
const keys=['sleep_records','notes','dreams','future_letters']
const labels=['睡眠','星语','梦境','未来信']
const fmt='moonrest-v2'
function snapshot(){
  const data={user_settings:settings.getSettings()}
  for(const k of keys)data[k]=wx.getStorageSync(k)||[]
  return data
}
function describe(data){return keys.map((k,i)=>labels[i]+' '+data[k].length).join('  ·  ')}
function file(){return JSON.stringify({format:fmt,savedAt:Date.now(),data:snapshot()})}
function check(ok,msg){if(!ok)throw Error(msg||'备份内容有误，未写入数据')}
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<253402300800000
const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_:-]{1,96}$/.test(s)
function read(text){
  check(text.length<7000000,'备份超过本地恢复大小限制')
  let doc
  try{doc=JSON.parse(text)}catch(e){throw Error('请使用本应用导出的 JSON 或加密备份')}
  check(doc&&doc.format===fmt&&doc.data,'这个文件不是枕星月眠 V2 备份')
  const d=doc.data, s=d.user_settings
  check(s && [s.earlySleep,s.earlyWake].every(n=>Number.isInteger(n)&&n>=0&&n<1440))
  for(const k of keys){
    check(Array.isArray(d[k])&&d[k].length<=20000)
    const ids=new Set()
    for(const r of d[k]){
      check(r && idOk(r.id) && !ids.has(r.id))
      ids.add(r.id)
      if(k==='sleep_records'){
        check(stamp(r.sleepAt) && r.sleepAt>=new Date(1970,0,1).getTime() && r.sleepAt<Date.now()+366*86400000)
        if(r.wakeAt!=null){
          check(stamp(r.wakeAt)&&r.wakeAt>=r.sleepAt&&Number.isFinite(r.durationMin))
          check(Math.abs((r.wakeAt-r.sleepAt)/60000-r.durationMin)<=1)
        }else check(r.durationMin==null)
        if(r.kind!=null)check(['nap','night'].includes(r.kind))
        if(r.habits!=null)check(Array.isArray(r.habits)&&r.habits.length<=25&&r.habits.every(x=>typeof x==='string'&&x.length<30))
        if(r.feeling!=null)check(Number.isInteger(r.feeling)&&r.feeling>=0&&r.feeling<=4)
        if(r.lateReason!=null)check(typeof r.lateReason==='string')
      }else if(k==='notes'){
        check(typeof r.text==='string'&&stamp(r.createdAt)&&typeof r.dateKey==='string'&&dreams.isDate(r.dateKey))
        check(!r.mood || typeof r.mood==='string')
      }else check(k==='dreams'?dreams.isDream(r):dreams.isLetter(r))
    }
  }
  check(d.sleep_records.filter(r=>!r.wakeAt).length<=1,'文件里有多条进行中的打卡')
  check(d.dreams.filter(r=>r.pinnedAt).length<=dreams.PIN_LIMIT,'备份中挂在岛上的梦超过了上限')
  return d
}
// 本机已挂的梦优先。只把新梦中最近挂起的几场放进空位，其余完整留在梦境日历中。
function mergePins(local, rows){
  const free=dreams.PIN_LIMIT-dreams.pinned(local).length
  const allowed=new Set(dreams.pinned(rows.slice(local.length)).slice(0,free).map(r=>r.id))
  return rows.map((row,i)=>{
    if(i<local.length || !row.pinnedAt || allowed.has(row.id))return row
    const unpinned=Object.assign({},row)
    delete unpinned.pinnedAt
    return unpinned
  })
}
// A merge always keeps the current record on ID, night or open-session conflicts.
function plan(incoming,base=snapshot()){
  let count=0, skipped=0
  const merged={user_settings:base.user_settings}
  for(const k of keys){
    const keep=base[k].slice(),ids=new Set(keep.map(x=>x.id))
    const night=x=>!x.wakeAt?'open':store.isNap(x)?'nap'+x.sleepAt:store.isNight(x)?store.nightKey(x.sleepAt):'short'+x.id
    const known=new Set(k==='sleep_records'?keep.map(night):[])
    for(const r of incoming[k]){
      if(ids.has(r.id)||(k==='sleep_records'&&known.has(night(r)))){skipped++;continue}
      keep.push(r);count++
    }
    merged[k]=k==='dreams'?mergePins(base[k],keep):keep
  }
  return {merged,count,skipped}
}
function legacy(){
  const old=wx.readLegacy()
  check(old && (Array.isArray(old.sleep_records)||Array.isArray(old.notes)),'旧版暂时没有可迁移的记录')
  const data={sleep_records:old.sleep_records||[],notes:old.notes||[],dreams:[],future_letters:[],
    user_settings:old.user_settings||{earlySleep:1410,earlyWake:450}}
  return JSON.stringify({format:fmt,savedAt:Date.now(),data})
}
function restore(d){
  if(wx.webPreview && wx.replaceRecords){
    const safe={}
    for(const k of keys.concat('user_settings'))safe[k]=d[k]
    return wx.replaceRecords(safe)
  }
  const old=snapshot(),reports=wx.getStorageSync('reports')||[]
  const write=data=>{for(const k of keys.concat('user_settings'))wx.setStorageSync(k,data[k])}
  try{write(d);wx.removeStorageSync('reports')}
  catch(e){write(old);wx.setStorageSync('reports',reports);throw Error('空间不足，恢复未完成，已回退')}
}
function csv(){
 const esc=x=>{let v=String(x==null?'':x);if(/^[\s]*[=+@-]/.test(v))v="'"+v;return '"'+v.replace(/"/g,'""')+'"'}
 const rows=[['类型','记录开始','记录结束','时长（分钟）','标签','晨间感受','晚睡原因','估算']]
 for(const r of store.getRecords()){
   const date=t=>t?[store.nightKey(new Date(t).setHours(12)),store.fmtTime(t)].join(' '):''
   rows.push([store.isNap(r)?'小憩':'夜间',date(r.sleepAt),date(r.wakeAt),r.durationMin,(r.habits||[]).join('、'),['','很困','一般','还不错','精神很好'][r.feeling||0],r.lateReason,r.estimated?'是':'否'])
 }
 return '\ufeff'+rows.map(row=>row.map(esc).join(',')).join('\r\n')
}
function diary(){return (wx.getStorageSync('notes')||[]).map(n=>n.dateKey+'\n'+n.text).join('\n\n')}
async function save(name,text){
 if(!text)throw Error('还没有可导出的内容')
 if(wx.downloadText)return wx.downloadText(name,text)
 if(!wx.shareFileMessage)throw Error('此微信版本不支持导出，请在手机微信新版尝试')
 const fs=wx.getFileSystemManager(),filePath=wx.env.USER_DATA_PATH+'/'+name
 fs.writeFileSync(filePath,text,'utf8')
 return new Promise((resolve,reject)=>wx.shareFileMessage({filePath,fileName:name,success:resolve,fail:()=>reject(Error('文件未导出')),complete(){try{fs.unlinkSync(filePath)}catch(e){}}}))
}
function pick(){
 if(wx.importText)return wx.importText()
 return new Promise((resolve,reject)=>wx.chooseMessageFile({count:1,type:'file',success:r=>{
   try{const file=r.tempFiles[0];check(file.size<=8000000,'文件太大');resolve(wx.getFileSystemManager().readFileSync(file.path,'utf8'))}catch(e){reject(e)}
 },fail:()=>reject(Error('已取消选择'))}))
}
module.exports={legacy,snapshot,describe,file,read,plan,restore,csv,diary,save,pick,encrypt:vault.seal,decrypt:vault.open}
