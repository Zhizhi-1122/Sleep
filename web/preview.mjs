// V1 data migration helper. Run only after stopping V1, on that same browser origin.
// Loopback only. Serve the built app and no other project files.
import http from 'node:http'
import {readFileSync} from 'node:fs'
const host='127.0.0.1'
const port=Number(process.argv[2] || 41728)
const app=new URL('./inline.html',import.meta.url)
const allowed=new Set(['/','/web/inline.html','/index.html'])
const server=http.createServer((req,res)=>{
  if(req.headers.host!==host+':'+port || !['GET','HEAD'].includes(req.method) || !allowed.has(req.url)){
    res.writeHead(404).end()
    return
  }
  try{
    const page=readFileSync(app)
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':page.length,
      'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'})
    res.end(req.method==='GET'?page:undefined)
  }catch{res.writeHead(503).end()}
})
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'旧版端口仍在使用，请先关闭该预览服务。':'无法打开本机迁移页');process.exitCode=1})
server.listen(port,host,()=>console.log('旧版迁移入口 http://'+host+':'+port+'/  打开本地记录 → 我的 → 备份与迁移。'))
