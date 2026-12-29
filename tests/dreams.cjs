// Run with Node.js. Storage, modal responses and canvas are isolated in memory.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const api = require('../utils/dreams.js')
const fixed = new Date(2026, 11, 29, 22, 30).getTime()
const file = ext => fs.readFileSync(path.join(__dirname, '../pages/dream/dream.' + ext), 'utf8')
const data = new Map()
const drawings = []
const reads = []
const app = { globalData: { statusBarHeight: 20 } }
let page, bar, confirm = true, lastToast, error = false
const canvas = {
  getContext() {
    const check = (...args) => args.forEach(x => assert.ok(Number.isFinite(x)))
    const gradient = (...args) => {
      check(...args)
      return { addColorStop(value, color) { assert.ok(value >= 0 && value <= 1 && color) } }
    }
    const noop = () => {}
    return {
      beginPath: noop, closePath: noop, fill: noop, stroke: noop, save: noop, restore: noop,
      createLinearGradient: gradient, createRadialGradient: gradient, setTransform: check,
      fillRect: check, scale: check, translate: check, arc: check, moveTo: check, lineTo: check,
      bezierCurveTo: check, quadraticCurveTo: check
    }
  }
}
global.wx = {
  getStorageSync(key) { return structuredClone(data.get(key)) },
  setStorageSync(key, value) {
    if (error) throw Error('quota')
    data.set(key, structuredClone(value))
  },
  removeStorageSync(key) { data.delete(key) },
  showModal(options) { options.success({ confirm }) },
  showToast(options) { lastToast = options.title },
  hideTabBar() { bar = false },
  showTabBar() { bar = true },
  setTabBarStyle() {},
  getWindowInfo() { return { pixelRatio: 2 } },
  nextTick(f) { f() },
  createSelectorQuery() {
    return {
      in() { return this },
      select(id) { this.id = id; return this },
      fields() { return this },
      exec(done) {
        drawings.push(this.id)
        done([{ node: canvas, width: 360, height: 187 }])
      }
    }
  }
}
global.getApp = () => app
global.Page = p => {
  page = p
  p.setData = patch => { Object.assign(p.data, patch); reads.push(structuredClone(patch)) }
}
require('../pages/dream/dream.js')
const field = value => ({ detail: { value } })
const e = data => ({ currentTarget: { dataset: data } })
const reset = () => { confirm = true; data.clear(); error = false; drawsClear(); lastToast = '' }
function drawsClear() { drawings.length = 0; reads.length = 0 }
const seed = now => {
  const sample = api.demo(now)
  for (const [key, value] of Object.entries(sample)) wx.setStorageSync(key, value)
  return sample
}

test('demo schema, tag deduplication, invalid input and per-dream counts', () => {
  const sample = api.demo(fixed)
  for (const key of ['dreams', 'future_letters']) {
    const list = sample[key]
    assert.ok(api.validate(key, list))
    assert.ok(!api.validate(key, [list[0],list[0]]))
    assert.ok(!api.validate(key, [null]))
    assert.ok(!api.validate(key, [{ ...list[0], id: 'wrong id' }]))
  }
  assert.ok(!api.validate('unknown', []))
  assert.ok(!api.isLetter({...sample.future_letters[1],readAt:fixed}))
  assert.ok(!api.isDream({...sample.dreams[0],tags:['z'.repeat(21)]}))
  assert.ok(!api.isDream({...sample.dreams[0],dateKey:'2026-02-29'}))
  assert.ok(!api.isDream({...sample.dreams[0],type:'unsupported'}))
  assert.deepEqual(api.splitTags(' #abc , ABC，　海边#海边、朋友；自定义'), ['abc','海边','朋友','自定义'])
  const stats = api.summarize(sample.dreams)
  assert.equal(stats.count,8)
  assert.equal(stats.keywords.find(w => w.name === '海边').count,3)
  assert.equal(stats.keywords.find(w => w.name === '鲸鱼').count,2)
  assert.equal(stats.types.reduce((n,x)=>n+x.count,0),8)
  assert.ok(api.matches(sample.dreams[0], '发光', 'sweet'))
  assert.equal(api.matches(sample.dreams[0], '发光', '',true),false)
  assert.equal(api.matches(sample.dreams[0], '鲸鱼', 'strange',true),false)
  for (const word of stats.keywords) {
    assert.equal(sample.dreams.filter(r=>api.matches(r,word.name,'',true)).length,word.count)
  }
})

test('calendar arithmetic, leap days, year boundaries and future full moons', () => {
  const dt = s => new Date(s+'T22:00:00').getTime()
  const expect = (ref, mode, key, custom) => {
    const stamp = api.unlockTime(mode,dt(ref),custom)
    assert.equal(api.keyOf(stamp), key)
    assert.equal(new Date(stamp).getHours(),8)
  }
  expect('2028-01-31','month','2028-02-29')
  expect('2027-01-31','month','2027-02-28')
  expect('2028-02-29','year','2029-02-28')
  expect('2027-12-31','tomorrow','2028-01-01')
  expect('2027-12-28','week','2028-01-04')
  expect('2026-08-05','date','2030-01-01','2030-01-01')
  assert.equal(api.unlockTime('date',fixed,api.keyOf(fixed)),0)
  assert.equal(api.unlockTime('date',fixed,'2027-02-30'),0)
  assert.equal(api.unlockTime('unknown',fixed),0)
  for(let i=-200;i<900;i+=2) {
    const t=fixed+i*86400000
    const moon=api.unlockTime('moon',t)
    assert.ok(moon>t && moon-t<=30*86400000)
    assert.equal(moon%60000,0)
    assert.ok(api.unlockTime('moon',moon)-moon>29*86400000)
    const sample=api.demo(t)
    assert.ok(api.validate('future_letters',sample.future_letters))
    assert.ok(api.validate('dreams',sample.dreams))
  }
})

test('letter locking, read receipt and deletion for all six delivery options',()=>{
  reset()
  for(const {key} of api.OCCASIONS){
    const mail = api.postLetter({occasion:key,text:' 此刻的你，过得好吗？ ',dateKey:'2030-10-31'},fixed)
    assert.equal(api.openLetter(mail.id,mail.unlockAt-1),null)
    assert.equal(api.letters().find(v=>v.id===mail.id).readAt,0)
    assert.equal(api.openLetter(mail.id,mail.unlockAt).text,'此刻的你，过得好吗？')
    assert.equal(api.openLetter(mail.id,mail.unlockAt+86400000).readAt,mail.unlockAt)
    api.remove('future_letters',mail.id)
    assert.equal(api.openLetter(mail.id,mail.unlockAt),null)
  }
  assert.throws(()=>api.postLetter({text:' ', occasion:'week'},fixed))
  assert.throws(()=>api.postLetter({text:'hello', occasion:'date',dateKey:'2024-01-01'},fixed))
  assert.equal(api.letters().length,0)
})

test('journal CRUD, legacy-safe reads, tags and future exclusion',()=>{
  reset()
  const input={type:'sweet',dateKey:api.keyOf(fixed),text:'',tags:[]}
  const initial=api.saveDream(input,fixed)
  const updated=api.saveDream({...input,id:initial.id,text:'梦 · <foo>',tags:['朋友','朋友']},fixed+2000)
  assert.equal(updated.createdAt,fixed)
  assert.equal(updated.updatedAt,fixed+2000)
  assert.equal(api.dreams().length,1)
  assert.equal(api.dreams()[0].text,'梦 · <foo>')
  assert.deepEqual(api.dreams()[0].tags,['朋友'])
  assert.throws(()=>api.saveDream({...input,dateKey:'2026-12-30'},fixed))
  assert.throws(()=>api.saveDream({...input,dateKey:'2026-11-31'},fixed))
  assert.throws(()=>api.saveDream({...input,tags:Array.from('123456789')},fixed))
  assert.throws(()=>api.saveDream({...input,text:'a'.repeat(4001)},fixed))
  api.remove('dreams',initial.id)
  assert.equal(api.dreams().length,0)
  assert.throws(()=>api.saveDream({...input,id:initial.id},fixed))
  data.set('dreams',[{bad:true}])
  assert.throws(()=>api.saveDream(input,fixed))
  assert.deepEqual(data.get('dreams'),[{bad:true}])
})

test('小岛按挂起时间排序，允许旧版记录和同日多场梦，编辑与搜索不改变收藏',()=>{
  reset()
  const input={dateKey:api.keyOf(fixed),text:'月亮与小岛',tags:['海边'],type:'sweet'}
  const first=api.saveDream(input,fixed)
  const second=api.saveDream({...input,text:'鲸鱼与列车',type:'strange'},fixed+1)
  assert.ok(!('pinnedAt' in first))
  assert.deepEqual(api.pinned(),[])
  for(const v of [-1,0,NaN,Infinity,1.2,'123',true,null]){
    assert.equal(api.isDream({...first,pinnedAt:v}),false)
    assert.throws(()=>api.togglePin(first.id,v),/时间/)
  }
  assert.throws(()=>api.togglePin('missing',fixed),/不存在/)
  assert.deepEqual(api.pinned(),[])
  api.togglePin(second.id,fixed+2)
  const pinned=api.togglePin(first.id,fixed+3)
  assert.equal(pinned.pinnedAt,fixed+3)
  const saved=api.saveDream({...input,id:first.id,text:'月亮与海边',type:'hazy'},fixed+4)
  assert.equal(saved.pinnedAt,fixed+3)
  assert.equal(saved.updatedAt,fixed+4)
  assert.deepEqual(api.pinned().map(d=>d.id),[first.id,second.id])
  assert.ok(api.matches(saved,'海边','hazy',true))
  const unpinned=api.togglePin(first.id,fixed+5)
  assert.ok(!('pinnedAt' in unpinned))
  assert.equal(unpinned.text,'月亮与海边')
  assert.deepEqual(api.pinned().map(d=>d.id),[second.id])
})

test('三场梦挂满时需要明确替换，写入失败不丢原梦，删除后释放位置',()=>{
  reset()
  const sample=seed(fixed).dreams
  const island=api.pinned()
  assert.equal(api.PIN_LIMIT,3)
  assert.deepEqual(island.map(d=>d.id),['demo_d_1','demo_d_3','demo_d_18'])
  assert.deepEqual(api.pinned(sample),island)
  assert.ok(island[0].text.includes('鲸鱼'))
  const extra=sample[3], replaced=island[1]
  const overfull=sample.map(row=>row.id===extra.id?{...row,pinnedAt:fixed}:row)
  assert.ok(!api.validate('dreams',overfull))
  assert.throws(()=>api.togglePin(extra.id,fixed),/已挂满/)
  assert.throws(()=>api.togglePin(extra.id,fixed,extra.id),/重新选择/)
  assert.throws(()=>api.togglePin(extra.id,fixed,'missing'),/重新选择/)
  assert.deepEqual(data.get('dreams'),sample)
  error=true
  try{assert.throws(()=>api.togglePin(extra.id,fixed,replaced.id),/quota/)}
  finally{error=false}
  assert.deepEqual(data.get('dreams'),sample)
  api.togglePin(extra.id,fixed,replaced.id)
  assert.deepEqual(api.pinned().map(d=>d.id),[extra.id,island[0].id,island[2].id])
  const previous=api.dreams().find(d=>d.id===replaced.id)
  assert.ok(!('pinnedAt' in previous))
  assert.equal(previous.text,replaced.text)
  api.remove('dreams',extra.id)
  assert.equal(api.pinned().length,2)
  api.togglePin(replaced.id,fixed+1)
  assert.equal(api.pinned()[0].id,replaced.id)
  assert.equal(api.dreams().length,sample.length-1)
})

test('template expression syntax, controls and adapter bindings', ()=>{
  const template=file('wxml')
  const actions=Array.from(template.matchAll(/(?:bind|catch)(?:tap|input|change)="(\w+)"/g), m=>m[1])
  for(const action of actions) assert.equal(typeof page[action], 'function', action)
  const compile = s=>s.replace(/'[^']*'|\.[a-zA-Z_]\w*|[a-zA-Z_]\w*/g, t=>/^['.]|^(true|false|null)$/.test(t)?t:'s.'+t)
  for(const [,expr] of template.matchAll(/\{\{([^}]+)\}\}/g)) new vm.Script('s=>('+compile(expr)+')')
  assert.equal(file('wxss').split('{').length, file('wxss').split('}').length)
  assert.doesNotThrow(()=>JSON.parse(file('json')))
})

test('page lifecycle, illustration, direct actions, sealed-body isolation, search and edits',t=>{
  reset()
  t.after(()=>page.onUnload())
  const sample=seed(Date.now())
  page.onLoad(); page.onShow();page.onReady()
  assert.equal(drawings[0], '#dream-sky')
  assert.equal(page.data.skyStars.length,3)
  assert.equal(page.data.dreamCount,8)
  assert.equal(page.data.unread,1)
  assert.equal(bar,true)
  assert.ok(!JSON.stringify(reads).includes(sample.future_letters[1].text))
  page.openLetter(e({id:sample.future_letters[1].id}))
  assert.equal(page.data.panel,'sealed')
  assert.ok(!JSON.stringify(reads).includes(sample.future_letters[1].text))
  page.closeCompose()
  page.openLetter(e({id:sample.future_letters[0].id}))
  assert.equal(page.data.panel,'opened')
  assert.equal(page.data.chosenLetter.text,sample.future_letters[0].text)
  assert.equal(page.data.unread,0)
  confirm=false;page.deleteEntry();assert.equal(page.data.letterCount,2)
  confirm=true;page.deleteEntry();assert.equal(page.data.letterCount,1)
  page.showInsights();page.findWord(e({word:'鲸鱼'}))
  assert.equal(page.data.rows.length,2)
  page.filterKind(e({type:'nightmare'}))
  assert.equal(page.data.rows.length,0)
  page.clearSearch()
  for(const row of sample.dreams) {
    page.openStar(e({id:row.id}))
    assert.equal(drawings.at(-1),'#dream-art')
    assert.equal(page.data.selected.id,row.id)
    page.closeCompose()
  }
  page.openDream(e({id:sample.dreams[0].id}))
  page.editDream();page.onDraft(field('新梦'));page.onTags(field('山谷 列车'));page.pickMood(e({type:'strange'}))
  page.saveEntry()
  assert.equal(api.dreams()[0].text,'新梦')
  assert.equal(page.data.dreamCount,8)
  page.openDream(e({id:sample.dreams[0].id}))
  page.deleteEntry()
  assert.equal(page.data.dreamCount,7)
  for(const [action,panel] of [['write','dream'],['letter','letter'],['inbox','']]){
    wx.setStorageSync('dream_action',action)
    page.onShow()
    assert.equal(page.data.panel,panel)
    assert.equal(data.has('dream_action'),false)
    assert.equal(bar,!panel)
    page.closeCompose()
  }
  page.writeLetter()
  page.onDraft(field('给一周后的我'))
  page.pickOccasion(e({key:'week'}))
  confirm=false; page.closeCompose();assert.equal(page.data.panel,'letter')
  page.saveEntry()
  assert.equal(page.data.letterCount,2)
  assert.equal(page.data.shelf,'letters')
  page.writeDream()
  page.onDraft(field('不丢掉的梦'))
  error=true;page.saveEntry()
  assert.equal(page.data.draft,'不丢掉的梦')
  assert.equal(page.data.formError,lastToast)
  error=false;page.saveEntry()
  assert.equal(page.data.dreamCount,8)
  assert.equal(page.data.shelf,'journal')
})
