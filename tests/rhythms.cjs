'use strict'
// 独立运行：node tests/rhythms.cjs。以本地时间构造样本，隔离小程序真实存储。
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const root = path.resolve(__dirname, '..')
const storage = new Map()
const toasts = []
const noop = () => {}
const RealDate = Date
const originalTZ = process.env.TZ
process.env.TZ = 'Asia/Shanghai'
global.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [Date.now()])) }
  static now() { return new RealDate(2026, 0, 1, 12).getTime() }
}
global.wx = {
  getStorageSync: key => structuredClone(storage.get(key)),
  setStorageSync: (key, val) => storage.set(key, structuredClone(val)),
  removeStorageSync: key => storage.delete(key),
  showToast: x => toasts.push(x.title),
  showModal: x => x.success({confirm:true}),
  hideTabBar: noop, showTabBar: noop, setTabBarStyle: noop, nextTick: fn => fn()
}
const store = require(root + '/utils/store.js')
const portrait = require(root + '/utils/portrait.js')
const report = require(root + '/utils/report.js')
const settings = require(root + '/utils/settings.js')
const insights = require(root + '/utils/insights.js')
const atlas = require(root + '/pages/stats/atlas.js')
const {test,after} = require('node:test')
function check(label, fn) {
  test(label,()=>{storage.clear();fn()})
}
function at(date, hour=23, minute=0) {return new Date(2025,0,date,hour,minute).getTime()}
function make(date, hour=23, durationMin=480, extra={}) {
  const sleepAt=at(date,hour)
  return Object.assign({sleepAt,wakeAt:sleepAt+durationMin*60000,id:'s'+sleepAt,durationMin},extra)
}
check('凌晨四点、跨年、误触、午睡、同一夜取最长', ()=>{
  assert.equal(store.nightKey(at(1,3,59)),'2024-12-31')
  assert.equal(store.nightKey(at(1,4)),'2025-01-01')
  const records=[make(4,24,470), make(4,21,90), make(5,13,60,{kind:'nap'}), make(6,22,10),
    make(7,23,961), make(8,20,40,{kind:'nap'}), make(9,9,90,{kind:'night'}),
    make(10,21,500,{wakeAt:null}),make(11,23,300,{durationMin:30})]
  assert.deepEqual(store.nights(records).map(n=>n.nightKey),['2025-01-04','2025-01-09'])
  assert.equal(store.nights(records)[0].durationMin,470)
  assert.equal(store.anomalies(records).length,3)
  assert.equal(store.naps(records).length,2)
  assert.equal(store.nights([make(4,23,80),make(4,21,80)])[0].sleepAt,at(4,21))
})
check('原版白天短睡记录保留在星图中，只有明确标记的小憩单列', ()=>{
  const legacy = make(5,13,60)
  const nap = make(6,13,60,{kind:'nap'})
  store.setRecords([legacy,nap])
  assert.deepEqual(store.nights().map(r=>r.id),[legacy.id])
  assert.deepEqual(store.naps().map(r=>r.id),[nap.id])
  assert.deepEqual(store.getRecords(),[legacy,nap])
})
check('未结束记录校验 ID 与醒来时间', ()=>{
  store.setRecords([make(4,21,10,{wakeAt:null,id:'active'})])
  assert.equal(store.closeSleep('bad-id',at(5,6)).ok,false)
  assert.equal(store.closeSleep('active',Date.now()+1).ok,false)
  assert.equal(store.closeSleep('active',at(4,20)).ok,false)
  assert.equal(store.closeSleep('active',at(5,6)).ok,true)
  assert.equal(store.nights()[0].durationMin,540)
})
check('跨周归属、周一凌晨不提前出信、历史修改、已读保留和删除重算', ()=>{
  const records=[make(6), make(7),make(8),make(13,1,420,{feeling:4,estimated:true}),make(13,22)]
  store.setRecords(records)
  const monday=at(6,0)
  assert.equal(report.statsOf(monday).n,4)
  assert.equal(report.statsOf(at(13,0)).n,1)
  assert.equal(report.ensure(at(13,3)),false)
  assert.equal(report.ensure(at(13,9)),true)
  const letter=report.getReports()[0]
  assert.equal(letter.weekStart,monday)
  assert.equal(letter.weekEnd,at(12,0))
  assert.match(letter.paras.join(''),/周日，次日 01:00/)
  assert.match(letter.advice,/估算/)
  assert.equal(letter.rows[1].v,'23:30')
  assert.equal(letter.rows[2].v,'7 小时 45 分钟')
  report.markRead(letter.id)
  assert.equal(report.ensure(at(13,9)),false)
  records[0]=make(6,22,420)
  store.setRecords(records)
  assert.equal(report.ensure(at(13,9)),true)
  assert.equal(report.getReports()[0].rows[2].v,'7 小时 30 分钟')
  assert.equal(report.getReports()[0].read,true)
  settings.setSettings({earlySleep:22*60,earlyWake:7*60})
  assert.equal(report.ensure(at(13,9)),true)
  assert.match(report.getReports()[0].rows.at(-1).v,/^1 次/)
  store.removeRecord(records[1].id)
  report.ensure(at(13,9))
  assert.equal(report.getReports().length,0)
})
check('历史周报不跨空周比较，新补的一周影响下一周', ()=>{
  const first=[6,7,8,9].map(n=>make(n)), third=[20,21,22,23].map(n=>make(n,22))
  store.setRecords(first.concat(third))
  report.ensure(at(27,8))
  assert.doesNotMatch(report.getReports()[0].paras.join(''),/上周/)
  store.setRecords(first.concat([13,14,15,16].map(n=>make(n)),third))
  report.ensure(at(27,8))
  const list=report.getReports()
  assert.equal(list.length,3)
  assert.match(list[0].paras.join(''),/早睡1 小时/)
  assert.deepEqual(list.map(r=>r.read),[false,true,true])
})
check('夏令时切换后的自然周仍从周一午夜开始', ()=>{
  process.env.TZ='America/Los_Angeles'
  try {
    const start=new Date(2025,2,3)
    assert.equal(report.weekStart(new Date(2025,2,9,15)),start.getTime())
    const days=[3,4,5,6,9].map(d=>new Date(2025,2,d,22))
    store.setRecords(days.map(d=>({sleepAt:+d,wakeAt:+d+8*36e5,durationMin:480})))
    report.ensure(+new Date(2025,2,10,12))
    assert.equal(report.getReports()[0].weekStart,+start)
    assert.equal(report.getReports()[0].weekEnd,+new Date(2025,2,9))
  } finally { process.env.TZ='Asia/Shanghai' }
})
check('相同记录只生成一个节奏，三组分布合计百分百，样本数按晚', ()=>{
  const equal=Array.from({length:15},(_,i)=>make(i+1))
  assert.equal(portrait.analyze(equal).distribution.length,1)
  const near=equal.map((r,i)=>make(i+1,23,480+i%4))
  assert.equal(portrait.analyze(near).distribution.length,1)
  const shifts=equal.map((r,i)=>make(i+1,9,480,{kind:'night'}))
  assert.equal(portrait.analyze(shifts).name,'节律型')
  assert.equal(portrait.analyze(equal).name,'节律型')
  assert.equal(portrait.analyze([make(4),make(4,21),make(4,13,60)]).need,2)
  const modes=Array.from({length:13},(_,i)=>make(i+1,[21,23,25][i%3]))
  const p=portrait.analyze(modes)
  assert.equal(p.distribution.length,3)
  assert.equal(p.distribution.reduce((a,g)=>a+g.pct,0),100)
  assert.equal(p.distribution.flatMap(g=>g.keys).length,13)
  assert.deepEqual(p,portrait.analyze(modes.reverse()))
})
check('习惯与晨间感受有对照基数，未填不计入未选，AI 仅返回白名单', ()=>{
  const records=Array.from({length:14},(_,i)=>{
    const weekend=[0,6].includes(new Date(at(i+1)).getDay())
    return make(i+1,weekend?24:23,420,{
      habits:weekend?['咖啡','咖啡','秘密']:[],habitsLogged:i!==0,feeling:weekend?1:3,
      diary:'日记中的秘密',id:'秘密',lateReason:'秘密'
    })
  })
  const s=insights.summary(records)
  assert.deepEqual(s,{nights:14,avgBed:'23:17',avgDurationMin:420,
    weekdayCount:10,weekendCount:4,weekendShiftMin:60,feelingCount:14,refreshedCount:10,
    habits:[{label:'咖啡',count:4,otherCount:9,bedShiftMin:60}]})
  assert.doesNotMatch(JSON.stringify(s),/秘密|2025-/)
  const ui=insights.annotate(records)
  assert.equal(ui.tagged,13)
  assert.match(ui.habits[0].mornings,/选中 0 \/ 4 次，未选 9 \/ 9 次/)
  assert.equal(ui.average.bed,s.avgBed)
  assert.equal(ui.weekendCue,'比周中晚 1 小时')
  assert.equal(ui.habits[0].difference,'晚 1 小时')
  assert.equal(ui.habits[0].selectedGood,'0 / 4')
  assert.equal(ui.habits[0].otherGood,'9 / 9')
  assert.equal(ui.habits[0].tone,'late')
  assert.equal(insights.annotate([]).average.count,0)
  assert.equal(insights.annotate(records.slice(0,6)).weekendReady,false)
  assert.equal(insights.annotate(records.slice(0,6)).habits[0].mornings,'')
  assert.match(ui.feelingLine,/早睡 1 小时/)
  assert.match(ui.weekendLine,/晚睡 1 小时/)
  const small=insights.summary(records.slice(0,6))
  assert.deepEqual(small.habits,[])
  assert.equal(small.weekendShiftMin,null)
  assert.equal(insights.summary([]).avgBed,null)
  assert.equal(insights.summary([]).avgDurationMin,null)
  assert.equal(insights.summary(Array.from({length:40},(_,i)=>make(i+1))).nights,30)
})
const context = {globalAlpha:1}
const labels=[]
for(const fn of ['beginPath','arc','fillRect','strokeRect','moveTo','lineTo','quadraticCurveTo',
  'save','restore','stroke','fill','setTransform'])context[fn]=noop
context.fillText=label=>labels.push(label)
context.createLinearGradient=context.createRadialGradient=()=>({addColorStop:noop})
const canvas={getContext:()=>context,requestAnimationFrame:()=>1,cancelAnimationFrame:noop}
check('年度星群按有效夜晚归属年份，12 个月可点击，海报无日记文字', ()=>{
  const records=[make(1,1,420),make(2),make(2,22,30),make(3,12,45,{kind:'nap'}),make(35,23,420,{estimated:true,diary:'秘密'})]
  const model=atlas.build(records,2025)
  assert.equal(model.stats.count,2)
  assert.equal(model.total,900)
  assert.equal(model.active,2)
  assert.equal(model.estimated,1)
  assert.equal(atlas.build(records,2024).stats.count,1)
  for(const m of model.months){
    assert.equal(atlas.hit(m.center.x/atlas.W,m.center.y/atlas.H),m.i)
    assert.equal(atlas.hit(m.label.x/atlas.W,m.label.y/atlas.H),m.i)
  }
  assert.equal(atlas.hit(.5,.45),-1)
  atlas.render(canvas,model,0,1)
  atlas.render(canvas,model,null,-1,3)
  assert.equal(canvas.width,1080)
  assert.equal(canvas.height,1512)
  assert.match(labels.join(''),/15 h/)
  assert.doesNotMatch(labels.join(''),/秘密/)
})
let page
global.Page = p=>{ page=p }
global.getApp = ()=>({globalData:{statusBarHeight:20}})
require(root+'/pages/stats/stats.js')
page.setData = data=>Object.assign(page.data,data)
const event=(dataset,value)=>({currentTarget:{dataset},detail:{value}})
check('模板事件均有处理器，视图标签正确闭合', ()=>{
  const xml=fs.readFileSync(root+'/pages/stats/stats.wxml','utf8')
  const stack=[]
  for(const [,handler] of xml.matchAll(/(?:bind|catch)\w+="(\w+)"/g))assert.equal(typeof page[handler],'function',handler)
  for(const [,closing,type] of xml.replace(/\{\{.*?\}\}/gs,'').matchAll(/<(\/?)([\w-]+)(?:\s[^>]*?)?>/g)){
    if(closing)assert.equal(stack.pop(),type)
    else stack.push(type)
  }
  assert.deepEqual(stack,[])
  page.selectView(event({key:'find'}))
  assert.deepEqual(page.data.sections,{})
  page.toggleSection(event({key:'weekend'}))
  page.toggleSection(event({key:'habit0'}))
  assert.equal(page.data.sections.weekend,true)
  assert.equal(page.data.sections.habit0,true)
  page.toggleSection(event({key:'habit0'}))
  assert.equal(page.data.sections.habit0,false)
  page.selectView(event({key:'month'}))
  assert.deepEqual(page.data.sections,{})
})
check('元旦快捷补录上一年末，标签与感受修改，点按修改和长按删除', ()=>{
  page.onLoad()
  wx.setStorageSync('add_yesterday',true)
  page.onShow()
  assert.equal(wx.getStorageSync('add_yesterday'),undefined)
  assert.equal(page.data.edit.nightKey,'2025-12-31')
  assert.equal(page.data.edit.isNew,true)
  page.onEditTime(event({field:'sleepText'},'00:15'))
  page.selectEditHabit(event({label:'阅读'}))
  page.selectFeeling(event({i:2}))
  page.saveEdit()
  assert.equal(page.data.recordCount,1)
  const first=store.nights()[0]
  assert.equal(first.nightKey,'2025-12-31')
  assert.equal(first.durationMin,405)
  assert.equal(first.feeling,3)
  assert.deepEqual(first.habits,['阅读'])
  wx.setStorageSync('add_yesterday',true)
  page.onShow()
  assert.equal(page.data.edit.isNew,false)
  page.closeEdit()
  page.tapStar(event({i:30}))
  assert.equal(page.data.bubble.feeling,'还不错')
  page.editSelected()
  page.selectEditHabit(event({label:'none'}))
  page.saveEdit()
  assert.deepEqual(store.nights()[0].habits,[])
  assert.equal(store.nights()[0].habitsLogged,true)
  page.longStar(event({i:30}))
  assert.equal(page.data.edit.isNew,false)
  page.deleteEdit()
  assert.equal(store.nights().length,0)
})
check('禁止未来日期、未来醒来、重叠与进行中重复记录', ()=>{
  page.nextMonth()
  page.tapStar(event({i:2}))
  assert.equal(page.data.edit.show,false)
  assert.match(toasts.at(-1),/还没有到/)
  page.tapStar(event({i:0}))
  page.saveEdit()
  assert.match(toasts.at(-1),/过去的时间/)
  page.closeEdit()
  store.setRecords([make(10,23,30,{kind:'nap'})])
  page.editKey('2025-01-10')
  page.saveEdit()
  assert.match(toasts.at(-1),/重叠/)
  page.closeEdit()
  store.setRecords([make(10,23,30,{wakeAt:null})])
  page.editKey('2025-01-10')
  assert.match(toasts.at(-1),/还在记录/)
})
check('年度宇宙切换年份、选月、PNG 保存和跳回星历', ()=>{
  store.setRecords([make(10),make(38)])
  wx.createSelectorQuery=()=>({
    in(){return this},select(){return this},fields(){return this},boundingClientRect(){return this},
    exec(cb){cb([{node:canvas,left:10,top:30,width:360,height:504},{left:10,top:30,width:360,height:504}])}
  })
  let saved=0
  wx.canvasToTempFilePath=o=>{
    assert.equal(o.canvas,canvas)
    assert.equal(o.fileType,'png')
    assert.equal(o.destWidth,1080)
    o.success({tempFilePath:'local.png'})
  }
  wx.saveImageToPhotosAlbum=o=>{
    assert.equal(o.filePath,'local.png')
    saved++
    o.success()
  }
  page.openUniverse()
  assert.equal(page.data.universeYear,2026)
  page.prevYear()
  assert.equal(page.data.yearRecords,2)
  const m=page._yearModel.months[1]
  page.onUniverseTap({detail:{x:10+m.center.x,y:30+m.center.y}})
  assert.equal(page.data.yearSelected,1)
  page.savePoster()
  assert.equal(saved,1)
  assert.equal(page.data.savingPoster,false)
  page.jumpMonth()
  assert.equal(page.data.month,1)
  assert.equal(page.data.recordCount,1)
  assert.equal(page.data.universeShow,false)
  page.onHide()
  page.onUnload()
})
after(()=>{
  global.Date=RealDate
  if(originalTZ===undefined)delete process.env.TZ
  else process.env.TZ=originalTZ
})
