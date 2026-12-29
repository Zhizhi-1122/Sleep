// Regenerate original icon art and non-musical ambient noise. Run in this folder's parent.
import { createCanvas } from '@napi-rs/canvas'
import { Mp3Encoder } from '@breezystack/lamejs'
import { mkdirSync,writeFileSync } from 'node:fs'
const shapes={
 moon:p=>{p.moveTo(41,8);p.bezierCurveTo(5,20,16,60,55,49);p.bezierCurveTo(20,92,-20,21,41,8);p.moveTo(52,9);p.lineTo(52,27);p.moveTo(43,18);p.lineTo(61,18)},
 chart:p=>{for(const [x,y] of [[11,17],[33,27],[55,11],[42,53],[22,44]]){p.moveTo(x+3,y);p.arc(x,y,3,0,Math.PI*2)}p.moveTo(14,18);p.lineTo(30,26);p.moveTo(36,25);p.lineTo(52,13);p.moveTo(54,15);p.lineTo(43,49);p.moveTo(39,51);p.lineTo(25,46)},
 dream:p=>{p.moveTo(4,42);p.quadraticCurveTo(13,29,20,37);p.quadraticCurveTo(36,10,47,35);p.quadraticCurveTo(56,32,60,42);p.closePath();p.moveTo(14,51);p.lineTo(49,51);p.moveTo(24,58);p.lineTo(38,58);p.moveTo(17,7);p.lineTo(17,23);p.moveTo(9,15);p.lineTo(25,15)},
 bed:p=>{p.roundRect(5,13,54,39,6);p.moveTo(7,17);p.lineTo(32,36);p.lineTo(57,17)},
 me:p=>{p.moveTo(45,19);p.arc(32,19,12,0,Math.PI*2);p.moveTo(8,55);p.bezierCurveTo(9,30,55,30,56,55);p.closePath()}
}
for (const [id,draw] of Object.entries(shapes))for(const on of [true,false]){
 const cv=createCanvas(81,81),p=cv.getContext('2d')
 p.scale(81/64,81/64);p.strokeStyle=on?'#e5b869':'#869ab8';p.lineWidth=on?4:3.5;p.lineCap='round';p.lineJoin='round'
 p.beginPath();draw(p);p.stroke()
 writeFileSync('images/tab/'+id+(on?'-on':'')+'.png',cv.toBuffer('image/png'))
}
mkdirSync('audio',{recursive:true})
let k=372141
function random(){ k=(Math.imul(1664525,k)+1013904223)>>>0;return k/4294967296 }
for(const track of ['rain','surf','fire','wind']){
 const sr=24000,n=sr*16,pcm=new Int16Array(n)
 let red=0,mid=0,sl=0,click=0,air=0
 for(let i=0;i<n;i++){
   const t=i/sr,v=random()*2-1
   red=.99*red+.1*v;mid=.83*mid+.35*v;sl=.997*sl+.05*v
   const nw=v-mid
   if(track==='rain'){
     click=click*.983+(random()<.0012?random()*1.3:0)
     air=(mid*.37+nw*.21+red*.1+click*nw)*(.78+.08*Math.cos(t*.78))
   }
   if(track==='surf'){
     const swell=(1+Math.cos(2*Math.PI*t/8+Math.sin(2*Math.PI*t/16)))/2
     air=red*(.09+swell*.35)+nw*swell*swell*.21+mid*(.05+swell*.27)
   }
   if(track==='fire'){
     click=click*.992+(random()<.0008?random()*1.9:0)
     air=(red*.19+mid*.09)+click*(v*.69+mid*.68)
   }
   if(track==='wind')air=(sl*.42+red*.25+mid*.07)*(.72+.17*Math.sin(t*.785)+.07*Math.sin(t*2.36))
   pcm[i]=Math.tanh(air*.79)*24000*Math.min(1,i/960,(n-1-i)/960)
 }
 const enc=new Mp3Encoder(1,sr,40),buf=[]
 for(let i=0;i<n;i+=1152)buf.push(Buffer.from(enc.encodeBuffer(pcm.subarray(i,i+1152))))
 buf.push(Buffer.from(enc.flush()))
 writeFileSync('audio/'+track+'.mp3',Buffer.concat(buf))
}
