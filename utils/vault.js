// This module stores no password or derived key. Format MOON2.<salt || iv || ciphertext+tag>.
const noble = require('./noble.js')
const work = 600000
function encode(s) {
  if(typeof TextEncoder!=='undefined')return new TextEncoder().encode(s)
  const text=unescape(encodeURIComponent(s)), b=new Uint8Array(text.length)
  for(let i=0;i<b.length;i++)b[i]=text.charCodeAt(i)
  return b
}
function decode(bytes) {
  if(typeof TextDecoder!=='undefined')return new TextDecoder('utf-8',{fatal:true}).decode(bytes)
  let result=''
  for(let i=0;i<bytes.length;i+=4096)result+=String.fromCharCode.apply(null,bytes.subarray(i,i+4096))
  return decodeURIComponent(escape(result))
}
async function crypt(decrypt,payload,pass,prefix) {
  const salt=prefix.subarray(0,16),iv=prefix.subarray(16,28)
  const password=encode(pass)
  if(typeof crypto!=='undefined' && crypto.subtle){
    const base=await crypto.subtle.importKey('raw',password,'PBKDF2',false,['deriveKey'])
    const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:work,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
    return new Uint8Array(await crypto.subtle[decrypt?'decrypt':'encrypt']({name:'AES-GCM',iv},key,payload))
  }
  const key=await noble.pbkdf2Async(noble.sha256,password,salt,{c:work,dkLen:32})
  try{return noble.gcm(key,iv)[decrypt?'decrypt':'encrypt'](payload)}
  finally{key.fill(0)}
}
async function seal(text,pass){
  if(!pass || pass.trim().length<10)throw Error('请使用至少 10 个字符的独立备份密码')
  const prefix=await new Promise((resolve,reject)=>{
    if(!wx.getRandomValues)return reject(Error('当前环境不支持加密，请更新微信或浏览器'))
    wx.getRandomValues({length:28,success:r=>resolve(new Uint8Array(r.randomValues)),fail:()=>reject(Error('随机数不可用，已取消备份'))})
  })
  if(prefix.length!==28)throw Error('随机数不可用')
  const body=await crypt(false,encode(text),pass,prefix), out=new Uint8Array(body.length+28)
  out.set(prefix);out.set(body,28)
  return 'MOON2.'+wx.arrayBufferToBase64(out.buffer)
}
async function open(txt,pass){
  if(!pass)throw Error('请填写这份备份的解密密码')
  if(!/^MOON2\.[A-Za-z0-9+/]+={0,2}$/.test(txt))throw Error('不支持的备份文件')
  try{
    const buf=new Uint8Array(wx.base64ToArrayBuffer(txt.slice(6)))
    return decode(await crypt(true,buf.subarray(28),pass,buf.subarray(0,28)))
  }catch(e){throw Error('解密失败，请检查密码和文件完整性')}
}
module.exports={seal,open,encode}
