// Native-page adapter. Each tab gets its own document, stylesheet and lifecycle.
const host = parent.preview
const name = host.tab()
const spec = host.page(name)
const root = document.createElement('main')
document.body.appendChild(root)
document.body.dataset.screen = name
const rpx = s=>s.replace(/([0-9]*\.?[0-9]+)rpx/g,(_,n)=>+(+n/7.5).toFixed(5)+'vw')
const style = document.createElement('style')
style.textContent = rpx(spec.css.replace(/(^|\n)page\s*\{/g,'$1body {'))
document.head.appendChild(style)

const wx = createWX({root:document.body,storage:host.storage,tabbar:host.tabbar,navigate:host.navigate})
let app, page, closed = false
const cache = Object.create(null)
class Clock extends Date {
  constructor(...args){super(...(args.length ? args : [host.now()]))}
  static now(){return host.now()}
}
function load(path) {
  const id = path.split('/').pop().replace(/\.js$/,'')
  if (!cache[id]) {
    const mod = cache[id] = {exports:{}}
    factories[id](mod,load,wx,o=>{app=o},()=>app,o=>{page=o},Clock)
  }
  return cache[id].exports
}
const evalExpr = (key,ctx)=>expressions[key.trim()](ctx)
const expr = (raw,ctx)=>evalExpr(raw.slice(2,-2),ctx)
const interpolate = (v,ctx)=>v.replace(/\{\{([^}]+)\}\}/g,(_,key)=>evalExpr(key,ctx)??'')
let seq = 0
function parse(parent) {
  const items = []
  for (const el of parent.childNodes) {
    if (el.nodeType===3 && el.textContent.trim()) {
      items.push({id:seq++,text:el.textContent.trim()})
    } else if (el.nodeType===1 && el.localName!=='page-meta') {
      const a = Object.fromEntries(Array.from(el.attributes,v=>[v.name,v.value]))
      items.push({id:seq++,tag:el.localName,a,children:parse(el)})
    }
  }
  return items
}
const tpl = document.createElement('template')
tpl.innerHTML = spec.html
const tree = parse(tpl.content)
let hold = null, suppress = false
function cancelHold(){
  if (hold) clearTimeout(hold.timer)
  hold=null
}
window.addEventListener('pointerdown',()=>{cancelHold();suppress=false},true)
window.addEventListener('pointermove',e=>{
  if (hold && Math.hypot(hold.x-e.clientX,hold.y-e.clientY)>9) cancelHold()
},true)
window.addEventListener('blur',cancelHold)
for(const evt of ['pointercancel','pointerup']) window.addEventListener(evt,cancelHold,true)
window.addEventListener('click',e=>{
  if (suppress && e.detail) {e.stopImmediatePropagation();e.preventDefault();suppress=false}
},true)

function fire(el,action,e,value) {
  if (!action || closed) return
  const event = {currentTarget:el,target:e.target,detail:{x:e.pageX,y:e.pageY,value},
    changedTouches:[{clientX:e.clientX,clientY:e.clientY,pageX:e.pageX,pageY:e.pageY}]}
  // A press held on the moon changes the weather, without reopening the sheet.
  page[action](event)
  // The native star handler expects a follow-up tap. Browsers suppress it here.
  if (action==='longStar') page._longPressed=false
}
function horizontal(el) {
  let drag
  el.addEventListener('wheel',e=>{
    if (Math.abs(e.deltaY)>Math.abs(e.deltaX) && el.scrollWidth>el.clientWidth) {
      const old=el.scrollLeft
      el.scrollLeft+=e.deltaY
      if(el.scrollLeft!==old)e.preventDefault()
    }
  },{passive:false})
  el.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse' && e.button===0)drag={x:e.clientX,left:el.scrollLeft}
  })
  el.addEventListener('pointermove',e=>{
    if(!drag || !e.buttons)return
    if(Math.abs(e.clientX-drag.x)>4) {
      el.setPointerCapture(e.pointerId)
      suppress=true
      el.scrollLeft=drag.left+drag.x-e.clientX
    }
  })
  for(const evt of ['pointerup','pointercancel','lostpointercapture']) el.addEventListener(evt,()=>{drag=null})
}
const labels={prevMonth:'上个月',nextMonth:'下个月',closeGalaxy:'关闭星河',closeAll:'返回枕边',closeLetters:'返回枕边',toggleWeather:'切换晴雨',openDay:'查看星语'}
function attach(el,t) {
  const a=t.a
  if(t.tag==='input' && a.password)el.type='password'
  const action = a.catchtap||a.bindtap, long=a.bindlongpress
  if(action)el.addEventListener('click',e=>{
    if(a.catchtap)e.stopPropagation()
    fire(el,action,e)
  })
  if(long) {
    el.addEventListener('contextmenu',e=>e.preventDefault())
    el.addEventListener('pointerdown',e=>{
      if(e.button!==0)return
      hold={x:e.clientX,y:e.clientY,timer:setTimeout(()=>{
        suppress=true;hold=null
        fire(el,long,e)
      },480)}
    })
  }
  if((action || long) && !['noop','onPageTap','onSkyTap','closeBubble'].includes(action)) {
    if(t.tag!=='button' && !/mask/i.test(a.class||'')){
      el.tabIndex=0;el.setAttribute('role','button')
      el.addEventListener('keydown',e=>{
        if(e.target!==el || !['Enter',' '].includes(e.key))return
        e.stopPropagation();e.preventDefault()
        if(long && (e.shiftKey||!action))fire(el,long,e)
        else el.click()
      })
    }
    el.setAttribute('data-press','')
    if(labels[action||long])el.setAttribute('aria-label',labels[action||long])
  }
  if(t.tag==='picker') {
    const field=document.createElement('input')
    field.type=a.mode;field.setAttribute('aria-label',a.mode==='time'?'选择时间':'选择日期')
    field.addEventListener('change',e=>{if(field.value && field.validity.valid)fire(el,a.bindchange,e,field.value)})
    field.addEventListener('click',e=>{e.stopPropagation();try{field.showPicker()}catch{}})
    el._field=field
  }
  if(a.bindinput)el.addEventListener('input',e=>fire(el,a.bindinput,e,el.value))
  if('scroll-x' in a)horizontal(el)
}
function attr(el,k,v) {
  if(k==='src' && el.localName==='img')v=host.sceneArt(v)||''
  if(k==='style') v=rpx(v)
  if(el.getAttribute(k)!==v)el.setAttribute(k,v)
}
function update(el,t,ctx) {
  if(t.text!=null) {
    const str=interpolate(t.text,ctx)
    if(el.data!==str)el.data=str
    return
  }
  for(let [key,raw] of Object.entries(t.a)){
    const val=interpolate(raw,ctx)
    if(key==='disabled' || key==='password'){
      const on=val!=="false" && val!=="0"
      if(key==='disabled')el.disabled=on
      else if(el.type!==(on?'password':'text'))el.type=on?'password':'text'
      continue
    }
    if(/^(wx:|bind|catch|hover-|placeholder-class|enhanced|show-scrollbar)/.test(key))continue
    if(key==='type' && t.a.password)continue
    if(key==='value'){
      const input=el._field||el
      if(input.value!==val)input.value=val
    } else if(key==='end' && el._field) {
      el._field.max=val
    } else if(key==='start' && el._field) {
      el._field.min=val
    } else if(key==='scroll-left'){
      if(el._scroll!==val) {
        el._scroll=val
        requestAnimationFrame(()=>{el.scrollLeft=Number(val)*innerWidth/750})
      }
    } else if(!(key==='maxlength' && val==='-1'))attr(el,key,val)
  }
  if(t.a.bindlongpress==='longStar')el.setAttribute('aria-label',ctx.item.day+'日，'+(ctx.item.hasRecord?'有记录，长按修改':'长按补录'))
  if(t.a.catchtap==='openDay')el.setAttribute('aria-label',ctx.item.dateKey+' 星语')
  if(t.children.length)patch(el,t.children,ctx)
  if(el._field && !el._field.parentNode)el.appendChild(el._field)
}
// Patch nodes in place so a setData call keeps live canvas contexts, IME, focus,
// long-press state, animations and scroll positions intact.
function patch(parent,items,scope) {
  const old = parent._children || new Map()
  const next = new Map()
  let cursor = parent.firstChild, passed=false
  for(const t of items) {
    const a = t.a||{}
    const list = a['wx:for'] ? expr(a['wx:for'],scope)||[] : [null]
    if('wx:else' in a && passed)continue
    passed=false
    list.forEach((obj,i)=>{
      const ctx=a['wx:for'] ? Object.assign(Object.create(scope),{[a['wx:for-item']||'item']:obj,index:i}) : scope
      if(a['wx:if'] && !expr(a['wx:if'],ctx))return
      passed=true
      const key=a['wx:key']
      const id=t.id+'_'+(!key || key==='index' ? i : key==='*this' ? obj : obj[key]??i)
      let el=old.get(id)
      if(!el){
        el=t.tag ? document.createElement(t.tag) : document.createTextNode('')
        if(t.tag)attach(el,t)
      }
      if(cursor!==el)parent.insertBefore(el,cursor)
      cursor=el.nextSibling
      update(el,t,ctx)
      next.set(id,el)
    })
  }
  for(const [id,el] of old)if(!next.has(id))el.remove()
  parent._children=next
}
let queued=false
function draw(){
  if(closed)return
  queued=false
  patch(root,tree,page.data)
  const d=page.data
  const overlay=d.pShow||d.dayShow||d.composeShow||d.allShow||d.lettersShow||d.letterShow||d.guideShow||
    d.panelOpen||d.v2Panel||d.universeShow||d.reasonShow||d.wakeAnomaly?.show||d.showSettings||d.edit?.show||d.galaxyShow
  document.body.classList.toggle('blocked',!!overlay)
  host.state(name,{isDay:d.isDay,weather:d.weather,overlay:!!overlay,insights:!!d.insightView})
}
function closeTop(){
  const d=page.data
  const check=[
    [d.panelOpen,'closePanel'],[d.v2Panel,'closeV2'],[d.universeShow,'closeUniverse'],
    [d.guideShow,'closeGuide'],[d.composeShow,'closeCompose'],[d.dayShow,'closeDay'],
    [d.letterShow,'closeLetter'],[d.lettersShow,'closeLetters'],[d.pShow,'closePortrait'],
    [d.allShow,'closeAll'],[d.galaxyShow,'closeGalaxy'],[d.edit?.show,'closeEdit'],
    [d.showSettings,'closeSettings'],[d.reasonShow,'closeReason'],[d.wakeAnomaly?.show,'closeAnomaly'],
    [d.bubble?.show,'closeBubble']
  ].find(([v])=>v)
  if(check)page[check[1]]?.()
  return !!check
}
load('app')
app.onLaunch()
if(host.demo() && !host.storage.get('dream_seeded')){
  const seed=load('dreams').demo(host.now())
  for(const k of ['dreams','future_letters'])host.storage.set(k,seed[k])
  host.storage.set('dream_seeded',true)
}
load(name)
page.setData = function(patch,done){
  if(closed)return
  Object.assign(page.data,patch)
  if(!queued){queued=true;queueMicrotask(draw)}
  if(done)queueMicrotask(()=>done.call(page))
}
window.addEventListener('scroll',()=>page.onPageScroll?.({scrollTop:scrollY}),{passive:true})
window.addEventListener('keydown',e=>{
  if(!e.defaultPrevented && e.key==='Escape' && !closeTop())host.escape()
})
window.leavePage=()=>{
  page.onHide?.()
  page.onUnload?.()
  closed=true
}
window.changeWeather=()=>page.toggleWeather?.()
window.backInPage=closeTop
window.clockChange=()=>{
  if(name==='index')page.refresh()
  if(name==='stats')page.build()
  if(name==='read'){page.loadTheme();page.refresh()}
}
page.onLoad?.({})
page.onShow?.()
if(name==='stats' && host.showDiscovery())page.selectView({currentTarget:{dataset:{key:'find'}}})
if(name==='stats' && host.demo() && !page.data.recordCount && new Clock().getDate()<=2)page.prevMonth()
draw()
page.onReady?.()
let resize
window.addEventListener('resize',()=>{
  clearTimeout(resize)
  resize=setTimeout(()=>{
    if(closed)return
    if(name==='index')page.initSky()
    page.resizeUniverse?.()
    page.resizeDream?.()
    if(page.data.galaxyShow){page.stopGalaxy();page.queryGalaxy(0)}
  },120)
})
