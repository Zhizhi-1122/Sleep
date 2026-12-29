// Hand-drawn glass miniatures. The same transparent layers are used in the app and in HTML.
import {createCanvas,Path2D} from '@napi-rs/canvas'
import {mkdirSync,writeFileSync} from 'node:fs'
const dir='images/bottles/'
mkdirSync(dir,{recursive:true})
const W=120,H=144,scale=2
let c,cv,seed=2074
const start=()=>{cv=createCanvas(W*scale,H*scale);c=cv.getContext('2d');c.scale(scale,scale);c.lineJoin=c.lineCap='round'}
const done=id=>writeFileSync(dir+id+'.png',cv.toBuffer('image/png'))
const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
function gradient(x,y,u,v,...colors){
 const g=c.createLinearGradient(x,y,u,v)
 colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s))
 return g
}
function path(s,fill,stroke,width=1){
 const p=typeof s==='string'?new Path2D(s):s
 if(fill){c.fillStyle=fill;c.fill(p)}
 if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke(p)}
}
function oval(x,y,a,b,color,border,lw=1,angle=0){
 const p=new Path2D()
 p.ellipse(x,y,a,b,angle,0,2*Math.PI)
 path(p,color,border,lw)
}
function glow(x,y,r,col,alpha=1){
 const g=c.createRadialGradient(x,y,.1,x,y,r)
 g.addColorStop(0,col+'ed');g.addColorStop(.35,col+'70');g.addColorStop(1,col+'00')
 c.save();c.globalAlpha=alpha;c.fillStyle=g;c.fillRect(x-r,y-r,r*2,r*2);c.restore()
}
function star(x,y,r,col='#ffffef',tilt=0){
 c.save();c.translate(x,y);c.scale(.8*r,r);c.rotate(tilt)
 path('M0 -1 Q.07 -.1 .89 0 Q.07 .1 0 1 Q-.07 .1 -.89 0 Q-.07 -.1 0 -1Z',col)
 c.restore()
}
const tones={
 sweet: {color:'#ffb95c',shine:'#ffefa8',ink:'#5e2d53',shade:'#ae5540',rim:'#ffc268',edge:'#fff5cb',
  shape:'M48 30 L48 40 Q48 44 38 49 C-2 72 13 131 49 132 Q60 134 71 132 C107 131 122 72 82 49 Q72 44 72 40 L72 30Z',
  arc:'M39 55 Q20 65 21 88', reflection:'M94 72 Q106 96 84 116'},
 strange:{color:'#5cfadc',shine:'#bafff4',ink:'#073b58',shade:'#006683',rim:'#49ded5',edge:'#d4fff6',
  shape:'M48 30 L48 42 C48 53 28 58 23 70 C9 103 25 127 46 131 Q60 134 74 131 C95 127 111 103 97 70 C92 58 72 53 72 42 L72 30Z',
  arc:'M39 60 Q23 71 24 89', reflection:'M94 80 Q102 108 79 121'},
 hazy:{color:'#8fbaff',shine:'#e0eeff',ink:'#203463',shade:'#5254a8',rim:'#96bbff',edge:'#eef7ff',
  shape:'M48 30 L48 41 C48 51 25 47 25 67 L25 111 Q25 132 45 132 L75 132 Q95 132 95 111 L95 67 C95 47 72 51 72 41 L72 30Z',
  arc:'M46 52 C34 57 31 58 31 77', reflection:'M89 69 L89 111 Q89 119 80 123'},
 nightmare:{color:'#e88dff',shine:'#ffcbf3',ink:'#332350',shade:'#974789',rim:'#f5a8da',edge:'#fff0fc',
  shape:'M48 30 L48 42 Q48 45 42 49 L21 69 Q16 74 18 82 L24 107 Q25 112 32 117 L49 129 Q60 136 71 129 L88 117 Q95 112 96 107 L102 82 Q104 74 99 69 L78 49 Q72 45 72 42 L72 30Z',
  arc:'M42 57 L25 74 Q23 78 26 87', reflection:'M96 83 L90 106 L72 121'}
}
start()
const gold=gradient(45,1,75,2,'#c1773f','#ffdfa0','#e4ab5b','#9c4a1f')
oval(60,10,6,7,null,'#643b29',3.6)
oval(60,10,6,7,null,'#ffdf91',2.1)
path('M45 16 Q60 11 75 16 L72 27 Q60 31 48 27Z',gold,'#643023',1.3)
for(let i=0;i<30;i++)oval(47+rng()*24,17+rng()*8,.65,.55,'#8d4c26a9')
oval(60,16,14.5,3.2,'#e6a864','#ffe4a3')
oval(60,15.6,10,1.3,'#ffdca2')
done('cork')
for(const [key,p] of Object.entries(tones)){
 start()
 const {color,shine,ink,shade,rim,edge,shape}=p
 const glass=new Path2D(shape)
 glow(60,86,62,color,.27)
 path(glass,gradient(0,34,0,139,'#233759',ink,shade,rim),'#07153584',4)
 c.save();c.clip(glass)
 glow(65,95,47,color,.7)
 for(let i=0;i<3;i++){
   const y=88+i*11
   const wave='M0 '+y+' C43 '+(y+32)+' 68 '+(y-27)+' 121 '+(y+4)+' L121 150 H0Z'
   path(wave,gradient(0,y-6,0,y+38,shine+'59',color+'98',ink+'a6'),edge+'5e',1)
 }
 glow(54,116,29,shine,.8)
 for(let i=0;i<64;i++){
   const x=15+90*rng(),y=43+84*rng(),r=rng()*1.1+.3
   oval(x,y,r,r,i%3?edge+'b9':'#fffef4')
 }
 glow(57,80,27,color,.83)
 if(key==='sweet'){
   path('M60 61 C36 73 53 100 75 88 C64 107 36 94 40 76 Q44 60 60 61Z',
     gradient(41,65,71,94,'#ffef93','#fffde3','#ffcb6b'),'#fffdd7',1.4)
   star(70,70,9);star(80,83,4)
 }
 if(key==='strange'){
   c.save();c.translate(60,84);c.rotate(-.48)
   oval(0,0,29,7,null,'#fff6b5',1.65)
   oval(0,0,15,15,gradient(-7,-17,8,14,'#fff8c7','#94ffde','#1b799a'),'#eafffa',1.3)
   path('M-28 1 C-25 10 26 10 28 1',null,'#fff7c9',2.6)
   oval(-4,-8,6,1.65,'#fffce4ca')
   c.restore();star(47,64,5.5)
 }
 if(key==='hazy'){
   path('M36 97 Q34 87 45 87 C44 77 53 72 62 80 C71 75 79 81 78 88 Q90 88 84 97Z',
     gradient(55,76,55,98,'#fff8dd','#c0ddff','#9aaef2'),'#eef6ff',1.4)
   star(69,66,8);star(47,70,4)
 }
 if(key==='nightmare'){
   path('M60 60 L78 82 L60 106 L42 82Z','#652b6c9a','#ffe9ef',1.55)
   star(60,82,21,'#fff1ce');star(81,68,4.8);star(39,92,5)
 }
 // The edge reflection follows the shape of each vial.
 path(glass,gradient(16,0,105,0,edge+'90',edge+'14','#ffffff00',edge+'23','#ffffff00',edge+'89'),null)
 path(glass,null,rim+'6b',9)
 path(glass,null,edge,2.1)
 path(p.arc,null,'#ffffff8c',5.5);path(p.arc,null,'#ffffffdf',1.45)
 path(p.reflection,null,edge+'b8',2.4)
 path('M38 117 C50 126 69 127 80 120',null,'#fff9d670',1.65)
 c.restore()
 path(glass,null,edge+'eb',1.65)
 // Glass rim and gold thread around the neck.
 const metal=gradient(40,26,80,28,'#916336','#ffe8ac','#c79653','#ffde8e','#86502a')
 path('M42 27 C42 22 78 22 78 27 L78 32 Q60 38 42 32Z',
   gradient(41,28,79,28,edge,shade,ink,edge),edge,1.45)
 oval(60,26.8,17.5,3.4,ink,edge,1.6)
 oval(54,28,8,1,'#fff8ce8c')
 path('M45 35 Q59 39 75 36 L75 40 Q58 43 45 39Z',metal,'#80512c',.85)
 path('M46 42 Q60 38 76 35',null,'#ffe19a',1.85)
 path('M72 38 Q75 48 83 53',null,'#f6c173',1.6)
 glow(83,54,9,'#ffca65',.6);star(83,54,7,'#ffdf8e')
 star(23,64,6);glow(24,65,9,shine,.33);star(88,111,6.3)
 done(key)
}
