// Build the file with node web/build.mjs, then run node tests/browser-dream.mjs.
// Requires playwright-core on NODE_PATH. Optional CHROME_PATH and DREAM_RESULTS.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const { chromium } = createRequire(import.meta.url)('playwright-core')
const executablePath = [process.env.CHROME_PATH, process.env.MOON_CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => p && existsSync(p))
const out = process.env.DREAM_RESULTS
if (out) await mkdir(out, {recursive:true})
const browser = await chromium.launch({executablePath, headless:true, args:['--disable-background-networking']})
const desktop = {width:1440, height:900}
const small = {width:320, height:568}
const errors = []
try {
  const page = await browser.newPage({viewport:desktop, locale:'zh-CN', timezoneId:'Asia/Shanghai',
    reducedMotion:'reduce', serviceWorkers:'block', hasTouch:true})
  page.setDefaultTimeout(6000)
  page.on('pageerror', err => errors.push(err.message))
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  await page.route(/^https?:/, r => { errors.push('Unexpected network request'); return r.abort() })
  const mini = page.frameLocator('#mini')
  const el = sel => mini.locator(sel)
  const tap = sel => el(sel).first().tap()
  const text = sel => el(sel).innerText()
  const wait = sel => el(sel).first().waitFor()
  const count = sel => el(sel).count()
  const close = async () => { await tap('.d-close'); await el('.d-mask').waitFor({state:'detached'}) }
  const save = async () => { await tap('.d-bottom .d-primary'); await el('.d-mask').waitFor({state:'detached'}) }
  const shot = async name => {
    if (!out) return
    await el('.wxp-toast').waitFor({state:'hidden'})
    await page.locator('#screen').screenshot({path:join(out, name+'.png'), animations:'disabled'})
  }
  const activate = async () => {
    await page.locator('[data-tab=dream]').tap()
    await wait('.dream')
  }
  const own = async () => {
    await page.locator('[data-source=own]').tap()
    await page.locator('[data-source=own][aria-pressed=true]').waitFor()
  }
  const ids = sel => el(sel).evaluateAll(nodes => nodes.map(n => n.dataset.id))
  const checkBottles = async (total, pinned, kinds) => {
    await wait('.d-entry .d-bottle')
    if (pinned) await wait('.d-float .d-float-bottle')
    assert.equal(await count('.d-entry'), total)
    assert.equal(new Set(await ids('.d-entry')).size, total)
    assert.equal(await count('.d-float'), pinned)
    assert.equal(await count('.d-entry .d-bottle'), total)
    assert.equal(await count('.d-float .d-float-bottle'), pinned)
    assert.equal(await count('.d-entry .d-cork,.d-float .d-cork'), total+pinned)
    assert.deepEqual(new Set(await ids('.d-entry.d-kept')),new Set(await ids('.d-float')))
    await el('.d-cork').evaluateAll(nodes => Promise.all(nodes.map(img=>img.decode())))
    assert.equal(await count('.d-entry-body,.d-snippet,.d-entry .d-tags'), 0)
    // Verify the actual decoded images in the offline edition, not just their paths.
    const report = await el('.d-entry .d-bottle, .d-float .d-float-bottle').evaluateAll(async nodes => {
      const kinds = new Set(), bad = []
      for (const node of nodes) {
        const img = node.matches('img') ? node : node.querySelector('img')
        if (!img) { bad.push('Missing image'); continue }
        await img.decode()
        const box = img.getBoundingClientRect()
        if (!img.currentSrc.startsWith('data:image/') || !img.naturalWidth || !img.naturalHeight ||
            box.width < 10 || box.height < 15) bad.push(img.className)
        const entry = node.closest('.d-entry')
        if (entry) {
          kinds.add(img.currentSrc)
          const date = entry.querySelector('.d-day')?.getBoundingClientRect()
          if (!date || date.top >= box.top || Math.abs(date.left + date.width/2 - box.left - box.width/2) > box.width/2) {
            bad.push('Date must sit over its hanging bottle')
          }
        }
      }
      return {bad, kinds:kinds.size}
    })
    assert.deepEqual(report.bad, [])
    assert.equal(report.kinds,kinds)
  }
  const pinState = async active => {
    await el('.d-pin').filter({hasText:active ? /取下/ : /挂到岛上/}).waitFor()
  }
  const addDream = async (day, type, story) => {
    await tap('.d-actions .d-primary')
    await el('.d-panel picker input').fill(day)
    await tap('.d-choice[data-type='+type+']')
    await el('.d-body-input').fill(story)
    await save()
    await wait('.d-entry')
  }
  const canvas = async sel => {
    await wait(sel)
    for (let i=0;i<35;i++) {
      const measured = await el(sel).evaluate(cv => {
        const {width, height} = cv
        if (width < 150 || height < 70) return null
        const pixels = cv.getContext('2d').getImageData(0,0,width,height).data
        let drawn = 0
        const colors = new Set()
        for (let j=0;j<pixels.length;j+=52) {
          if (!pixels[j+3]) continue
          colors.add((pixels[j]<<16) + (pixels[j+1]<<8) + pixels[j+2])
          drawn++
        }
        return {drawn, colors:colors.size, width, height}
      })
      if (measured && measured.drawn > 300 && measured.colors > 80) return measured
      await page.waitForTimeout(80)
    }
    throw Error('Empty or unpainted canvas '+sel)
  }
  const fits = async () => {
    const clipped = await el('.dream').evaluate(root => {
      const bad = []
      const targets = '.d-head,.d-heading,.d-actions,.d-tabs,.d-keywords,.d-panel,.d-bottom,.d-choice-row,.d-occasions,.d-field,.d-entry,.d-pin,.d-float,.d-body-input,.d-mail-time,.d-panel-scroll,.d-scroll'
      for (const node of [root,...root.querySelectorAll(targets)]) {
        const r = node.getBoundingClientRect()
        if (r.left < -1 || r.right > innerWidth+1 || node.scrollWidth > node.clientWidth+2) bad.push(node.className)
        if (node.matches('.d-panel,.d-bottom') && (r.top<0 || r.bottom>innerHeight+1)) bad.push(node.className+' vertical')
      }
      return bad
    })
    assert.deepEqual(clipped, [])
  }

  await page.clock.install({time:new Date('2026-12-20T22:00:00+08:00')})
  await page.goto(new URL('../枕星月眠 V2.html',import.meta.url).href)
  await activate()
  await wait('.dream.night .d-entry')
  await checkBottles(8,3,4)
  assert.doesNotMatch(await text('body'), /山顶开着|没有轨道的列车|#书店|#鲸鱼/)
  const favorites = await ids('.d-float')
  assert.deepEqual(favorites, ['demo_d_1','demo_d_3','demo_d_18'])
  assert.notDeepEqual(favorites, (await ids('.d-entry')).slice(0,3))
  await canvas('#dream-sky')
  await fits()
  await shot('night')
  await tap('.d-float')
  await canvas('#dream-art')
  assert.match(await text('.d-entry-body'), /鲸鱼/)
  await pinState(true)
  await shot('whale')
  await close()
  await tap('.d-entry[data-id="demo_d_5"]')
  await pinState(false)
  assert.match(await text('.d-entry-body'), /风铃/)
  await tap('.d-pin')
  await wait('.wxp-sheet')
  assert.equal(await count('.wxp-sheet .wxp-btn:not(.wxp-cancel)'), 3)
  await tap('.wxp-sheet .wxp-cancel')
  await pinState(false)
  assert.deepEqual(await ids('.d-float'), favorites)
  await tap('.d-pin')
  await tap('.wxp-sheet .wxp-btn:not(.wxp-cancel)')
  await pinState(true)
  await close()
  const swapped = await ids('.d-float')
  assert.equal(swapped.length, 3)
  assert.ok(swapped.includes('demo_d_5'))
  const removed = favorites.filter(id=>!swapped.includes(id))
  assert.equal(removed.length, 1)
  assert.equal(await count('.d-entry'),8)
  await tap('.d-entry[data-id="'+removed[0]+'"]')
  await pinState(false)
  await close()
  await tap('.d-float[data-id="demo_d_5"]')
  assert.match(await text('.d-entry-body'), /风铃/)
  await tap('.d-pin')
  await pinState(false)
  await close()
  await checkBottles(8,2,4)
  assert.ok(!(await ids('.d-float')).includes('demo_d_5'))
  await tap('.d-entry[data-id="'+removed[0]+'"]')
  await tap('.d-pin')
  await pinState(true)
  await close()
  assert.deepEqual(new Set(await ids('.d-float')), new Set(favorites))
  console.log('✓ Dream bottles hide text until opened, three favorites, cancel or replace, unpin without deleting')
  await tap('.d-control')
  await wait('.d-distribution')
  assert.equal(await count('.d-distribution'), 4)
  const whale = '.d-keywords.detail [data-word=鲸鱼]'
  assert.match(await text(whale), /2/)
  await tap(whale)
  await wait('.d-search')
  assert.equal(await count('.d-entry'), 2)
  await tap('.d-filter-btn[data-type=nightmare]')
  await wait('.d-empty')
  assert.equal(await count('.d-entry'), 0)
  await tap('.d-link')
  await page.locator('[data-time=day]').click()
  await wait('.dream.day .d-entry')
  await canvas('#dream-sky')
  await checkBottles(8,3,4)
  await fits()
  await shot('morning')
  console.log('✓ Day/night island, four bottle drawings, postcard, counts and keyword search')

  await own()
  await wait('.dream.night .d-empty')
  assert.equal(await count('.d-entry'), 0)
  assert.equal(await count('.d-float'), 0)
  await page.setViewportSize(small)
  await fits()
  await tap('.d-actions .d-primary')
  await wait('.d-tag-input')
  await fits()
  await shot('small-write')
  await el('.d-panel picker input').fill('2026-12-17')
  await tap('.d-choice[data-type=sweet]')
  await el('.d-body-input').fill('松林里聚着紫色的萤火虫。')
  await el('.d-tag-input').fill('松林，寻光 #松林')
  await save()
  await wait('.d-entry')
  await checkBottles(1,0,1)
  assert.equal(await text('.d-day'), '17')
  assert.equal(await text('.d-mood'), '美梦')
  assert.doesNotMatch(await text('body'), /松林里聚着|寻光/)
  await tap('.d-find')
  for (const query of ['寻光','萤火虫','2026-12-17','没有的词']) {
    await el('.d-search-input').fill(query)
    assert.equal(await count('.d-entry'), query === '没有的词' ? 0 : 1)
  }
  await tap('.d-subtle')
  await tap('.d-entry')
  await canvas('#dream-art')
  assert.equal(await text('.d-entry-body'),'松林里聚着紫色的萤火虫。')
  const tags = (await el('.d-keywords.detail .d-word').allInnerTexts()).join('')
  assert.equal(tags.match(/松林/g)?.length,1)
  assert.match(tags,/寻光/)
  await pinState(false)
  await tap('.d-pin')
  await pinState(true)
  await tap('.d-bottom .d-primary')
  assert.equal(await el('.d-body-input').inputValue(),'松林里聚着紫色的萤火虫。')
  await el('.d-body-input').fill('蓝色列车驶入森林里。')
  await tap('.d-choice[data-type=strange]')
  await save()
  await wait('.d-entry')
  await checkBottles(1,1,1)
  const [pinnedId] = await ids('.d-entry')
  assert.deepEqual(await ids('.d-float'),[pinnedId])
  assert.equal(await text('.d-mood'),'奇梦')
  assert.doesNotMatch(await text('body'), /蓝色列车驶入森林里/)
  await tap('.d-float')
  await pinState(true)
  assert.equal(await text('.d-entry-body'),'蓝色列车驶入森林里。')
  await canvas('#dream-art')
  await fits()
  await shot('small-train')
  await close()
  console.log('✓ 320 px dream form, date, tags, search, edit and illustrated detail')

  const letter = '只有明早才可以打开的信。'
  await tap('.d-actions .d-glass')
  await wait('.d-occasion')
  await fits()
  await el('.d-body-letter').fill(letter)
  for (const [key,expected] of [
    ['month',/2027 年 1 月 20 日/], ['year',/2027 年 12 月 20 日/],
    ['week',/2026 年 12 月 27 日/], ['moon',/满月/], ['date',/2027 年/]
  ]) {
    await tap('.d-occasion[data-key='+key+']')
    assert.match(await text('.d-when'),expected)
  }
  await el('.d-panel picker input').fill('2027-02-01')
  assert.match(await text('.d-when'),/2027 年 2 月 1 日/)
  await fits()
  await shot('small-custom')
  await tap('.d-occasion[data-key=tomorrow]')
  assert.match(await text('.d-when'),/2026 年 12 月 21 日 08:00/)
  await save()
  await wait('.d-envelope.sealed')
  await tap('.d-envelope.sealed')
  await wait('.d-sealed-art')
  assert.ok(!(await text('body')).includes(letter))
  assert.equal(await count('.d-prose'),0)
  await fits()
  await shot('sealed')
  await close()
  await page.setViewportSize(desktop)
  await page.reload()
  await own()
  await activate()
  await wait('.d-entry')
  await checkBottles(1,1,1)
  assert.deepEqual(await ids('.d-float'),[pinnedId])
  assert.doesNotMatch(await text('body'), /蓝色列车驶入森林里/)
  await tap('.d-float')
  assert.equal(await text('.d-entry-body'),'蓝色列车驶入森林里。')
  await pinState(true)
  await close()
  await tap('.d-mail-link')
  await wait('.d-envelope.sealed')
  await tap('.d-envelope')
  await page.clock.fastForward(9*3600000+59*60000)
  await wait('.dream.day')
  await wait('.d-sealed-art')
  assert.ok(!(await text('body')).includes(letter))
  await page.clock.fastForward(65000)
  await wait('.d-envelope.fresh')
  assert.equal(await count('.d-mask'),0)
  assert.ok(!(await text('body')).includes(letter))
  await tap('.d-envelope.fresh')
  assert.equal(await text('.d-prose'),letter)
  await shot('arrived')
  await close()
  await wait('.d-envelope.seen')
  await page.locator('[data-tab=stats]').click()
  await activate()
  await tap('.d-mail-link')
  await tap('.d-envelope.seen')
  assert.equal(await text('.d-prose'),letter)
  console.log('✓ Six schedules, persistent local inbox, sealed content, automatic delivery and read receipt')
  await tap('.d-delete')
  await tap('.wxp-confirm')
  await wait('.d-empty-title')
  assert.equal(await count('.d-envelope'),0)
  await tap('.d-mail-link')
  await tap('.d-entry')
  await tap('.d-delete')
  await tap('.wxp-actions button:first-child')
  await wait('.d-entry-body')
  await tap('.d-delete')
  await tap('.wxp-confirm')
  await wait('.d-empty-title')
  assert.equal(await count('.d-entry'),0)
  assert.equal(await count('.d-float'),0)
  await tap('.d-actions .d-glass')
  await el('.d-body-letter').fill('跨过午夜写下的信')
  assert.match(await text('.d-when'), /2026 年 12 月 22 日/)
  await page.clock.fastForward(16*3600000+60000)
  await wait('.dream.night')
  await tap('.d-bottom .d-primary')
  assert.match(await text('.d-error'), /拆信时间已更新/)
  assert.match(await text('.d-when'), /2026 年 12 月 23 日/)
  await save()
  await wait('.d-envelope.sealed')
  await tap('.d-envelope.sealed')
  assert.match(await text('.d-unlock'), /2026 年 12 月 23 日/)
  await tap('.d-delete')
  await tap('.wxp-confirm')
  await wait('.d-empty-title')
  await tap('.d-mail-link')
  await page.setViewportSize(small)
  const sameNight = ['海风把小屋吹到山顶。','纸船经过蓝色的桥。']
  const lastMonth = '我从旧日历里摘下一朵花。'
  await addDream('2026-12-03','sweet',sameNight[0])
  await addDream('2026-12-03','strange',sameNight[1])
  await addDream('2026-11-03','hazy',lastMonth)
  await checkBottles(3,0,3)
  assert.deepEqual(await el('.d-entry .d-day').allInnerTexts(), ['03','03','03'])
  assert.deepEqual((await el('.d-month').allInnerTexts()).map(s=>s.replace(/\s/g,'')),['2026年12月','2026年11月'])
  assert.doesNotMatch(await text('body'), /海风把小屋|纸船经过|旧日历里/)
  await fits()
  await el('.d-entry').last().scrollIntoViewIfNeeded()
  await shot('small-two-months')
  const stories = []
  for(const id of await ids('.d-entry')) {
    await tap('.d-entry[data-id="'+id+'"]')
    stories.push(await text('.d-entry-body'))
    await close()
  }
  assert.deepEqual(new Set(stories),new Set([...sameNight,lastMonth]))
  await tap('.d-find')
  await el('.d-search-input').fill('2026-12-03')
  assert.equal(await count('.d-entry'), 2)
  await el('.d-search-input').fill('2026-11-03')
  assert.equal(await count('.d-entry'), 1)
  await tap('.d-entry')
  assert.equal(await text('.d-entry-body'), lastMonth)
  await close()
  await tap('.d-subtle')
  await page.setViewportSize(desktop)
  console.log('✓ Multiple dreams on one day, prior-month bottle, date filters and local pin persistence')
  await page.locator('[data-source=demo]').click()
  await wait('.d-entry')
  assert.equal(await count('.d-entry'),8)
  assert.deepEqual(errors,[])
  console.log('✓ Confirm/cancel deletion, local/demo isolation, no external requests or browser errors')
} finally {
  await browser.close()
}
