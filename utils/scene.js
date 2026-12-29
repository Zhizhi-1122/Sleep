// Layers in logical canvas coordinates. Deterministic scenery leaves room for the quote.
const scenes=[
 {key:'aurora',title:'极光',icon:'〽'},{key:'sea',title:'海面',icon:'≈'},
 {key:'forest',title:'林间',icon:'♧'},{key:'snow',title:'初雪',icon:'❄'},
 {key:'city',title:'灯火',icon:'▥'},{key:'sky',title:'晴空',icon:'✧'}
]
const sounds=[{key:'rain',title:'细雨'},{key:'surf',title:'海浪'},{key:'fire',title:'炉火'},{key:'wind',title:'风声'}]
function draw(c,s,t,day,scene,rain){
 if(scene==='sky')return
 const w=s.W,h=s.H,pi=Math.PI,light=day>.5
 let seed=44
 const r=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const base=light?'#5c83a3':'#060f22'
 c.save()
 c.globalAlpha=1-.65*rain
 function tint(stops,y0,y1){const g=c.createLinearGradient(0,y0,0,y1);stops.forEach((x,i)=>g.addColorStop(i/(stops.length-1),x));return g}
 function halo(x,y,a,rgb){let g=c.createRadialGradient(x,y,0,x,y,a);g.addColorStop(0,'rgba('+rgb+',.6)');g.addColorStop(1,'rgba('+rgb+',0)');c.fillStyle=g;c.fillRect(x-a,y-a,a*2,a*2)}
 if(scene==='aurora'){
   c.save();c.globalCompositeOperation=light?'source-over':'screen'
   for(let layer=0;layer<3;layer++){
     const colors=light?['89,170,207','255,178,154','144,135,221']:['57,218,182','132,111,225','90,182,220']
     const color=colors[layer],phase=t*.22+layer*1.8
     let top=(.21+.045*layer)*h
     for(let i=0;i<w;i+=3){
       const k=i/w,edge=top+.065*h*Math.sin(k*5+phase)+26*Math.cos(8*k+t*.23)
       const amp=(.12+.23*k)*(.75+.25*Math.sin(7*k+phase))*(1-r()*.24)
       const g=c.createLinearGradient(i,edge-h*.25,i,edge+18)
       g.addColorStop(0,'rgba('+color+',0)');g.addColorStop(.78,'rgba('+color+','+amp*.35+')')
       g.addColorStop(.94,'rgba('+color+','+amp*.78+')');g.addColorStop(1,'rgba('+color+',0)')
       c.fillStyle=g;c.fillRect(i,edge-h*.25,3,h*.25+20)
     }
   }
   c.restore()
 }
 const sea=scene==='sea'||scene==='aurora'
 const shore=sea ? .906 : .974
 for(let l=0;l<3;l++){
   c.beginPath();c.moveTo(0,h)
   for(let x=0;x<w+2;x+=2){
     const u=x/w
     const y=h*(shore-(.14-.044*l)*(Math.pow(Math.abs(u-.52)*2,.9)+.09*Math.sin(14*u+2*l)+.06*Math.sin(25*u+1.8*l)))+r()*1.3
     c.lineTo(x,y)
   }
   c.lineTo(w+1,h);c.closePath()
   c.fillStyle=light?['#99b4ce50','#7196b661','#4867838a'][l]:['#384e6a99','#1d3356dd','#0a1732'][l]
   c.fill()
 }
 if(sea){
   const top=h*shore
   c.fillStyle=tint(light?['#aac8d9','#608ca4']:['#223954','#0a1630'],top,h);c.fillRect(0,top,w,h-top)
   for(let i=0;i<170;i++){
     const u=r(),x=(r()-.5)*w+w*.64+Math.sin(t*.5+u*12)*4
     const alpha=(.07+.4*Math.exp(-Math.pow((x-.8*w)/38,2)))*(.6+.4*Math.cos(t*1.15+i))
     c.fillStyle='rgba(255,224,153,'+alpha+')';c.fillRect(x,top+u*(h-top),r()*11+.4,.6+r())
   }
 }
 if(scene==='forest'||scene==='snow'){
   for(let i=0;i<74;i++){
     const x=r()*w,a=h*(.035+.15*r()*Math.abs(x/w-.5)*2)
     c.fillStyle=base;c.fillRect(x,h-a*.6,1,a*.6)
     for(let k=0;k<5;k++){const y=h-a+a*.143*k,ww=(.06+k*.032)*a;c.beginPath();c.moveTo(x,y);c.lineTo(x-ww,y+a*.34);c.lineTo(x+ww,y+a*.34);c.fill()}
   }
   if(scene==='forest')for(let i=0;i<16;i++){
     const x=r()*w+Math.sin(t*.55+i)*13,y=h*(.75+r()*.22)+Math.cos(t*.67+i)*15
     halo(x,y,2+5*(1+Math.sin(t+i))*.5,'251,223,133')
   }
   if(scene==='snow')for(let i=0;i<72;i++){
     const x=r()*w+Math.sin(t*.52+i)*9,y=(r()*h+t*(11+r()*22))%h
     c.beginPath();c.fillStyle='rgba(255,255,255,'+(.25+r()*.6)+')';c.arc(x,y,.55+r()*1.8,0,2*pi);c.fill()
   }
 }
 if(scene==='city'){
   for(let i=0;i<w;){
     const b=10+r()*19,a=h*(.045+.12*r())
     c.fillStyle=base;c.fillRect(i,h-a,b,a)
     for(let x=i+3;x<i+b-3;x+=5)for(let y=h-a+5;y<h;y+=7){
       c.fillStyle=r()>.74?'rgba(255,211,124,'+(.5+.35*Math.sin(.22*t+x+y))+')':'#bdceff18';c.fillRect(x,y,2.3,3)
     }
     i+=b+1.5
   }
 }
 c.restore()
}
let audio=null, timer=null, active='',until=0
function stop(){
 clearTimeout(timer)
 if(audio){audio.stop();audio.destroy();audio=null}
 active='';until=0
}
function info(){return wx.player?wx.player.info():{id:active,end:until}}
async function play(id,min){
 if(wx.player)return wx.player.play(id,min)
 stop()
 if(!id)return info()
 const a=wx.createInnerAudioContext()
 audio=a;active=id;until=Date.now()+min*60000
 a.loop=true;a.volume=.42;a.src='/audio/'+id+'.mp3'
 a.onError(()=>{if(a===audio){stop();wx.showToast({title:'此设备暂时无法播放',icon:'none'})}})
 a.play();timer=setTimeout(stop,min*60000)
 return info()
}
module.exports={scenes,sounds,draw,info,play}
