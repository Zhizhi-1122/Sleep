// A deterministic, resolution-independent ink landscape outside the preview.
function paintLandscape(canvas) {
  let timer
  function render(){
    if(!canvas.clientWidth)return
    const w=innerWidth,h=innerHeight,d=Math.min(2,devicePixelRatio,2400/w),water=h*.805
    canvas.width=Math.round(w*d);canvas.height=Math.round(h*d)
    const c=canvas.getContext('2d',{alpha:false})
    c.scale(d,d)
    let seed=43031
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    const gauss=()=>rand()+rand()+rand()+rand()-2
    function fade(x,y,r,rgb,a){
      const g=c.createRadialGradient(x,y,0,x,y,r)
      g.addColorStop(0,'rgba('+rgb+','+a+')')
      g.addColorStop(1,'rgba('+rgb+',0)')
      c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r)
    }
    function gradient(top,bottom,stops){
      const g=c.createLinearGradient(0,top,0,bottom)
      for(const [i,color] of stops)g.addColorStop(i,color)
      c.fillStyle=g;c.fillRect(0,top,w,bottom-top)
    }
    gradient(0,water+2,[[0,'#070e21'],[.38,'#172543'],[.71,'#344b73'],[.88,'#626e94'],[1,'#d99d91']])
    fade(.87*w,.54*h,.42*w,'93,125,209',.21)
    fade(.05*w,.73*h,.25*w,'149,104,170',.23)
    // Diffuse, mottled band of distant stars.
    c.save()
    c.globalCompositeOperation='screen'
    for(let n=0;n<320;n++){
      const x=rand()*w,y=(.58-.55*x/w+.045*Math.sin(x/w*7)+gauss()*.12)*h
      fade(x,y,h*(.011+rand()*.11),n%5?'75,114,204':'220,160,228',rand()*.037)
    }
    for(let n=0;n<Math.min(7200,w*h/186);n++){
      const x=rand()*w,y=(n%3?rand()*.8:.58-.55*x/w+.045*Math.sin(x/w*7)+gauss()*.104)*h
      const r=.17+Math.pow(rand(),9)*.85,alpha=(.18+rand()*.69)*Math.min(1,Math.max(0,(.78-y/h)*3.1))
      const rgb=n%6===0?'252,208,145':'194,216,255'
      c.fillStyle='rgba('+rgb+','+alpha+')'
      c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fill()
      if(r>.89)fade(x,y,r*5.8,rgb,alpha*.22)
    }
    for(const [a,b,l] of [[.075,.28,4],[.175,.15,3],[.51,.14,5],[.934,.33,5],[.865,.13,3],[.472,.6,3]]){
      const x=w*a,y=h*b
      fade(x,y,l*4,'178,207,255',.27)
      c.fillStyle='#e1eafdda'
      c.beginPath();c.moveTo(x-l*.7,y);c.lineTo(x-.55,y-.6);c.lineTo(x,y-l)
      c.lineTo(x+.55,y-.6);c.lineTo(x+l*.7,y);c.lineTo(x+.55,y+.6)
      c.lineTo(x,y+l);c.lineTo(x-.55,y+.6);c.fill()
    }
    for(const [a,b,l] of [[.11,.225,.07],[.871,.224,.104],[.45,.34,.04]]){
      let x=w*a,y=h*b
      const streak=c.createLinearGradient(x,y,x+l*w,y-l*w*.46)
      streak.addColorStop(0,'#c4ddffad');streak.addColorStop(.4,'#95beff38');streak.addColorStop(1,'#b2ceff00')
      c.beginPath();c.moveTo(x,y);c.lineTo(x+l*w,y-l*w*.46);c.strokeStyle=streak;c.lineWidth=.9;c.stroke()
      fade(x,y,3.4,'255,244,198',.54)
    }
    c.restore()
    function tree(x,ground,s,tint){
      c.fillStyle=tint
      c.fillRect(x-s*.012,ground-s*.85,s*.025,s*.85)
      c.beginPath();c.moveTo(x,ground-s)
      const n=s>36?17:6
      for(const side of [1,-1]){
        c.moveTo(x,ground-s)
        for(let i=1;i<=n;i++){
          const t=i/n,l=s*side*(.025+.155*t)*(.6+.5*rand()),y=ground-s*(1-t*.91)
          c.lineTo(x+l*.54,y-s*.043);c.lineTo(x+l,y+rand()*.033*s)
          if(s>46){c.lineTo(x+l*.63,y-.012*s);c.lineTo(x+l*.83,y+.009*s)}
          c.lineTo(x+l*.36,y-.015*s)
        }
        c.lineTo(x,ground-s*.14)
      }
      c.fill()
    }
    const rnd=Array.from({length:4096},()=>rand()-.5)
    function noise(x){
      const i=Math.floor(x),t=x-i
      return rnd[i%4096]*(1-t)+rnd[(i+1)%4096]*t
    }
    function ridge(points,depth,color,rough,woods=0){
      const shift=rand()*980
      let i=1
      const last=points.length-1
      const ground=x=>{
        const u=x/w
        while(i<last && u>points[i][0])i++
        const [a,b]=points[i-1],[e,f]=points[i]
        let y=(b+(f-b)*(u-a)/(e-a))*h
        for(let j=1;j<120;j*=2)y+=rough*h*noise(shift+u*18*j)/j
        return y
      }
      c.fillStyle=color
      c.beginPath();c.moveTo(0,water+depth)
      for(let x=0;x<w+1;x++)c.lineTo(x,Math.min(water+depth,ground(x)))
      c.lineTo(w,water+depth);c.closePath();c.fill()
      if(!woods)return
      i=1
      for(let x=0;x<w;x+=.8+rand()*woods*.095){
        const y=ground(x)
        if(y<water+depth-3)tree(x,y+1,woods*(.18+rand()*.9),color)
      }
    }
    ridge([[0,.55],[.074,.63],[.115,.604],[.174,.68],[.23,.63],[.38,.755],[.49,.658],[.525,.694],[.65,.57],[.72,.66],[.8,.622],[.86,.672],[.937,.534],[1,.58]],0,'#384967',.056)
    ridge([[0,.64],[.106,.68],[.18,.73],[.28,.682],[.32,.72],[.43,.76],[.52,.70],[.63,.73],[.739,.62],[.85,.728],[.95,.619],[1,.60]],0,'#293d5e',.037,5)
    ridge([[0,.704],[.058,.672],[.15,.746],[.274,.764],[.403,.789],[.528,.768],[.72,.685],[.9,.761],[1,.683]],0,'#1b2d4a',.03,10)
    ridge([[0,.686],[.074,.738],[.149,.779],[.254,.812],[.354,.798],[.472,.812],[.66,.79],[.9,.829],[1,.725]],0,'#0e2039',.019,18)
    const cabinX=w*.911
    // The house sits in the gap between two groups of firs.
    c.fillStyle='#09162c';c.beginPath()
    c.moveTo(.817*w,water);c.lineTo(.9*w,water-8);c.lineTo(.943*w,water-10)
    c.lineTo(w,water-24);c.lineTo(w,water+1);c.fill()
    for(let i=0;i<132;i++){
      const x=w*(.835+.18*rand())
      if(Math.abs(x-cabinX)<30)continue
      const y=water-Math.max(0,x/w-.82)*68
      tree(x,y,8+(x/w-.828)*rand()*290,'#09162c')
    }
    c.save();c.translate(cabinX,water-6);c.scale(Math.min(w/1340,1.35),Math.min(w/1340,1.35))
    c.fillStyle='#0a1426';c.fillRect(-20,-16,40,16);c.fillRect(9,-29,4,10)
    c.beginPath();c.moveTo(-25,-14);c.lineTo(-11,-28);c.lineTo(12,-28);c.lineTo(25,-14);c.fill()
    for(const x of [-14,1,10]){
      fade(x+2,-7,26,'255,172,76',.25)
      fade(x+2,-7,10,'251,157,66',.48)
      c.fillStyle='#ffdd91';c.fillRect(x,-11,4,6)
      c.fillStyle='#9d5325';c.fillRect(x+1.8,-11,.45,6)
    }
    c.restore()
    for(let i=0;i<60;i++){
      const x=rand()*w
      c.fillStyle='rgba(255,211,153,'+rand()*.65+')'
      c.fillRect(x,water-1-rand()*5,1+rand(),1)
    }
    // Mirror the ridges, displacing narrow strips to suggest gentle ripples.
    c.save()
    c.beginPath();c.rect(0,water,w,h-water);c.clip()
    c.translate(0,2*water);c.scale(1,-1)
    c.drawImage(canvas,0,0,w,h)
    c.restore()
    gradient(water,h,[[0,'#2b4269a8'],[.25,'#152844a1'],[1,'#050c1bf9']])
    for(let i=0;i<w*2.6;i++){
      const t=rand(),y=water+(h-water)*t*t
      c.fillStyle='rgba(151,186,235,'+(.11*rand()*(1-t*t))+')'
      c.fillRect(rand()*w,y,(2+rand()*30)*(.1+t),.35+rand()*.62)
    }
    for(let i=0;i<114;i++){
      const t=rand(),x=cabinX+gauss()*(10+t*21)
      c.fillStyle='rgba(255,197,113,'+rand()*.63*(1-t)+')'
      c.fillRect(x,water+2+t*(h-water)*.72,rand()*8+1,.55+rand())
    }
    ridge([[0,.793],[.06,.822],[.105,.837],[.159,.843],[.195,.86],[.21,.865],[.25,1.1],[1,1.1]],h*.056,'#071123',.009,22)
    for(let i=0;i<48;i++){
      const x=w*.113*rand()
      tree(x,h*(.829+x/w*.18),(1-x/w*8)*(h*.08+rand()*h*.148),'#071123')
    }
    gradient(water+.051*h,h,[[0,'#050c1b00'],[1,'#030a1a99']])
  }
  render()
  window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(render,125)})
}
