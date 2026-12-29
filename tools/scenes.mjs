// Original miniatures for the six landscape choices. Run from the project root.
import {createCanvas} from '@napi-rs/canvas'
import {mkdirSync,writeFileSync} from 'node:fs'
mkdirSync('images/scenes',{recursive:true})
const W=288,H=194
let seed=99412
const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
const colors={aurora:['#0b1f44','#268483'],sea:['#101c4a','#ee9a85'],forest:['#192c4d','#58a594'],snow:['#395e93','#c6d6ee'],city:['#2c2758','#d77b72'],sky:['#19326c','#8db2d2']}
for(const [id,[c1,c2]] of Object.entries(colors)){
 const cv=createCanvas(W,H),c=cv.getContext('2d')
 const grad=(a,b,y=0,yy=H)=>{const g=c.createLinearGradient(0,y,0,yy);g.addColorStop(0,a);g.addColorStop(1,b);return g}
 function rect(x,y,w,h,col){c.fillStyle=col;c.fillRect(x,y,w,h)}
 function dot(x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill()}
 function bloom(x,y,r,col){const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,col);g.addColorStop(1,col.slice(0,7)+'00');dot(x,y,r,g)}
 function ridge(y,h,col,n){
   c.beginPath();c.moveTo(-1,H)
   for(let x=0;x<=W;x+=2)c.lineTo(x,y+h*(.8*Math.cos(.028*x+n)+.45*Math.sin(.07*x-n))-.3*Math.abs(150-x)+rnd()*2)
   c.lineTo(W,H);c.closePath();c.fillStyle=col;c.fill()
 }
 rect(0,0,W,H,grad(c1,c2,0,157))
 for(let i=0;i<80;i++)dot(rnd()*W,rnd()*129,rnd()+.25,'#fffbe6a8')
 if(id==='aurora')for(let z=0;z<2;z++)for(let x=0;x<W;x+=2){
   const y=81+31*z+25*Math.sin(x*.02+z)+9*Math.sin(x*.05)
   const g=grad('#99ffee00',z===0?'#66ffceaa':'#bd9ef299',y-82,y)
   rect(x,y-82,2,82,g);rect(x,y,2,12,grad(z===0?'#66ffceaa':'#bd9ef299','#aaeee800',y,y+12))
 }
 const x=id==='sea'?135:id==='sky'?173:193,y=id==='sea'?89:54
 bloom(x,y,63,'#ffe9a788');dot(x,y,id==='sea'?25:17,'#fff1c9')
 if(id==='sky'){
  dot(x+7,y-6,16,'#384e7e')
  for(let i=0;i<8;i++){const a=rnd()*W,b=rnd()*112;c.strokeStyle='#fffce57a';c.lineWidth=.8;c.beginPath();c.moveTo(a,b);c.lineTo(a+40,b-18);c.stroke();dot(a,b,1.7,'#fffadc')}
 }
 if(!['city','sky'].includes(id)){
  ridge(138,16,id==='snow'?'#cadfee':'#2d4b6a',2);ridge(159,22,id==='snow'?'#7498b9':'#16274b',4)
 }
 if(id==='sea'||id==='aurora'){
  const y0=id==='sea'?111:146;rect(0,y0,W,H-y0,grad(id==='sea'?'#9b7383':'#46708d','#102243',y0,H))
  for(let i=0;i<132;i++){const a=rnd()*W;rect(a,y0+rnd()*78,rnd()*24,1.45,Math.abs(x-a)<33?'#ffd596ac':'#d3d7ea57')}
 }
 if(id==='forest'||id==='snow'){
  for(let j=0;j<3;j++)for(let i=0;i<29;i++){
   const x=rnd()*W,y=167+13*j,h=45+rnd()*45+Math.abs(140-x)*.64
   for(let n=0;n<5;n++){
    const y1=y-h+n*h*.16,w=h*(.055+n*.019)
    c.fillStyle=['#25536ab0','#123650','#091d31'][j]
    c.beginPath();c.moveTo(x,y1);c.lineTo(x-w,y1+h*.36);c.lineTo(x+w,y1+h*.36);c.fill()
   }
  }
  for(let i=0;i<56;i++){const a=rnd()*W,b=rnd()*H;if(id==='snow')dot(a,b,rnd()*2+.65,'#f6ffffdf');else if(i%3===0){bloom(a,b,15,'#ffdf7388');dot(a,b,2,'#fffdb2')}}
 }
 if(id==='city')for(let j=0;j<3;j++)for(let x=0;x<W;){
  const w=12+rnd()*28,y=H-54-rnd()*88+j*23;rect(x,y,w,H-y,['#393253','#202542','#111832'][j])
  for(let a=x+4;a<x+w-3;a+=7)for(let b=y+6;b<H;b+=8)if(rnd()<.4)rect(a,b,3,4,'#ffdb98')
  x+=w+1
 }
 writeFileSync('images/scenes/'+id+'.png',cv.toBuffer('image/png'))
}
