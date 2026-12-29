// 梦屿 · 日历按设备当地时区，信件的到期时刻按绝对时间保存。
const DREAMS = 'dreams'
const LETTERS = 'future_letters'
const PIN_LIMIT = 3
const TYPES = [
  { key: 'sweet', label: '美梦', icon: '✦' },
  { key: 'strange', label: '奇梦', icon: '✧' },
  { key: 'nightmare', label: '噩梦', icon: '◒' },
  { key: 'hazy', label: '模糊', icon: '◌' }
]
const OCCASIONS = [
  { key: 'tomorrow', label: '明早' }, { key: 'week', label: '一周后' },
  { key: 'month', label: '一个月后' }, { key: 'year', label: '一年后' },
  { key: 'moon', label: '下次满月' }, { key: 'date', label: '指定日期' }
]
const pad = n => ('0' + n).slice(-2)
function keyOf(ts) {
  const t = new Date(ts)
  return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate())
}
function isDate(s) {
  if (typeof s !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(s)) return false
  const a = s.split('-').map(Number)
  return keyOf(new Date(a[0], a[1] - 1, a[2], 12)) === s
}
function prettyDate(s) {
  const a = s.split('-').map(Number)
  return a[0] + ' 年 ' + a[1] + ' 月 ' + a[2] + ' 日'
}
function when(ts) {
  const d = new Date(ts)
  return prettyDate(keyOf(ts)) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}
function atDay(ms, delta, hour) {
  const d = new Date(ms)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, hour).getTime()
}
function unlockTime(key, now, custom) {
  const d = new Date(now)
  if (key === 'tomorrow' || key === 'week') return atDay(now, key === 'tomorrow' ? 1 : 7, 8)
  if (key === 'month' || key === 'year') {
    const y = d.getFullYear()
    const m = d.getMonth() + (key === 'month' ? 1 : 12)
    const last = new Date(y, m + 1, 0).getDate()
    return new Date(y, m, Math.min(d.getDate(), last), 8).getTime()
  }
  if (key === 'moon') {
    // 与望月共用朔望月近似模型。按下一次满月时刻向上取整到分钟。
    const cycle = 29.530588853 * 86400000
    const base = Date.UTC(2000, 0, 6, 18, 14) + cycle / 2
    const n = Math.floor((now - base) / cycle) + 1
    return Math.ceil((base + n * cycle) / 60000) * 60000
  }
  if (key === 'date' && isDate(custom) && custom > keyOf(now)) {
    const a = custom.split('-').map(Number)
    return new Date(a[0], a[1] - 1, a[2], 8).getTime()
  }
  return 0
}
function splitTags(s) {
  const result = []
  const keys = new Set()
  for (const part of String(s).split(/[\s#＃，,;；、]+/)) {
    const key = part.toLowerCase()
    if (part && !keys.has(key)) { keys.add(key); result.push(part) }
  }
  return result
}
function isStamp(n) {
  return Number.isSafeInteger(n) && n > 0 && n < 253402300800000
}
function validId(obj) {
  return !!obj && typeof obj.id === 'string' && /^[a-zA-Z0-9_:-]{1,96}$/.test(obj.id)
}
function validText(text) {
  return typeof text === 'string' && !!text.trim() && text.length <= 4000
}
function isDream(r) {
  return validId(r) && isDate(r.dateKey) && TYPES.some(t => t.key === r.type) &&
    (validText(r.text) || r.text === '') && Array.isArray(r.tags) && r.tags.length <= 8 &&
    r.tags.every(t => typeof t === 'string' && !!t.trim() && t.length <= 20) &&
    (r.pinnedAt === undefined || isStamp(r.pinnedAt)) &&
    isStamp(r.createdAt) && isStamp(r.updatedAt) && r.updatedAt >= r.createdAt
}
function isLetter(r) {
  return validId(r) && validText(r.text) && isStamp(r.createdAt) && isStamp(r.unlockAt) &&
    r.unlockAt > r.createdAt && OCCASIONS.some(t => t.key === r.occasion) &&
    (r.readAt === 0 || r.readAt === null || (isStamp(r.readAt) && r.readAt >= r.unlockAt))
}
function validate(key, rows) {
  if (key !== DREAMS && key !== LETTERS) return false
  if (!Array.isArray(rows) || !rows.every(key === DREAMS ? isDream : isLetter)) return false
  if (key === DREAMS && rows.filter(r => r.pinnedAt).length > PIN_LIMIT) return false
  return new Set(rows.map(r => r.id)).size === rows.length
}
function load(key) {
  const rows = wx.getStorageSync(key)
  if (rows === '' || rows == null) return []
  if (!validate(key, rows)) throw new Error('梦屿数据格式异常，请先备份原始记录')
  return rows.slice()
}
function dreams() {
  return load(DREAMS).sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.createdAt - a.createdAt)
}
function pinned(rows = dreams()) {
  return rows.filter(r => r.pinnedAt)
    .sort((a, b) => b.pinnedAt - a.pinnedAt || b.createdAt - a.createdAt || a.id.localeCompare(b.id))
    .slice(0, PIN_LIMIT)
}
// 上岛和换下旧瓶子合并为一次写入，单独保留正文的编辑时间。
function togglePin(id, now = Date.now(), replaceId) {
  const rows = load(DREAMS)
  const index = rows.findIndex(r => r.id === id)
  if (index < 0) throw new Error('这场梦已不存在')
  const dream = Object.assign({}, rows[index])
  if (dream.pinnedAt) {
    delete dream.pinnedAt
  } else {
    if (!isStamp(now)) throw new Error('请检查当前时间')
    if (pinned(rows).length >= PIN_LIMIT) {
      if (!replaceId) throw new Error('小岛已挂满，请选择一场梦换下')
      const target = rows.findIndex(r => r.id === replaceId && r.pinnedAt)
      if (target < 0) throw new Error('这场梦已不在岛上，请重新选择')
      rows[target] = Object.assign({}, rows[target])
      delete rows[target].pinnedAt
    }
    dream.pinnedAt = now
  }
  rows[index] = dream
  commit(DREAMS, rows)
  return dream
}
function letters() {
  return load(LETTERS).sort((a, b) => a.unlockAt - b.unlockAt)
}
function commit(key, rows) {
  if (!validate(key, rows)) throw new Error('请检查日期或内容')
  wx.setStorageSync(key, rows)
}
function newId(prefix, ts) {
  return prefix + ts.toString(36) + '_' + Math.random().toString(36).slice(2, 10)
}
function saveDream(input, now) {
  now = now || Date.now()
  if (!isDate(input.dateKey) || input.dateKey > keyOf(now)) throw new Error('只能记录今天或更早的梦')
  const rows = dreams()
  const old = input.id ? rows.find(item => item.id === input.id) : null
  if (input.id && !old) throw new Error('这场梦已不存在')
  const tags = splitTags(input.tags.join(' '))
  if (tags.length > 8 || tags.some(t => t.length > 20)) throw new Error('最多 8 个标签，每个 20 字以内')
  const dream = {
    id: old ? old.id : newId('d', now), dateKey: input.dateKey, type: input.type,
    text: input.text.trim(), tags, createdAt: old ? old.createdAt : now,
    updatedAt: Math.max(old ? old.createdAt : now, now)
  }
  if (old && old.pinnedAt) dream.pinnedAt = old.pinnedAt
  if (!isDream(dream)) throw new Error('请选择一种梦境，正文最多 4000 字')
  commit(DREAMS, [dream].concat(rows.filter(r => r.id !== dream.id)))
  return dream
}
function postLetter(input, now) {
  now = now || Date.now()
  const text = input.text.trim()
  if (!validText(text)) throw new Error('请写下 1 至 4000 字')
  const unlockAt = unlockTime(input.occasion, now, input.dateKey)
  if (!unlockAt || unlockAt <= now) throw new Error('请选择明天或之后的日期')
  const r = { id: newId('f', now), text, createdAt: now, unlockAt, readAt: 0, occasion: input.occasion }
  commit(LETTERS, letters().concat(r))
  return r
}
function openLetter(id, now) {
  const list = letters()
  const r = list.find(row => row.id === id)
  now = now || Date.now()
  if (!r || now < r.unlockAt) return null
  if (!r.readAt) {
    r.readAt = now
    commit(LETTERS, list)
  }
  return r
}
function remove(key, id) {
  if (key !== DREAMS && key !== LETTERS) throw new Error('未知记录')
  commit(key, load(key).filter(r => r.id !== id))
}

// 每个标签或意象每场梦最多计一次。意象采用本地词表匹配，不把正文传出设备。
const MOTIFS = ('海边 海浪 大海 海岛 车站 列车 火车 飞机 公交 机场 旅行 迷路 道路 校园 教室 考试 图书馆 操场 ' +
  '森林 山谷 湖水 草地 花园 河流 花海 家乡 老家 屋顶 房间 门口 小镇 城市 银河 星星 星空 月亮 天空 云朵 ' +
  '太阳 日出 日落 飞行 翅膀 鲸鱼 海豚 小猫 猫咪 小狗 兔子 小鸟 蝴蝶 萤火虫 家人 妈妈 爸爸 奶奶 朋友 同学 ' +
  '老师 陌生人 奔跑 追逐 下坠 跳舞 音乐 钢琴 电影 下雨 下雪 彩虹 夕阳 大雾 灯塔 书店 咖啡').split(' ')
function wordsOf(row) {
  const words = new Map()
  for (const t of row.tags) words.set(t.toLowerCase(), t)
  for (const m of MOTIFS) if (row.text.indexOf(m) >= 0) words.set(m, m)
  return words
}
function matches(row, query, type, exact) {
  if (type && row.type !== type) return false
  const q = query.trim().toLowerCase()
  if (!q) return true
  if (exact) return wordsOf(row).has(q)
  return (row.dateKey + ' ' + row.text + ' ' + row.tags.join(' ')).toLowerCase().indexOf(q) >= 0
}
function summarize(list) {
  const words = new Map()
  const types = TYPES.map(t => ({ key: t.key, label: t.label, icon: t.icon, count: 0 }))
  const months = new Set()
  for (const row of list) {
    months.add(row.dateKey.slice(0, 7))
    types.find(t => t.key === row.type).count++
    wordsOf(row).forEach((value, key) => {
      if (!words.has(key)) words.set(key, { name: value, count: 0 })
      words.get(key).count++
    })
  }
  const keywords = Array.from(words.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  for (const t of types) t.pct = list.length ? Math.round(t.count * 100 / list.length) : 0
  return { keywords, types, months: months.size, count: list.length }
}

function demo(nowMs) {
  const now = nowMs || Date.now()
  const entries = [
    [1, 'sweet', '山顶开着一间很小的书店。我推开窗，山脚就是海。白色的鲸鱼游过云层，驮着一座发光的灯塔。', ['书店', '鲸鱼', '海边']],
    [3, 'strange', '坐上没有轨道的列车，穿过一片银色森林。邻座的猫问我，下一站的月亮圆了吗？', ['列车', '森林', '猫']],
    [5, 'hazy', '只记得一双沾着颜料的手，还有风铃。', ['风铃']],
    [7, 'sweet', '天快亮了，和朋友坐在海边，等一只鲸鱼从山的另一侧回来。', ['鲸鱼', '朋友', '海边']],
    [10, 'nightmare', '在车站迷了路，站台上的数字不停地变。终于听到有人喊我的名字。', ['车站', '迷路']],
    [13, 'strange', '海浪把一扇门推到了岸边。走进去，竟然回到了小时候常去的那间书店。', ['海边', '书店']],
    [18, 'sweet', '开往夏天的列车上，妈妈把一小袋橘子塞进我手里。', ['列车', '家人']],
    [32, 'hazy', '透过起雾的玻璃，远处的灯塔亮了一下。', ['灯塔']]
  ]
  const dreams = entries.map(([ago, type, text, tags]) => {
    const ts = atDay(now, -ago, 8)
    const dream = { id: 'demo_d_' + ago, dateKey: keyOf(ts), type, text, tags, createdAt: ts, updatedAt: ts }
    if ([1, 3, 18].includes(ago)) dream.pinnedAt = ts
    return dream
  })
  const future_letters = [
    { id: 'demo_l_1', text: '上周的你在阳台种下了一小盆薄荷。今天它冒新芽了吗？\n\n有些小事，要过些日子才看得见结果。', occasion: 'week', createdAt: atDay(now, -8, 21), unlockAt: atDay(now, -1, 8), readAt: 0 },
    { id: 'demo_l_2', text: '希望今天的你还记得，给自己留一个没有计划的下午。', occasion: 'month', createdAt: atDay(now, -3, 21), unlockAt: unlockTime('month', atDay(now, -3, 21)), readAt: 0 }
  ]
  return { dreams, future_letters }
}

module.exports = {
  TYPES, OCCASIONS, keyOf, isDate, prettyDate, when, unlockTime, splitTags, isDream, isLetter, validate,
  dreams, PIN_LIMIT, pinned, togglePin, letters, saveDream, postLetter, openLetter, remove, matches, summarize, demo
}
