// 周报由有效主睡眠推导。历史补录、删除、作息标准变化后重新生成，保留读信状态。
const store = require('./store.js')
const settings = require('./settings.js')
const insights = require('./insights.js')
const {clockText:clock,durText} = require('./portrait.js')

const KEY = 'reports'
const MIN_NIGHTS = 4
const WD = ['周日','周一','周二','周三','周四','周五','周六']
const CN = '零一二三四五六七八九'
function cn(n) {
  if (n<10) return CN[n]
  if (n<100) return (n<20 ? '' : CN[Math.floor(n/10)])+'十'+(n%10?CN[n%10]:'')
  return ''+n
}
function md(ts) {
  const d = new Date(ts)
  return (d.getMonth()+1)+'.'+d.getDate()
}
function dayShift(ts,n) {
  const d = new Date(ts)
  d.setDate(d.getDate()+n)
  return d.getTime()
}
function weekStart(ts) {
  const d=new Date(ts)
  d.setHours(0,0,0,0)
  return dayShift(d,-((d.getDay()+6)%7))
}
function weekOf(night) {
  return weekStart(store.keyDate(night.nightKey))
}
function getReports() {
  const list=wx.getStorageSync(KEY)
  return Array.isArray(list)?list:[]
}
function setReports(list){wx.setStorageSync(KEY,list)}
function markRead(id) {
  const list=getReports()
  const row=list.find(r=>r.id===id)
  if (row && !row.read) {row.read=true; setReports(list)}
}

function statsFrom(list,prefs=settings.getSettings()) {
  if(!list.length)return null
  let bed=0,wake=0,dur=0,early=0,earlyW=0,estimated=0,rated=0,bright=0,latest=list[0]
  const habits=Object.create(null)
  list.forEach(r=>{
    const b=store.bedOffset(r.sleepAt)
    bed+=b
    wake+=store.bedOffset(r.wakeAt)
    dur+=r.durationMin
    if(settings.isEarlySleep(r.sleepAt,prefs))early++
    if(settings.isEarlyWake(r.wakeAt,prefs))earlyW++
    if(r.estimated)estimated++
    if(b>store.bedOffset(latest.sleepAt))latest=r
    if(insights.hasFeeling(r)){rated++; if(r.feeling>=3)bright++}
    insights.tags(r).forEach(label=>{habits[label]=(habits[label]||0)+1})
  })
  const n=list.length, avgBed=bed/n
  const variance=list.reduce((v,r)=>v+Math.pow(store.bedOffset(r.sleepAt)-avgBed,2),0)/n
  const common=Object.keys(habits).sort((a,b)=>habits[b]-habits[a])[0]
  return {n,avgBed,avgWake:wake/n,avgDur:dur/n,early,earlyW,sd:Math.sqrt(variance),
    latest,estimated,rated,bright,common,frequency:habits[common]||0}
}
function statsOf(ws) {
  const key=weekStart(ws)
  return statsFrom(store.nights().filter(r=>weekOf(r)===key))
}
const OPEN=[
  ['你记下的这些夜晚，大多在相近的时间熄灯。','纸上的星星，落在差不多的时刻。','一周过去，你的夜晚有自己的节拍。'],
  ['这个星期，有的夜晚来得早些，有的迟一点。','把一周的灯火排在一起，能看见一些小小的起伏。','你在几个不同的时刻，向这一天道了晚安。'],
  ['这周的夜有点散，像被风吹乱的星。','这些天，你记下了长短不一的黄昏。','这周的星光，落在了相隔很远的时刻。']
]
function adviceFor(s){
  if(s.estimated)return '有 '+s.estimated+' 晚用了估算时间。若想起更准确的时刻，可以去星图里补上。'
  if(!s.rated)return '明早醒来时，试着记下当时的感受。一句话就够了。'
  if(s.common && s.frequency>=2)return '有 '+s.frequency+' 晚你选了「'+s.common+'」。去星图看看，有这个标签的夜晚和其他夜晚有什么不同？'
  if(s.sd>70)return '挑一个你愿意再过一遍的夜晚，写下那天睡前做的最后一件小事。'
  return '下次醒来觉得精神不错，不妨记下前一晚做过什么。'
}

function build(ws,s,prev,no) {
  const score=Math.max(25,Math.min(100,Math.round(100-s.sd*0.55)))
  const opening=OPEN[score>=82?0:score>=62?1:2]
  const paras=[opening[Math.abs(Math.round(ws/86400000))%opening.length]]
  if(prev && prev.n>=MIN_NIGHTS){
    const d=Math.round(s.avgBed-prev.avgBed)
    const dd=Math.round(s.avgDur-prev.avgDur)
    const parts=[]
    if(Math.abs(d)>=5)parts.push('平均'+(d<0?'早睡':'晚睡')+durText(Math.abs(d)))
    if(Math.abs(dd)>=5)parts.push('每晚平均'+(dd>0?'多睡':'少睡')+durText(Math.abs(dd)))
    paras.push(parts.length?'与上周的 '+prev.n+' 晚相比，你'+parts.join('，')+'。':'和上一周相比，平均入睡时间和时长都只差几分钟。')
  }
  const last=s.latest
  let late='最晚的那一夜是'+WD[store.keyDate(last.nightKey).getDay()]
  late+='，'+(new Date(last.sleepAt).getHours()<4?'次日 ':'')+clock(store.bedOffset(last.sleepAt))+' 熄灯'
  if(last.lateReason)late+='。那天你写下「'+String(last.lateReason).slice(0,80)+'」'
  paras.push(late+'。')
  if(s.rated)paras.push('有 '+s.rated+' 次你记下晨间感受。其中 '+s.bright+' 次，你选了「还不错」或「精神很好」。')
  return {
    id:'r_'+ws,weekStart:ws,weekEnd:dayShift(ws,6),title:'第 '+cn(no)+' 周',
    range:md(ws)+' – '+md(dayShift(ws,6)),read:false,createdAt:Date.now(),
    rows:[
      {k:'记录',v:s.n+' 晚'+(s.n===7?' · 一晚没落':'')},
      {k:'平均入睡',v:clock(s.avgBed)},
      {k:'平均时长',v:durText(s.avgDur)},
      {k:'平均醒来',v:clock(s.avgWake)},
      {k:'入睡波动',v:Math.round(s.sd)+' 分钟'},
      {k:'节律分',v:score+' / 100'},
      {k:'早睡 · 早起',v:s.early+' 次 · '+s.earlyW+' 次'}
    ],
    paras,advice:adviceFor(s)
  }
}

function ensure(nowTs) {
  const now=nowTs==null?Date.now():nowTs
  // 周一凌晨 4 点以前仍属于上一周，避免生成尚未结束的周报。
  const current=weekStart(store.keyDate(store.nightKey(now)))
  const old=getReports()
  const byWeek=Object.create(null)
  old.forEach(row=>{if(row)byWeek[row.weekStart]=row})
  const buckets=Object.create(null)
  store.nights().forEach(night=>{
    const week=weekOf(night)
    if(week>=current)return
    if(!buckets[week])buckets[week]=[]
    buckets[week].push(night)
  })
  const weeks=Object.keys(buckets).map(Number).sort((a,b)=>a-b)
  const list=[]
  const stats=Object.create(null)
  const prefs=settings.getSettings()
  weeks.forEach(ws=>{
    const s=stats[ws]=statsFrom(buckets[ws],prefs)
    if(s.n<MIN_NIGHTS)return
    const no=Math.round((ws-weeks[0])/(7*86400000))+1
    const row=build(ws,s,stats[dayShift(ws,-7)],no)
    const prev=byWeek[ws]
    if(prev) {
      row.createdAt=prev.createdAt||row.createdAt
      row.read=!!prev.read
    }
    list.push(row)
  })
  list.reverse()
  list.forEach((r,i)=>{if(i>0)r.read=true})
  if(JSON.stringify(old)===JSON.stringify(list))return false
  setReports(list)
  return true
}

module.exports={weekStart,getReports,setReports,markRead,ensure,statsOf,durText,MIN_NIGHTS}
