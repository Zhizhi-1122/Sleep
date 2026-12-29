const $=s=>document.querySelector(s), $$=s=>document.querySelectorAll(s)
const frame=$('#mini'), tabs=$('#tabs'), screenEl=$('#screen')
const modeSmall=matchMedia('(max-width:800px)')
const personalKey='moonrest.v2.personal'
const pad=n=>String(n).padStart(2,'0')
let personal={}, canSave=true
try {
  personal=JSON.parse(localStorage.getItem(personalKey)||'{}')
  if(!personal||typeof personal!=='object'||Array.isArray(personal))throw Error('Invalid browser data')
} catch {canSave=false}
let source='demo', scene='night', offset=0, data, tab='index', details={}
const now=()=>Date.now()+(source==='demo'?offset:0)
const active=()=>source==='demo'?data:personal
const openNight=()=>active().sleep_records?.find(v=>!v.wakeAt)
function reset(){
  player.stop()
  scene='night'
  const t=new Date()
  t.setHours(22,30,0,0)
  offset=t.getTime()-Date.now()
  data=makeDemo(t.getTime())
}
reset()
try{if(location.hash!=='#peer' && sessionStorage.getItem('moonrest.v2.source')==='own')source='own'}catch{}
function persist(){
  if(source==='own' && canSave){
    try{localStorage.setItem(personalKey,JSON.stringify(personal))}
    catch {canSave=false}
  }
  sync()
}
// A full restore commits through one localStorage write, including removal of the derived reports.
function replaceRecords(records){
  const next={...active(),...structuredClone(records)}
  delete next.reports
  if(source==='demo')data=next
  else {
    if(!canSave)throw Error('本机存储不可用，请先确认浏览器存储权限。')
    try{localStorage.setItem(personalKey,JSON.stringify(next))}
    catch{throw Error('本机空间不足，原记录未改动。')}
    personal=next
  }
  sync()
}
function readLegacy(){
  const src=localStorage.getItem('moonrest.preview.v1')
  if(!src)throw Error('此地址没有找到旧版记录。请使用原来的浏览器和访问地址。')
  return JSON.parse(src)
}
window.addEventListener('storage',ev=>{
  if(ev.key!==personalKey || !canSave)return
  try{personal=JSON.parse(ev.newValue||'{}')}catch{canSave=false}
  if(source==='own' && !details.overlay)openTab(tab,true)
})
const storage={
  replaceRecords,readLegacy,
  get:k=>structuredClone(active()[k]),
  set:(k,v)=>{active()[k]=structuredClone(v);persist()},
  remove:k=>{delete active()[k];persist()}
}
function clock(){
  const t=new Date(now())
  $('#time').textContent=pad(t.getHours())+':'+pad(t.getMinutes())
}
function sync(){
  clock()
  const opened=openNight(), sim=source==='demo', day=details.isDay
  for(const b of $$('[data-source],.advance,#reset'))b.disabled=!!details.overlay
  $('#sim').hidden=!sim
  $('#reset').hidden=!sim
  $('#privacy').hidden=sim
  $('#privacy').textContent=canSave?'使用本机时间。记录默认保存在浏览器，请定期导出备份。不会自动同步到微信。':'当前浏览器无法使用本地存储，关闭或刷新本页后，新增记录会丢失。'
  $('#dataBadge').textContent=sim?'示例':canSave?'本地':'临时'
  document.querySelectorAll('[data-source]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.source===source))
  document.querySelectorAll('[data-time]').forEach(b=>{
    b.setAttribute('aria-pressed',b.dataset.time===scene)
    b.disabled=!!opened || !!details.overlay
    b.title=opened?'完成本次睡眠后即可切换时间':''
  })
  const skip=sim && opened && now()-opened.sleepAt<(opened.kind==='nap'?1800000:28800000)
  for (const b of $$('.advance')){b.hidden=!skip;if(skip)b.lastChild.textContent=opened.kind==='nap'?'快进 30 分钟':'快进 8 小时'}
  let msg
  if(tab==='index') {
    if(opened)msg=skip?'快进模拟时钟，再点「我醒了」回顾这次记录。':'点「我醒了」结束这一觉。少于 20 分钟的记录不计入星图。'
    else msg=day?'轻点太阳换风景，长按切换晴雨。':'轻点月亮换风景，长按切换晴雨。'
  } else if(tab==='stats')msg=details.insights?'轻点「睡前习惯」下的条目，查看两组记录。':'轻点日期补录或修改。点「年度宇宙」回顾这一年，保存星图海报。'
  else if(tab==='dream')msg='点开梦瓶读梦。喜欢的梦，可以挂到岛上。'
  else if(tab==='me')msg='本地备份无需联网。主动连接后才能使用双人晚安、同步和可选的 AI 分析。'
  else msg='点星星读星语，长按文字可以修改。点信封拆开睡眠周报。'
  $('#tip').textContent=details.overlay?'请先结束当前操作，再切换预览或数据。':msg
  screenEl.classList.toggle('light',!!day)
  screenEl.classList.toggle('modal',!!details.overlay)
  tabs.inert=!!details.overlay
}
function openTab(id,force=false) {
  if(!bundle.pages[id] || (!force && id===tab))return
  frame.contentWindow?.leavePage?.()
  tab=id
  details={isDay:details.isDay}
  tabs.hidden=false
  for(const b of tabs.children) {
    const t=bundle.tabs.find(t=>t.id===b.dataset.tab)
    b.firstElementChild.src=id===t.id?t.active:t.icon
    if(id===t.id)b.setAttribute('aria-current','page')
    else b.removeAttribute('aria-current')
  }
  sync()
  frame.title='枕星月眠 · '+bundle.tabs.find(t=>t.id===tab).label
  frame.srcdoc='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><script>'+bundle.frameJS+'<\/script></body></html>'
}
window.preview={
  showDiscovery:()=>location.hash==='#insights',
  sceneArt:path=>bundle.art[path],player,download,importText,request:webRequest,serviceRoot:isServicePage?'':null,
  readSession(){try{return JSON.parse(sessionStorage.getItem('moonrest.v2.demo.links')||'{}')}catch{return {}}},
  writeSession(o){sessionStorage.setItem('moonrest.v2.demo.links',JSON.stringify(o))},
  openCompanion(){window.open(location.origin+'/#peer','_blank','noopener,noreferrer')},
  storage,now,demo:()=>source==='demo',tab:()=>tab,
  page:id=>({html:bundle.pages[id].html,css:bundle.appCss+'\n'+bundle.pages[id].css+'\n'+bundle.frameCss}),
  tabbar:{
    style(o){
      tabs.style.setProperty('--bar',o.backgroundColor)
      tabs.style.setProperty('--fg',o.color)
      tabs.style.setProperty('--selected',o.selectedColor)
    },
    show(){tabs.hidden=false}, hide(){tabs.hidden=true}
  },
  navigate:url=>openTab(url.split('/').pop()),
  state(id,obj){if(tab===id){details=obj;sync()}},
  escape:()=>{if(document.body.classList.contains('focused'))toggleFocus()}
}
for (const t of bundle.tabs) {
  const b=document.createElement('button')
  b.dataset.tab=t.id
  const img=new Image()
  img.alt=''
  b.append(img,document.createTextNode(t.label))
  b.onclick=()=>openTab(t.id)
  tabs.append(b)
}
function showDrawer(open){
  $('#shade').hidden=!open
  document.body.classList.toggle('drawer',open)
  $('#device').inert=open
  if(open)$('#done').focus()
}
const closeDrawer=()=>showDrawer(false)
function toggleFocus(){
  const flag=document.body.classList.toggle('focused')
  $('#focus use').setAttribute('href',flag?'#shrink':'#expand')
  const title=flag?'退出专注预览':'专注预览'
  $('#focus').title=title
  $('#focus').setAttribute('aria-label',title)
}
$('#focus').onclick=toggleFocus
$('#more').onclick=()=>{
  if(modeSmall.matches||document.body.classList.contains('focused'))showDrawer(true)
  else $('#help').showModal()
}
$('#mobileInfo').onclick=()=>showDrawer(true)
$('#done').onclick=$('#shade').onclick=closeDrawer
for(const b of $$('#help button'))b.onclick=()=>$('#help').close()
$('#reset').onclick=()=>$('#question').showModal()
$('#cancel').onclick=()=>$('#question').close()
$('#yes').onclick=()=>{
  $('#question').close()
  closeDrawer()
  reset()
  openTab('index',true)
}
for(const dlg of $$('dialog'))dlg.onclick=e=>{
  const r=dlg.getBoundingClientRect()
  if(e.target===dlg && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom))dlg.close()
}
for (const b of $$('[data-source]'))b.onclick=()=>{
  if(source===b.dataset.source){closeDrawer();return}
  player.stop()
  source=b.dataset.source
  try{sessionStorage.setItem('moonrest.v2.source',source)}catch{}
  closeDrawer()
  openTab(tab,true)
}
function simulateAt(at,label){
  offset=at-Date.now()
  scene=label
  closeDrawer()
  openTab(tab,true)
}
for (const b of $$('[data-time]'))b.onclick=()=>{
  const mode=b.dataset.time
  if(openNight())return
  const t=new Date(now())
  if(mode==='day')t.setHours(10,0,0,0)
  else if(mode==='night')t.setHours(22,30,0,0)
  simulateAt(mode==='live'?Date.now():t.getTime(),mode)
}
for(const b of $$('.advance'))b.onclick=()=>{
  const opened=openNight()
  if(!opened || source!=='demo')return
  const at=opened.sleepAt+(opened.kind==='nap'?1800000:28800000)
  const h=new Date(at).getHours()+new Date(at).getMinutes()/60
  tab='index'
  simulateAt(at,h>=5.5 && h<18?'day':'night')
}
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||$('dialog[open]'))return
  if(document.body.classList.contains('drawer'))closeDrawer()
  else if(!frame.contentWindow?.backInPage?.() && document.body.classList.contains('focused'))toggleFocus()
})
modeSmall.addEventListener('change',()=>{
  if(document.body.classList.contains('focused'))toggleFocus()
  closeDrawer()
})
let lastMinute=Math.floor(now()/60000)
setInterval(()=>{
  clock()
  const minute=Math.floor(now()/60000)
  if(lastMinute!==minute && !details.overlay){
    lastMinute=minute
    if(tab==='index')frame.contentWindow?.clockChange?.()
    sync()
  }
},1000)
function openLink(){
  if(details.overlay)return
  const link=location.hash
  openTab(link==='#peer'?'me':link==='#dream'?'dream':link==='#insights'?'stats':'index',true)
}
window.addEventListener('hashchange',openLink)
openLink()
paintLandscape($('#lake'))
