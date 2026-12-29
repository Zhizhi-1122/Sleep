// 360 × 504 逻辑画布，保存时 3 倍绘制。每个节点代表一个月，星芒一颗对应一个有效夜晚。
// 坐标只依赖年月日。切换年份、重放、保存时，星座形状保持一致。
const store = require('../../utils/store.js')
const settings = require('../../utils/settings.js')
const insights = require('../../utils/insights.js')
const TAU = Math.PI*2
const W=360,H=504,CX=180,CY=225,ORBIT=107
const names=['一月','二月','三月','四月','五月','六月','七月','八月','九月','十月','十一月','十二月']

function generator(seed){
  let n=seed>>>0
  return function(){n=(Math.imul(1664525,n)+1013904223)>>>0;return n/4294967296}
}
function polar(x,y,r,a){return {x:x+Math.cos(a)*r,y:y+Math.sin(a)*r}}
function build(records,year){
  const nights=store.nights(records).filter(n=>Number(n.nightKey.slice(0,4))===year)
  const roll=generator(year)
  const months=[]
  const threshold=settings.standardOffset()
  for(let i=0;i<12;i++){
    const angle=i*TAU/12-Math.PI/2
    const center=polar(CX,CY,ORBIT,angle)
    const label=polar(CX,CY,151,angle)
    const group=nights.filter(n=>Number(n.nightKey.slice(5,7))===i+1)
    const stats=insights.metrics(group)
    const points=group.map(n=>{
      const day=Number(n.nightKey.slice(-2))
      const a=(day*2.399963+angle)
      const pos=polar(center.x,center.y,4+Math.sqrt(day/31)*19,a)
      const delta=store.bedOffset(n.sleepAt)-threshold
      const rgb=delta<=0 ? '253,209,136' : delta<=60 ? '214,218,255' : '131,181,255'
      const size=Math.max(1.5,Math.min(4.9,1.8+(n.durationMin-220)/128))
      return {x:pos.x,y:pos.y,size,rgb,phase:roll()*TAU}
    })
    // 每颗星只和最近的已有星星相连，减少整月连线的交叉。
    const links=[]
    for(let j=1;j<points.length;j++){
      const a=points[j]
      let closest=points[0],min=Infinity
      for(let k=0;k<j;k++){
        const b=points[k],d=(a.x-b.x)*(a.x-b.x)+(a.y-b.y)*(a.y-b.y)
        if(d<min){min=d;closest=b}
      }
      links.push({a,b:closest})
    }
    months.push({i,name:names[i],angle,center,label,stats,points,links})
  }
  const dust=Array.from({length:375},()=>({
    x:roll()*W,y:roll()*H,size:.18+roll()*.57,a:.08+roll()*.43
  }))
  const stream=Array.from({length:425},()=>{
    const a=roll()*TAU
    const p=polar(CX,CY,105+28*(roll()+roll()+roll()-1.5),a)
    return {x:p.x,y:p.y,size:.23+roll()*.52,a:.12+roll()*.38}
  })
  return {year,months,dust:dust.concat(stream),stats:insights.metrics(nights),
    total:nights.reduce((sum,n)=>sum+n.durationMin,0),
    active:months.filter(m=>m.points.length>0).length,
    estimated:nights.filter(r=>r.estimated).length}
}

function circle(c,x,y,r){
  c.beginPath()
  c.arc(x,y,r,0,TAU)
}
function glow(c,x,y,r,rgb,alpha){
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,'rgba('+rgb+','+alpha+')')
  g.addColorStop(.38,'rgba('+rgb+','+alpha*.4+')')
  g.addColorStop(1,'rgba('+rgb+',0)')
  c.fillStyle=g
  c.fillRect(x-r,y-r,r*2,r*2)
}
function label(c,text,x,y,font,color) {
  c.font=font
  c.textAlign='center'
  c.textBaseline='middle'
  c.fillStyle=color
  c.fillText(String(text),x,y)
}
function star(c,x,y,s,rgb,alpha){
  c.save()
  c.globalAlpha*=alpha
  c.fillStyle='rgb('+rgb+')'
  c.beginPath();c.moveTo(x,y-s)
  c.quadraticCurveTo(x+.18*s,y-.15*s,x+.82*s,y)
  c.quadraticCurveTo(x+.13*s,y+.1*s,x,y+s)
  c.quadraticCurveTo(x-.13*s,y+.1*s,x-.82*s,y)
  c.quadraticCurveTo(x-.18*s,y-.15*s,x,y-s)
  c.fill()
  c.restore()
}
function background(c,model){
  const sky=c.createLinearGradient(0,0,W,H)
  sky.addColorStop(0,'#0d1730'); sky.addColorStop(.46,'#111b39');sky.addColorStop(1,'#080f23')
  c.fillStyle=sky;c.fillRect(0,0,W,H)
  glow(c,48,285,198,'56,117,188',.41)
  glow(c,316,157,164,'136,102,187',.35)
  glow(c,298,390,180,'58,87,157',.21)
  glow(c,CX,CY,112,'6,10,27',.97)
  model.dust.forEach(p=>{
    c.fillStyle='rgba(203,217,255,'+p.a+')'
    c.fillRect(p.x,p.y,p.size,p.size)
  })
  c.strokeStyle='rgba(217,195,149,.3)';c.lineWidth=.55
  c.strokeRect(9,9,W-18,H-18)
  c.strokeStyle='rgba(217,195,149,.12)'
  c.strokeRect(12,12,W-24,H-24)
  for(const x of [9,W-9])for(const y of [9,H-9])star(c,x,y,5,'247,211,158',.86)
  // 经纬线、细刻度跟着月份的位置，避免把底纹当作记录。
  ;[61,74,ORBIT,137].forEach((r,i)=>{
    circle(c,CX,CY,r);c.strokeStyle=i===2?'rgba(154,175,224,.35)':'rgba(189,204,250,.16)';c.lineWidth=.6;c.stroke()
  })
  c.beginPath()
  for(let i=0;i<120;i++){
    const a=i*TAU/120
    const inner=polar(CX,CY,137-(i%10===0?7:2),a),outer=polar(CX,CY,137,a)
    c.moveTo(inner.x,inner.y);c.lineTo(outer.x,outer.y)
  }
  c.strokeStyle='rgba(222,210,180,.38)';c.lineWidth=.6;c.stroke()
  label(c,model.year+'  ·  睡眠宇宙',CX,36,'20px serif','#f8e3b7')
  label(c,'枕 星 月 眠',CX,57,'10px sans-serif','#acbddd')
  const stats=model.stats
  label(c,'记下的夜晚',CX,205,'11px sans-serif','#a7badb')
  label(c,stats.count,CX,234,'36px Georgia, serif','#ffe5b5')
  label(c,'点亮 '+model.active+' 个月',CX,261,'10px sans-serif','#c2cbe4')
  glow(c,CX,185,23,'246,189,111',.22)
  c.fillStyle='#f9d89f'
  c.beginPath()
  c.arc(CX,185,9,Math.PI*.1,Math.PI*1.44)
  c.quadraticCurveTo(CX-3,188,CX+8.56,187.78)
  c.fill()
  star(c,CX+6,180,3,'255,235,199',1)
  const num=[stats.bed,stats.count?Math.floor(stats.duration/60)+'h '+stats.duration%60+'m':'—',
    stats.count?Math.round(model.total/6)/10+' h':'—']
  const keys=['平均入睡','平均时长','累计时长']
  for(let i=0;i<3;i++){
    label(c,num[i],75+i*105,406,'16px Georgia, serif','#f2d4a0')
    label(c,keys[i],75+i*105,428,'11px sans-serif','#c6d1ec')
  }
  label(c,stats.count?'一晚一颗星，暖金是早睡，冷蓝是晚睡':'等第一颗星，在夜里亮起来',CX,459,'11px serif','#efdfc4')
  label(c,'按个人作息标准 · 手动记录'+(model.estimated?' · 含 '+model.estimated+' 晚估算':''),CX,478,'9px sans-serif','#9cadcc')
}
function render(canvas,model,t,selected,scale) {
  const c=canvas.getContext('2d')
  const ratio=scale||1.5
  const w=Math.round(W*ratio),h=Math.round(H*ratio)
  if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h}
  c.setTransform(w/W,0,0,h/H,0,0)
  c.globalAlpha=1
  background(c,model)
  const final=t==null
  const sec=final?4:t
  for(const m of model.months){
    const p=m.center,n=m.points.length,chosen=selected===m.i
    const lit=Math.min(1,Math.max(0,(sec-.059*m.i)*2.4))
    const wave=(1+Math.sin(sec*1.6+m.angle))*.5
    if(n){
      glow(c,p.x,p.y,42,m.i%2?'148,147,248':'112,155,241',.15+wave*.08)
      c.save()
      c.globalAlpha=.28*lit;c.strokeStyle='#d0dcff';c.lineWidth=.6
      c.beginPath()
      m.links.forEach(l=>{
        c.moveTo(l.a.x,l.a.y)
        c.lineTo(l.b.x,l.b.y)
      })
      c.stroke()
      c.globalAlpha=lit
      m.points.forEach(s=>{
        const tw=.87+.13*Math.sin(sec*2+s.phase)
        glow(c,s.x,s.y,s.size*2.55,s.rgb,.37*tw)
        star(c,s.x,s.y,s.size*tw,s.rgb,.99)
      })
      c.restore()
    }else{
      circle(c,p.x,p.y,3);c.lineWidth=.75;c.strokeStyle='rgba(176,195,229,.49)';c.stroke()
    }
    if(chosen){
      circle(c,p.x,p.y,26)
      c.strokeStyle='rgba(254,215,148,'+(.47+.3*wave)+')'
      c.lineWidth=.9;c.stroke()
    }
    label(c,m.name,m.label.x,m.label.y,'11px sans-serif',chosen?'#ffda99':n?'#e9ebff':'#8d9cbd')
  }
  if(!final){
    const a=sec*.42-1.8
    c.beginPath()
    c.arc(CX,CY,74,a-.32,a)
    c.lineWidth=1;c.strokeStyle='rgba(250,215,150,.36)';c.stroke()
    const tail=polar(CX,CY,74,a)
    glow(c,tail.x,tail.y,14,'255,206,137',.65)
    star(c,tail.x,tail.y,4.5,'255,238,180',1)
  }
}
function hit(x,y){
  const dx=x*W-CX,dy=y*H-CY,r=Math.sqrt(dx*dx+dy*dy)
  if(r<77 || r>170)return -1
  return (Math.round((Math.atan2(dy,dx)+Math.PI/2)*12/TAU)+12)%12
}
module.exports={build,render,hit,W,H}
