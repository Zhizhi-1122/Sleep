// Reproduce the offline preview with Node.js (no package installation).
import {readFileSync, writeFileSync,readdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname, resolve} from 'node:path'
const base = dirname(fileURLToPath(import.meta.url))
const read = path => readFileSync(resolve(base,path),'utf8').replace(/\r\n/g,'\n')
const source = path => read('../'+path)
const icon = path => 'data:image/png;base64,' + readFileSync(resolve(base,'..',path)).toString('base64')
const tabs = JSON.parse(source('app.json')).tabBar.list.map(t=>({
  id:t.pagePath.split('/')[1], path:t.pagePath, label:t.text, icon:icon(t.iconPath), active:icon(t.selectedIconPath)
}))
const pages = {}, expressions = new Set()
const modules = ['app',...readdirSync(resolve(base,'../utils')).filter(f=>f.endsWith('.js')&&!['persona.js','util.js'].includes(f)).map(f=>'utils/'+f.slice(0,-3))]
for (const {id,path} of tabs) {
  const html = source(path+'.wxml').replace(/<!--[\s\S]*?-->/g,'')
  for (const m of html.matchAll(/\{\{([^}]+)\}\}/g)) expressions.add(m[1].trim())
  pages[id] = {html, css:source(path+'.wxss')}
  const dir=path.slice(0,path.lastIndexOf('/'))
  for(const f of readdirSync(resolve(base,'..',dir)))if(f.endsWith('.js'))modules.push(dir+'/'+f.slice(0,-3))
}
// Only trusted expressions present in the checked-out template are compiled.
// User input always remains plain text, never part of an expression or markup.
const compile = s => s.replace(/'[^']*'|\.[a-zA-Z_]\w*|[a-zA-Z_]\w*/g,
  t=>/^['.]|^(true|false|null)$/.test(t) ? t : 's.'+t)
const bindings = Array.from(expressions,e=>JSON.stringify(e)+':s=>('+compile(e)+')').join(',\n')
const factories = modules.map(name=>JSON.stringify(name.split('/').pop())+
  ': function(module,require,wx,App,getApp,Page,Date) {\n'+source(name+'.js')+'\n}').join(',\n')
const frameJS = [
  'const expressions={'+bindings+'};\nconst factories={'+factories+'};',
  read('wx.js'),read('frame.js')
].join('\n;\n')
// Validate the generated binding functions before overwriting a working offline file.
new Function(frameJS)
const audio=Object.fromEntries(['rain','surf','wind','fire'].map(id=>[id,'data:audio/mpeg;base64,'+readFileSync(resolve(base,'../audio/'+id+'.mp3')).toString('base64')]))
const art=Object.fromEntries(['scenes','bottles'].flatMap(dir=>readdirSync(resolve(base,'../images/'+dir))
  .filter(f=>f.endsWith('.png')).map(f=>['/images/'+dir+'/'+f,icon('images/'+dir+'/'+f)])))
const data = JSON.stringify({audio,art,tabs,pages,appCss:source('app.wxss'),frameCss:read('frame.css'),frameJS})
const script = ['const bundle='+data,read('demo.js'),read('bridge.js'),read('landscape.js'),read('shell.js')].join('\n;\n')
const html = read('shell.template').replace('/* STYLES */',()=>read('shell.css'))
  .replace('/* SCRIPTS */',()=>script.replace(/<\/script/gi,'<\\/script'))
if(!html.includes('function makeDemo(') || !html.includes('function createWX(') ||
    !html.includes('window.preview=') || /PAGE_TEMPLATES|NATIVE_MODULES|PAGE_ADAPTER/.test(html)) {
  throw Error('预览缺少运行代码，已停止生成。')
}
// Both public entry points must work when opened as individual local files.
for (const target of ['../枕星月眠 V2.html','inline.html']) writeFileSync(resolve(base,target),html)
console.log('Built 枕星月眠 V2.html · '+Buffer.byteLength(html)+' bytes')
