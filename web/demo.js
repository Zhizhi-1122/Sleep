// 虚构的一年，最近三周逐日记录。只提供原始记录，夜相、星图和周报由小程序自行计算。
function makeDemo(nowMs = Date.now()) {
  // 按本地日历从早到晚排列。24、25 点表示过了午夜，仍算前一晚。
  const nights = [
    [23, 46, 449], [22, 34, 517], [24, 18, 403, '刷手机停不下来'],
    [23,  8, 474], [25, 12, 361, '追剧或打游戏'], [23, 58, 539], [22, 48, 507],
    [23, 21, 458], [24, 40, 387, '在赶一个 deadline'], [23, 12, 492],
    [22, 16, 542], [24, 27, 431, '单纯睡不着'], [23, 39, 509], [22, 55, 487],
    [22, 44, 502], [23, 25, 473], [23,  2, 476], [24,  8, 415, '和朋友聊了很久'],
    [22, 36, 538], [23, 32, 471], [23,  6, 482]
  ]
  const today = new Date(nowMs)
  const at = (daysAgo, hour, minute) => new Date(
    today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, hour, minute
  )
  // 凌晨打开时向前推一天，避免生成尚未发生的苏醒记录。
  const [h, m, duration] = nights[nights.length - 1]
  const shift = at(1, h, m).getTime() + duration * 60000 > nowMs ? 1 : 0
  const records = nights.map(([hour, minute, durationMin, lateReason = ''], i) => {
    const ago = nights.length - i + shift
    const sleepAt = at(ago, hour, minute).getTime()
    return {
      id: 'n' + sleepAt, sleepAt, wakeAt: sleepAt + durationMin * 60000,
      kind:'night',habitsLogged:true, habits:[hour>=24?'刷视频':hour>=23?'阅读':'运动',i%3===0?'咖啡':'聊天'], feeling:durationMin>500?4:durationMin<440?2:3,
      durationMin, mood: '', diary: '', lateReason
    }
  })

  // 稳定的年度示例，每月包含留白，日期和时长都从同一组原始记录计算。
  const history=[]
  for(let ago=365;ago>nights.length+shift;ago--){
    if((ago*29+Math.floor(ago/8))%11<3)continue
    const date=at(ago,12,0), late=[5,6].includes(date.getDay())
    const bed=1374+(late?51:0)+Math.round(35*Math.cos(ago*.075)+29*Math.sin(ago*2.7))
    const durationMin=456+Math.round(39*Math.sin(ago/18)+28*Math.cos(ago*1.4))
    const sleepAt=at(ago,0,bed).getTime()
    history.push({id:'n'+sleepAt,sleepAt,wakeAt:sleepAt+durationMin*60000,durationMin,kind:'night',
      habitsLogged:true,habits:[ago%3?'阅读':'运动',late?'游戏':'学习'],feeling:durationMin>460?4:2,lateReason:''})
  }
  for(const ago of [2,5,13,21,39,55,113,216]){
    const sleepAt=at(ago,13,15).getTime(), durationMin=24+ago%18
    history.push({id:'p'+sleepAt,sleepAt,wakeAt:sleepAt+durationMin*60000,durationMin,kind:'nap'})
  }
  const notes = [
    [20, 14, 'calm', '从图书馆走回来，耳机没电了。一路都能听见风。'],
    [17,  7, 'tired', '今天走了一万六千步。洗完澡，腿终于是自己的了。'],
    [15, 36, 'bright', '阳台的薄荷又长了两片新叶！'],
    [12, 23, 'low', '错过了末班车，还有点闷闷的。'],
    [ 9, 42, 'warm', '妈妈打来电话，就为了让我听她家猫打呼噜。'],
    [ 7, 17, 'calm', '换了干净的床单，今晚想早点睡。'],
    [ 4,  9, 'bright', '没想到隔了这么久，我们还是那么聊得来。'],
    [ 4, 54, 'warm', '约好了下次一起去看海。'],
    [ 1, 38, 'calm', '窗外的雨小了，刚好读完这一章。']
  ].map(([ago, minute, mood, text]) => {
    const d = at(ago + shift, 21, minute)
    const pad = n => String(n).padStart(2, '0')
    const dateKey = [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-')
    return { id: 'n' + d.getTime(), dateKey, createdAt: d.getTime(), text, mood, backfill: false }
  })
  return { sleep_records: history.concat(records).sort((a,b)=>a.sleepAt-b.sleepAt), notes }
}
