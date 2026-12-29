// node tests/browser-ai.mjs after the web build. Requires playwright-core and Chrome/Edge.
// An isolated demo browser talks to a fresh loopback service. The model is entirely in memory.
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { listenMoon } from '../server/server.mjs'

const tests = realpathSync(dirname(fileURLToPath(import.meta.url)))
const model = 'demo-summary-echo'
const secret = 'test-only-model-secret'
const target = 'http://127.0.0.1:1/v1/chat/completions'
const upstream = [], requests = [], errors = []

function echo(data) {
  return '示例回顾共 '+data.nights+' 晚，平均 '+data.avgBed+' 休息。<em data-demo="moon">原样文字</em> &amp; {{avgBed}}'
}

async function fakeModel(url, opts) {
  const body = JSON.parse(opts.body)
  upstream.push({url:String(url),method:opts.method,auth:opts.headers.Authorization,body})
  const summary = JSON.parse(body.messages[1].content)
  return Response.json({choices:[{message:{content:echo(summary)}}]})
}

// Keep this allowlist independent of the implementation in server/ai.mjs.
function checkSummary(s) {
  assert.deepEqual(Object.keys(s).sort(),[
    'nights','avgBed','avgDurationMin','weekdayCount','weekendCount','weekendShiftMin',
    'feelingCount','refreshedCount','habits'
  ].sort())
  assert.equal(s.nights,30)
  assert.match(s.avgBed,/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  const inRange = (n,min,max) => assert.ok(Number.isInteger(n) && n>=min && n<=max)
  inRange(s.avgDurationMin,1,960)
  inRange(s.weekdayCount,3,30)
  inRange(s.weekendCount,3,30)
  assert.equal(s.weekdayCount+s.weekendCount,s.nights)
  inRange(s.weekendShiftMin,-1440,1440)
  inRange(s.feelingCount,0,s.nights)
  inRange(s.refreshedCount,0,s.feelingCount)
  assert.ok(Array.isArray(s.habits) && s.habits.length)
  const labels = new Set(['咖啡','运动','刷视频','游戏','学习','加班','阅读','聊天','心情低落'])
  for (const h of s.habits) {
    assert.deepEqual(Object.keys(h).sort(),['bedShiftMin','count','label','otherCount'])
    assert.ok(labels.delete(h.label),'只能发送预设且不重复的习惯标签')
    inRange(h.count,3,s.nights)
    inRange(h.otherCount,3,s.nights-h.count)
    inRange(h.bedShiftMin,-1440,1440)
  }
}

function checkPrivacy(demo,wire) {
  assert.doesNotMatch(wire,/sleepAt|wakeAt|lateReason|dateKey|createdAt|diary|dreams|future_letters|notes|20\d\d-\d\d-\d\d/)
  for (const list of [demo.notes,demo.dreams,demo.future_letters,demo.sleep_records]) {
    assert.ok(list.length,'示例中应包含所有被排除的数据类型')
    for (const row of list) {
      for (const value of [row.id,row.text,row.diary,row.lateReason,row.sleepAt,row.wakeAt,row.createdAt]) {
        if (value) assert.ok(!wire.includes(String(value).split('\n')[0]),'检测到示例原始记录')
      }
    }
  }
}

async function review(service,browser) {
  const context = await browser.newContext({
    viewport:{width:1440,height:960},locale:'zh-CN',timezoneId:'Asia/Shanghai',
    serviceWorkers:'block',reducedMotion:'reduce'
  })
  context.setDefaultTimeout(8000)
  context.on('weberror',e=>errors.push(e.error().message))
  await context.route('**/*',route=>{
    const req = route.request(), url = new URL(req.url())
    const path = url.pathname
    if (url.origin!==service.url || url.search || !['/','/favicon.ico','/api/status','/api/connect','/api/ai/analyze'].includes(path)) {
      errors.push('已阻止非预期请求')
      return route.abort()
    }
    if (path.startsWith('/api/')) requests.push({path,method:req.method(),body:req.postData(),headers:req.headers()})
    return route.continue()
  })
  const page = await context.newPage()
  const frame = page.frameLocator('#mini')
  const el = selector => frame.locator(selector)
  const dialog = el('dialog.wxp-dialog[open]')
  const button = name => frame.getByRole('button',{name,exact:true})
  const paths = () => requests.map(r=>r.path)
  const connected = ['/api/status','/api/connect']
  const home = await page.goto(service.url+'/')
  assert.equal(home.status(),200,'请先运行 node web/build.mjs')
  await page.locator('[data-source="demo"][aria-pressed="true"]').waitFor()
  await page.locator('[data-tab="me"]').click()
  await el('.m-footer').filter({hasText:'示例模式'}).waitFor()

  // Compare against records actually present in this demo via its normal local export.
  await el('[data-id="vault"]').click()
  await el('[data-id="json"]').click()
  const [file] = await Promise.all([page.waitForEvent('download'),button('导出').click()])
  const exported = JSON.parse(readFileSync(await file.path(),'utf8'))
  const demo = exported.data
  await el('.m-back').click()
  await el('[data-id="ai"]').click()
  await el('.m-link').filter({hasText:'查看将发送的汇总'}).click()
  const preview = JSON.parse(await el('.m-code').innerText())
  checkSummary(preview)
  assert.deepEqual(paths(),[])
  await el('.m-overlay button').filter({hasText:'连接服务'}).click()
  const generate = button('生成本次回顾')
  await generate.waitFor()
  assert.deepEqual(paths(),connected)
  assert.equal(requests[0].body,null)
  assert.equal(requests[1].body,'{}')
  assert.equal(upstream.length,0)

  const ask = async () => {
    await generate.click()
    await dialog.waitFor()
    const notice = await dialog.innerText()
    assert.match(notice,/统计/)
    assert.match(notice,/星语.*梦境.*信件.*日期/)
  }
  const cancel = async () => {
    await dialog.getByRole('button',{name:'取消',exact:true}).click()
    await dialog.waitFor({state:'detached'})
    await el('.m-overlay button:not([disabled])').filter({hasText:'生成本次回顾'}).waitFor()
  }
  await ask()
  assert.deepEqual(paths(),connected)
  await cancel()
  await ask()
  assert.deepEqual(paths(),connected)
  assert.equal(upstream.length,0)
  console.log('✓ 查看汇总、连接、取消、重新打开授权框均未发送分析请求')

  const [response] = await Promise.all([
    page.waitForResponse(service.url+'/api/ai/analyze'),
    dialog.getByRole('button',{name:'允许一次',exact:true}).click()
  ])
  assert.equal(response.status(),200)
  assert.deepEqual(paths(),[...connected,'/api/ai/analyze'])
  const sent = requests.at(-1)
  assert.equal(sent.method,'POST')
  assert.deepEqual(JSON.parse(sent.body),{summary:preview})
  assert.equal(upstream.length,1)
  const call = upstream[0]
  assert.equal(call.url,target)
  assert.equal(call.method,'POST')
  assert.equal(call.auth,'Bearer '+secret)
  assert.deepEqual(Object.keys(call.body).sort(),['messages','model','stream'])
  assert.equal(call.body.model,model)
  assert.equal(call.body.stream,false)
  assert.deepEqual(call.body.messages.map(m=>m.role),['system','user'])
  assert.deepEqual(JSON.parse(call.body.messages[1].content),preview)
  const wire = JSON.stringify([requests,call.body])
  assert.ok(!wire.includes(secret))
  checkPrivacy(demo,wire)
  console.log('✓ 前端预览、服务收到的汇总与模拟上游一致，未包含正文、日期、原始打卡或凭证')

  const text = echo(preview)
  assert.deepEqual(await response.json(),{text})
  const output = el('.m-prose').filter({hasText:'示例回顾共'})
  await output.waitFor()
  assert.equal(await output.textContent(),text)
  assert.equal(await output.locator('*').count(),0,'模型返回内容必须按纯文本渲染')
  await ask()
  await cancel()
  assert.equal(upstream.length,1)
  assert.deepEqual(paths(),[...connected,'/api/ai/analyze'])
  console.log('✓ 模拟回复原样显示，标签未变成元素，再次生成仍需同意')

  // Limit the same demo to two, then three, actual nights via the normal file chooser.
  for (const n of [2,3]) {
    const sleep_records = demo.sleep_records.filter(r=>r.kind==='night').slice(-n)
    const short = {...exported,data:{...demo,sleep_records}}
    await el('.m-back').click()
    await el('[data-id="vault"]').click()
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),button('选择备份并预览').click()
    ])
    await chooser.setFiles({
      name:'short-demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(short))
    })
    await el('[data-op="replace"]').click()
    await dialog.getByRole('button',{name:'确认',exact:true}).click()
    await el('.m-note').filter({hasText:'恢复完成'}).waitFor()
    await el('.m-back').click()
    await el('[data-id="ai"]').click()
    await el('.m-link').filter({hasText:'查看将发送的汇总'}).click()
    assert.equal(JSON.parse(await el('.m-code').innerText()).nights,n)
    assert.equal(await generate.isDisabled(),n<3)
    assert.equal(await output.count(),0)
    if (n===2) await el('.m-prose').filter({hasText:/3 晚/}).waitFor()
    else { await ask(); await cancel() }
  }
  assert.equal(upstream.length,1)
  assert.deepEqual(paths(),[...connected,'/api/ai/analyze'])
  assert.deepEqual(errors,[])
  console.log('✓ 两晚时提示且禁用，三晚时可申请，取消后无新增请求')
}

const dir = mkdtempSync(join(tests,'.browser-ai-'))
let service,browser
try {
  for (const key of ['TMP','TEMP','TMPDIR']) process.env[key] = dir
  const { chromium } = createRequire(import.meta.url)('playwright-core')
  const executablePath = [process.env.MOON_CHROME,process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p && existsSync(p))
  service = await listenMoon({
    env:{MOON_PORT:'0',MOON_DATA_DIR:join(dir,'service'),MOON_AI_URL:target,
      MOON_AI_MODEL:model,MOON_AI_KEY:secret},
    fetchImpl:fakeModel
  })
  browser = await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']})
  await review(service,browser)
} finally {
  await browser?.close()
  await service?.close()
  const path = realpathSync(dir)
  assert.equal(dirname(path),tests)
  assert.match(basename(path),/^\.browser-ai-[A-Za-z0-9]{6}$/)
  rmSync(path,{recursive:true,maxRetries:5,retryDelay:200})
}
