import { ApiError, fields, requireInput } from './validate.mjs'

const labels = new Set(['咖啡','运动','刷视频','游戏','学习','加班','阅读','聊天','心情低落'])
const keys = [
  'nights','avgBed','avgDurationMin','weekdayCount','weekendCount','weekendShiftMin',
  'feelingCount','refreshedCount','habits'
]

function count(value, max) {
  requireInput(Number.isInteger(value) && value >= 0 && value <= max, '统计数量不合法。')
  return value
}
function minutes(value, min = -1440, max = 1440) {
  if (value == null) return null
  requireInput(Number.isFinite(value) && value >= min && value <= max, '时间统计不正确。')
  return Math.round(value)
}

export function validatedSummary(input) {
  fields(input, keys)
  const nights = count(input.nights, 30)
  requireInput(nights >= 3, '至少记录 3 晚后再分析。')
  const avgBed = input.avgBed
  requireInput(typeof avgBed === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(avgBed),
    '平均入睡时间格式应为 HH:MM。')
  const weekdayCount = count(input.weekdayCount, nights)
  const weekendCount = count(input.weekendCount, nights)
  requireInput(weekdayCount + weekendCount === nights, '工作日和周末数量不一致。')
  const feelingCount = count(input.feelingCount, nights)
  const refreshedCount = count(input.refreshedCount, feelingCount)
  requireInput(Array.isArray(input.habits) && input.habits.length <= labels.size)
  const seen = new Set()
  const habits = input.habits.map(item => {
    fields(item, ['label','count','otherCount','bedShiftMin'])
    const label = item.label
    requireInput(labels.has(label) && !seen.has(label), '只允许预设习惯标签。')
    seen.add(label)
    const a = count(item.count, nights)
    const b = count(item.otherCount, nights)
    requireInput(a >= 3 && b >= 3 && a + b <= nights, '习惯比较的有效样本不足。')
    return { label, count: a, otherCount: b, bedShiftMin: minutes(item.bedShiftMin) }
  })
  requireInput(input.avgDurationMin != null)
  const avgDurationMin = minutes(input.avgDurationMin,0,960)
  const shift = minutes(input.weekendShiftMin)
  const weekendShiftMin = Math.min(weekdayCount,weekendCount) < 3 ? null : shift
  return { nights, avgBed, avgDurationMin, weekdayCount, weekendCount, weekendShiftMin,
    feelingCount, refreshedCount, habits }
}

const systemMessage = '写一段简短、温和的中文作息回顾，最多 160 字纯文本。只根据给出的个人汇总，明确样本是最近记录的若干夜晚。先说一个可验证的观察，再说一个可选、容易尝试的小行动。不要推断病症、病因、睡眠深浅或个人特质，不要提供医疗建议，不要给健康打分，不要把同时出现说成因果，不要编造数据或日期。样本不足时说明限制。weekendShiftMin 为周末比工作日晚睡的分钟数，bedShiftMin 为勾选该标签比未勾选时晚睡的分钟数，正值代表较晚，负值较早。空值不做推断。'

export function createAnalyst(env, fetchImpl = fetch) {
  const target = env.MOON_AI_URL
  const model = env.MOON_AI_MODEL
  const secret = env.MOON_AI_KEY
  if (!target || !model || !secret) return null
  const url = new URL(target)
  const loopback = url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if ((url.protocol !== 'https:' && !loopback) || url.username || url.password || url.search || url.hash) {
    throw new Error('MOON_AI_URL 必须为 HTTPS 或本机地址，不能含口令或查询参数。')
  }
  let active = 0
  return async function analyze(input) {
    fields(input, ['summary'])
    const summary = validatedSummary(input.summary)
    if (active >= 2) throw new ApiError(429,'正在生成其他回顾，请稍后重试。','RATE_LIMITED')
    active++
    try {
      const result = await fetchImpl(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type':'application/json', Authorization:'Bearer ' + secret },
        body: JSON.stringify({
          model,
          messages: [
            { role:'system', content:systemMessage },
            { role:'user', content:JSON.stringify(summary) }
          ], stream:false
        })
      })
      if (!result.ok || !result.body) {
        await result.body?.cancel()
        throw new Error('Upstream failed')
      }
      const chunks = []
      let bytes = 0
      for await (const chunk of result.body) {
        bytes += chunk.length
        if (bytes > 128 * 1024) throw new Error('Response too large')
        chunks.push(chunk)
      }
      const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      const text = payload.choices?.[0]?.message?.content
      if (typeof text !== 'string' || !text.trim()) throw new Error('Missing text')
      return { text: [...text.trim()].slice(0,600).join('') }
    } catch {
      throw new ApiError(502, '本次智能回顾未能生成，请稍后重试或使用本地分析。','AI_UNAVAILABLE')
    } finally {
      active--
    }
  }
}
