const store=require('../../utils/store.js')
const theme=require('../../utils/theme.js')
const insights=require('../../utils/insights.js')
const backup=require('../../utils/backup.js')
const service=require('../../utils/service.js')
const app=getApp()
const titles={pair:'一起晚安',vault:'备份与迁移',cloud:'加密同步',ai:'作息回顾',config:'连接服务',about:'关于枕星月眠'}
function tip(title){wx.showToast({title,icon:'none',duration:2200})}
function ask(title,content,ok){return new Promise(resolve=>wx.showModal({title,content,confirmText:ok||'继续',success:r=>resolve(r.confirm),fail:()=>resolve(false)}))}
function readable(t){
 if(!t)return ''
 const d=new Date(t);return (d.getMonth()+1)+' 月 '+d.getDate()+' 日 '+store.fmtTime(t)
}
const defaults={tokenText:'',message:'',joinCode:'',syncToken:'',password:'',visibleKey:false,review:'',candidate:false,preview:'',error:'',note:'',busy:false}
Page({
 data:Object.assign({web:!!wx.webPreview,navTop:20,isDay:false,panelOpen:false,panel:'',title:'',connected:false,aiOn:false,accessRequired:false,access:'',pair:null,paired:false,pairKey:false,cloudKey:false,version:0,summary:{habits:[]},summaryText:'',conflicts:'',showText:false,stage:'',canOpen:false,hasServer:false,modeTip:'',demo:false,nowCounts:'',total:0,days:0},defaults),
 onLoad(){this.setData({navTop:app.globalData.statusBarHeight||20})},
 onShow(){
   this.refresh()
   const s=service.session()
   this.setData({paired:!!s.paired,pairKey:!!s.pairKey,cloudKey:!!s.cloudKey,version:s.version||0,
      hasServer:service.base()!==null,canOpen:!!(wx.webPreview&&wx.demoMode&&service.base()!==null),demo:!!wx.demoMode})
   wx.showTabBar({animation:false})
 },
 refresh(){
   const arr=store.getRecords(), list=store.nights(arr)
   const isDay=theme.resolve(arr,Date.now()).mode==='day'
   const summary=insights.summary(arr)
   const n=summary.nights,w=summary.weekendShiftMin
   const modeTip=n<3?'先记满 3 晚，看看你的日常节奏。':
    '最近 '+n+' 晚，你平均在 '+summary.avgBed+' 入睡，每晚睡 '+store.fmtDur(summary.avgDurationMin)+'。'+
    (w==null?'周末和工作日各有 3 晚后，可查看作息差异。':w===0?'工作日与周末休息时间相近。':'周末比工作日平均'+(w>0?'晚':'早')+Math.abs(w)+' 分钟。')
   const h=summary.habits[0]
   const mood=n>=3 && summary.feelingCount>=3?'填写了 '+summary.feelingCount+' 次晨间感受，其中 '+summary.refreshedCount+' 次感觉不错。':''
   const habit=h && h.bedShiftMin?'标记「'+h.label+'」的 '+h.count+' 晚比未选它的 '+h.otherCount+' 晚平均'+(h.bedShiftMin>0?'晚':'早')+'睡 '+Math.abs(h.bedShiftMin)+' 分钟。只比较已填写的记录，无法确定原因。':''
   this.setData({isDay,summary,modeTip,mood,habit,total:list.length,days:store.naps(arr).length,
      nowCounts:backup.describe(backup.snapshot()),summaryText:JSON.stringify(summary,null,2)})
   wx.setTabBarStyle({backgroundColor:isDay?'#f5eee4':'#080e1c',color:isDay?'#667d99':'#91a4c5',
     selectedColor:isDay?'#a46c21':'#f0c987',borderStyle:isDay?'white':'black'})
 },
 onHide(){this._incoming=null;this.setData(Object.assign({},defaults,{access:'',connected:false,pair:null,panelOpen:false,panel:''}));wx.showTabBar({animation:false})},
 onUnload(){this._incoming=null},
 panel(e){
   const which=e.currentTarget.dataset.id
   if(which==='guide'){wx.setStorageSync('read_guide',true);wx.switchTab({url:'/pages/read/read'});return}
   this.open(which)
 },
 open(which){
   this._incoming=null
   this.setData(Object.assign({},defaults,{title:titles[which],panel:which,panelOpen:true,stage:'',showText:false}))
   wx.hideTabBar({animation:false})
   if(which==='pair' && this.data.connected && this.data.pairKey)this.reloadPair()
 },
 closePanel(){
   if(this.data.busy)return tip('请等待当前操作完成')
   this.setData(Object.assign({},defaults,{panelOpen:false,panel:'',pair:null,stage:'',showText:false}))
   this._incoming=null
   wx.showTabBar({animation:false})
   this.refresh()
 },
 field(e){
   const k=e.currentTarget.dataset.field
   if(['password','message','syncToken','joinCode','access'].indexOf(k)>=0)this.setData({[k]:e.detail.value,error:'',note:''})
 },
 noop(){},
 async run(fn){
   if(this.data.busy)return
   this.setData({busy:true,error:'',note:''})
   try{await fn()}catch(e){if(e.code==='ACCESS_DENIED')this.setData({connected:false,accessRequired:true,access:''});this.setData({error:e.message||'操作未完成，请稍后重试。'})}
   finally{this.setData({busy:false})}
 },
 setSession(fields){
   const s=service.update(fields)
   this.setData({paired:!!s.paired,pairKey:!!s.pairKey,cloudKey:!!s.cloudKey,version:s.version||0})
 },
 call(path,data){return service.request(path,data,this.data.access.trim())},
 connect(){return this.run(async()=>{
   const r=await this.call('status')
   this.setData({accessRequired:!!r.accessRequired,aiOn:!!r.ai})
   if(r.accessRequired && !this.data.access.trim())throw Error('服务需要访问码，请向服务管理者获取。')
   const ok=await this.call('connect',{})
   if(!ok.ok)throw Error('服务连接未完成')
   this.setData({connected:true,aiOn:!!ok.ai,note:'已连接 · '+(ok.ai?'支持智能回顾':'AI 未配置，仍可使用本地回顾')})
   if(this.data.panel==='pair'&&this.data.pairKey)await this.pairAction('read')
 })},
 disconnect(){this._incoming=null;this.setData({candidate:false,connected:false,access:'',message:'',password:'',syncToken:'',visibleKey:false,tokenText:'',note:'已断开连接。当前设备上的配对和同步口令仍保留。',pair:null,error:''})},
 second(){wx.openCompanion && wx.openCompanion()},
 async pairAction(path){
   const s=service.session()
   const body=path==='join'?{code:this.data.joinCode.trim().toUpperCase()}:path==='create'?{}:{token:s.pairKey}
   if(path==='join' && !/^[A-Z0-9]{8}$/.test(body.code))throw Error('请输入对方的 8 位邀请码')
   if(path==='send')body.message=this.data.message.trim()
   let r
   try{r=await this.call('pair/'+path,body)}
   catch(e){
     if(e.code==='TOKEN_INVALID'){this.setSession({pairKey:'',paired:false});this.setData({pair:null})}
     throw e
   }
   if(path==='leave'){
     this.setSession({pairKey:'',paired:false});this.setData({pair:null,note:'这次连接已解除。'});return
   }
   if(r.token){this.setSession({pairKey:r.token});return this.pairAction('read')}
   this.setSession({paired:!!r.paired})
   const render=x=>x?{message:x.message||'晚安，愿你做个好梦。',time:readable(x.at)}:null
   this.setData({pair:{paired:r.paired,me:render(r.me),other:render(r.other),code:r.code,expiry:readable(r.expiresAt)},joinCode:'',message:path==='send'?'':this.data.message,note:path==='send'?'晚安星已亮起。':''})
 },
 reloadPair(){this.run(()=>this.pairAction('read'))},
 pairDo(e){
   const action=e.currentTarget.dataset.action
   return this.run(async()=>{
     if(action==='leave'&&!await ask('解除这次连接？','双方的星星和留言会从服务中移除。','解除'))return
     if(action==='join'&&!await ask('加入对方的星空？','对方能看到你主动发出的晚安和留言。日记、睡眠和梦境不会分享。','加入'))return
     await this.pairAction(action)
   })
 },
 copy(e){
   const v=e.currentTarget.dataset.id==='code'?(this.data.pair && this.data.pair.code):service.session().cloudKey
   if(!v)return
   wx.setClipboardData({data:v,success:()=>tip('已复制，请妥善保管'),fail:()=>tip('请长按或选中文字复制')})
 },
 reveal(){
   const visibleKey=!this.data.visibleKey
   this.setData({visibleKey,tokenText:visibleKey?service.session().cloudKey:''})
 },
 exportFile(e){
   const type=e.currentTarget.dataset.id
   return this.run(async()=>{
     const raw=type==='json'||type==='txt'||type==='csv'
     if(raw&&!await ask('导出未加密文件？','文件中含有个人记录。请保存在自己能控制的位置。','导出'))return
     const txt=type==='txt'?backup.diary():type==='csv'?backup.csv():type==='moon'?await backup.encrypt(backup.file(),this.data.password):backup.file()
     await backup.save('枕星月眠-'+store.nightKey(Date.now())+'.'+type,txt)
     this.setData({note:'已发起导出，请确认文件保存成功。',password:''})
   })
 },
 async inspect(text){
   const src=text.trim()
   const incoming=backup.read(src.startsWith('MOON2.')?await backup.decrypt(src,this.data.password):src)
   const result=backup.plan(incoming)
   this._incoming=incoming
   this.setData({candidate:true,preview:backup.describe(incoming),conflicts:'合并时新增 '+result.count+' 条，保留本机已有或冲突记录 '+result.skipped+' 条。',password:'',stage:'preview'})
 },
 legacyImport(){return this.run(()=>this.inspect(backup.legacy()))},
 importFile(){return this.run(async()=>{const t=await backup.pick();await this.inspect(t)})},
 backFromPreview(){this._incoming=null;this.setData({candidate:false,stage:'',error:'',note:''})},
 apply(e){
   const replace=e.currentTarget.dataset.op==='replace'
   return this.run(async()=>{
     if(!this._incoming)return
     if(!await ask(replace?'用备份替换本机记录？':'合并到本机？',replace?'这会覆盖当前全部睡眠、星语、梦境、信件和作息标准。请先保存现有备份。':'同一晚、同一编号和已开始的打卡会保留本机版本。','确认'))return
     backup.restore(replace?this._incoming:backup.plan(this._incoming).merged)
     this.backFromPreview();this.refresh();this.setData({note:'恢复完成，返回对应页面查看。'})
   })
 },
 cloudDo(e){
   const action=e.currentTarget.dataset.action
   return this.run(async()=>{
     const s=service.session(),token=s.cloudKey,version=s.version||0
     if(action==='create'){
       const r=await this.call('backup/create',{})
       this.setSession({cloudKey:r.token,version:r.version})
       this.setData({note:'空间已创建，请先保存同步口令，再上传加密备份。'})
       this.reveal();return
     }
     if(action==='link'){
       const key=this.data.syncToken.trim()
       if(!/^[a-zA-Z0-9_-]{43}$/.test(key))throw Error('同步口令不完整')
       const info=await this.call('backup/read',{token:key})
       this.setSession({cloudKey:key,version:info.version})
       this.setData({syncToken:'',note:'已连接备份空间，可用密码取回记录。'});return
     }
     if(action==='write'){
       if(!await ask('上传加密备份？','睡眠、星语、梦境、未来信和作息标准将加密后上传。只保留最新版本。','上传'))return
       const data=await backup.encrypt(backup.file(),this.data.password)
       if(data.length>1048576)throw Error('文件超过同步上限，请改用本地导出')
       const r=await this.call('backup/write',{token,version,data})
       this.setSession({version:r.version});this.setData({password:'',note:'加密备份已上传 · '+readable(r.updatedAt)});return
     }
     if(action==='read'){
       const r=await this.call('backup/read',{token})
       if(!r.data)throw Error('空间还是空的')
       await this.inspect(r.data);this.setSession({version:r.version});return
     }
     if(action==='delete'){
       if(!await ask('删除服务端备份？','此空间及口令将失效，无法恢复。本机记录不受影响。','删除'))return
       await this.call('backup/delete',{token,version})
     }else if(!await ask('断开此备份空间？','本机将忘记同步口令，请确保你已另外保存。'))return
     this.setSession({cloudKey:'',version:0});this.setData({visibleKey:false,tokenText:'',password:'',note:'已断开空间。'})
   })
 },
 toggleText(){this.setData({showText:!this.data.showText})},
 requestAI(){return this.run(async()=>{
   if(this.data.summary.nights<3)throw Error('请先记录至少 3 晚')
   if(!await ask('允许本次发送统计？','所列汇总将通过私有服务发送给配置的 AI 服务商。不会发送星语、梦境、信件和原始日期。','允许一次'))return
   const r=await this.call('ai/analyze',{summary:this.data.summary})
   this.setData({review:r.text})
 })}
})
