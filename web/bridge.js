// Keep one sound player outside the tab frame. No network audio or autoplay.
function makePlayer(){
 let id='', end=0, timer=null,revision=0
 const audio=new Audio()
 audio.loop=true;audio.volume=.42
 function stop(){revision++;audio.pause();id='';end=0;clearTimeout(timer)}
 function info(){return {id,end}}
 async function play(key,min){
   if(!bundle.audio[key]){stop();return info()}
   const ticket=++revision
   if(id!==key){audio.src=bundle.audio[key];id='';end=0}
   clearTimeout(timer)
   try{await audio.play()}catch{
     if(ticket!==revision)return info()
     stop();throw Error('请轻点声景重新播放')
   }
   if(ticket!==revision)return info()
   id=key
   end=Date.now()+60000*min
   timer=setTimeout(stop,60000*min)
   return info()
 }
 return {stop,info,play}
}
const player=makePlayer()
function download(name,href){
 const a=document.createElement('a')
 a.href=href;a.download=name
 document.body.appendChild(a);a.click();a.remove()
 if(href.startsWith('blob:'))setTimeout(()=>URL.revokeObjectURL(href),15000)
}
function importText(){
 return new Promise((resolve,reject)=>{
   const f=document.createElement('input')
   f.type='file';f.accept='.json,.moon,.txt,application/json'
   f.oncancel=()=>reject(Error('已取消选择'))
   f.onchange=()=>{
     const file=f.files[0]
     if(!file || file.size>8000000)return reject(Error('请选择 8 MB 以内的备份'))
     file.text().then(resolve,reject)
   }
   f.click()
 })
}
const isServicePage=location.protocol==='https:' || (location.protocol==='http:'&&['localhost','127.0.0.1'].includes(location.hostname))
async function webRequest(o){
 if(!isServicePage || !/^\/api\/[a-z/]+$/.test(o.url))return o.fail?.({errMsg:'请先打开本机服务版'})
 const timer=new AbortController()
 const limit=setTimeout(()=>timer.abort(),o.timeout||16000)
 try{
   const get=o.method==='GET'
   const r=await fetch(o.url,{method:o.method,headers:o.header,credentials:'omit',redirect:'error',signal:timer.signal,body:get?undefined:JSON.stringify(o.data)})
   o.success({statusCode:r.status,data:await r.json()})
 }catch(e){o.fail?.({errMsg:'连接未完成，请确认服务是否已启动'})}
 finally{clearTimeout(limit)}
}
