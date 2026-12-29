// 所有比较均以去重后的主睡眠为单位。用户未填标签或感受时，不将缺失值当作否定。
const store = require('./store.js')
const portrait = require('./portrait.js')
const HABITS = ['咖啡', '运动', '刷视频', '游戏', '学习', '加班', '阅读', '聊天', '心情低落']
const FEELINGS = ['很困', '一般', '还不错', '精神很好']
const GROUP_MIN = 3

function tags(r) {
  return HABITS.filter(h => Array.isArray(r.habits) && r.habits.indexOf(h) >= 0)
}
function hasFeeling(r) {
  return Number.isInteger(r.feeling) && r.feeling >= 1 && r.feeling <= FEELINGS.length
}
function metrics(group) {
  const n = group.length
  if (!n) return {count: 0, bed: '—', dur: '—', offset: null, duration: null}
  const offset = group.reduce((a, r) => a + store.bedOffset(r.sleepAt), 0) / n
  const duration = Math.round(group.reduce((a, r) => a + r.durationMin, 0) / n)
  return {count:n, offset, duration, bed:portrait.clockText(offset), dur:store.fmtDur(duration)}
}
function shift(a, b) {
  if (Math.min(a.count, b.count) < GROUP_MIN) return null
  return Math.round(a.offset - b.offset)
}
function compare(delta) {
  if (delta == null) return '两组各满 3 晚再比较'
  if (!delta) return '平均入睡时间相同'
  return '平均' + (delta > 0 ? '晚' : '早') + '睡 ' + store.fmtGap(delta)
}
function groups(records) {
  const nights=store.nights(records || []).slice(-30)
  const weekday=[], weekend=[], rated=[], tagged=[]
  nights.forEach(n => {
    const day=store.keyDate(n.nightKey).getDay()
    if (day===0 || day===6) weekend.push(n)
    else weekday.push(n)
    if (hasFeeling(n)) rated.push(n)
    if (n.habitsLogged === true || tags(n).length) tagged.push({night:n, labels:tags(n)})
  })
  const habits = HABITS.map(label=>{
    const withTag=[], without=[]
    tagged.forEach(x=>{
      if (x.labels.includes(label)) withTag.push(x.night)
      else without.push(x.night)
    })
    const a=metrics(withTag), b=metrics(without)
    const selected=withTag.filter(hasFeeling)
    const control=without.filter(hasFeeling)
    const good=arr=>arr.filter(n=>n.feeling>=3).length+' / '+arr.length
    const mornings=Math.min(selected.length,control.length)>=GROUP_MIN ?
      '醒来感觉不错 · 选中 '+good(selected)+' 次，未选 '+good(control)+' 次' : ''
    return {label,count:a.count,otherCount:b.count,bedShiftMin:shift(a,b),tagBed:a.bed,otherBed:b.bed,mornings,
      selectedGood:mornings?good(selected):'', otherGood:mornings?good(control):''}
  }).filter(x=>x.count>0)
  habits.sort((a,b)=>Number(b.bedShiftMin!=null)-Number(a.bedShiftMin!=null) ||
    Math.abs(b.bedShiftMin)-Math.abs(a.bedShiftMin) || b.count-a.count)
  return {
    nights, all:metrics(nights), weekday:metrics(weekday), weekend:metrics(weekend),
    bright:metrics(rated.filter(r=>r.feeling>=3)), tired:metrics(rated.filter(r=>r.feeling<3)),
    rated, habits, taggedCount:tagged.length
  }
}
// 仅白名单标签及汇总值可离开设备。禁止在这里返回原始记录、日期、用户文本或设备信息。
function summary(records) {
  const data = groups(records)
  return {
    nights:data.all.count, avgBed:data.all.count ? data.all.bed : null, avgDurationMin:data.all.duration,
    weekdayCount:data.weekday.count, weekendCount:data.weekend.count,
    weekendShiftMin:shift(data.weekend,data.weekday),
    feelingCount:data.rated.length, refreshedCount:data.bright.count,
    habits:data.habits.filter(h=>h.bedShiftMin!=null).map(h=>({
      label:h.label,count:h.count,otherCount:h.otherCount,bedShiftMin:h.bedShiftMin
    }))
  }
}
// 星图使用同一窗口，显示每个条件的实际样本量与对照样本量。
function annotate(records) {
  const data = groups(records)
  const p = portrait.analyze(data.nights)
  const w = shift(data.weekend,data.weekday)
  const f = shift(data.bright,data.tired)
  const severalYears=new Set(data.nights.map(n=>n.nightKey.slice(0,4))).size>1
  const modes = (p.distribution||[]).map((g,i)=>({
    id:i,
    count:g.count, pct:g.pct, bed:g.bed, dur:g.dur,
    dates:g.keys.map(k=>(severalYears?k.slice(0,4)+'.':'')+Number(k.slice(5,7))+'.'+Number(k.slice(8))).join('、'),
    bar:'width:'+g.pct+'%;'
  }))
  const habits=data.habits.map((h,i)=>Object.assign({},h,{
    key:'habit'+i,
    difference:h.bedShiftMin==null?'再记几晚':h.bedShiftMin===0?'时间相近':
      (h.bedShiftMin>0?'晚 ':'早 ')+store.fmtGap(h.bedShiftMin),
    tone:h.bedShiftMin==null||!h.bedShiftMin?'same':h.bedShiftMin>0?'late':'early',
    impact:compare(h.bedShiftMin),
    base:'选中 '+h.count+' 晚 · 未选 '+h.otherCount+' 晚',
    clocks:h.bedShiftMin==null ? '' : h.tagBed+' / '+h.otherBed
  }))
  return {
    total:data.all.count, need:Math.max(0,3-data.all.count), modes,
    average:data.all,
    weekendCue:w==null?'样本还不够':w===0?'与周中相近':'比周中'+(w>0?'晚 ':'早 ')+store.fmtGap(w),
    weekendReady:w!=null,
    feelingCue:f==null?'两组各有 3 次记录后再比较。':f===0?'两组前一晚的入睡时间相近。':
      '感觉不错的那组，前一晚平均'+(f>0?'晚睡 ':'早睡 ')+store.fmtGap(f)+'。',
    estimates:data.nights.filter(r=>r.estimated).length,
    weekday:data.weekday, weekend:data.weekend,
    weekendLine:w==null ? '周中与周末各记满 3 晚，就能比较作息。' : '周末比周中'+compare(w)+'。',
    tagged:data.taggedCount, habits, rated:data.rated.length,
    bright:data.bright, tired:data.tired, feelingLine:f==null ?
      '两组各满 3 晚再比较。跳过晨间一问的日子不参与。' :
      '感觉不错的早晨，前一晚'+compare(f)+'。这里只比较记录中的差异，无法判断原因。'
  }
}

module.exports = {HABITS, FEELINGS, tags, hasFeeling, metrics, summary, annotate}
