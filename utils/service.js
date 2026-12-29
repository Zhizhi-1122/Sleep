// Native deployments: set this to your own HTTPS origin and configure the mini program domain.
const nativeOrigin=''
function base(){return wx.webPreview?wx.serviceRoot:(nativeOrigin||null)}
function request(path,data,access){
 const origin=base()
 return new Promise((resolve,reject)=>{
  if(origin===null)return reject(Error(wx.webPreview?'请从本机服务地址打开 V2，文件版仅支持离线功能。':'请先为小程序配置私有服务地址。'))
  const header={'Content-Type':'application/json'}
  if(access && path!=='status')header['X-Access-Code']=access
  wx.request({url:origin+'/api/'+path,method:path==='status'?'GET':'POST',header,data:data||{},timeout:35000,
    success:r=>{
      const b=r.data
      if(r.statusCode===200 && b && typeof b==='object')resolve(b)
      else {const err=Error((b&&b.error)||'服务响应异常，请稍后重试');err.code=b&&b.code;reject(err)}
    },
    fail:()=>reject(Error('无法连接，请确认私有服务是否已启动。'))
  })
 })
}
function clientKeys(){return wx.webPreview && wx.demoMode?'demo_connections':'private_connections'}
function session(){
 return wx.webPreview && wx.demoMode?wx.readSession():(wx.getStorageSync(clientKeys())||{})
}
function update(fields){
 const o=Object.assign({},session(),fields)
 if(wx.webPreview && wx.demoMode)wx.writeSession(o)
 else wx.setStorageSync(clientKeys(),o)
 return o
}
module.exports={base,request,session,update}
