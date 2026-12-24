import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {lstat,realpath} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const dist=fileURLToPath(new URL('../dist/',import.meta.url))
const root=await realpath(dist)
if(!(await lstat(dist)).isDirectory()||path.resolve(dist).toLowerCase()!==root.toLowerCase())throw Error('Use an unredirected local review dist')
if(!(await lstat(path.join(root,'index.html'))).isFile())throw Error('Build the Git review checkout first')
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'}
const csp="default-src 'self'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; form-action 'none'; base-uri 'self'"
createServer(async(req,res)=>{
  const reply=(status)=>{res.writeHead(status);res.end()}
  if(!['GET','HEAD'].includes(req.method)||!req.url?.startsWith('/')||req.url.startsWith('//'))return reply(404)
  try {
    const url=new URL(req.url,'http://127.0.0.1:8899')
    const name=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname)
    if(name.startsWith('/api')||name.includes('\\')||name.includes(':'))return reply(404)
    const file=await realpath(path.resolve(root,'.'+name))
    if(!file.startsWith(root+path.sep))return reply(404)
    const info=await lstat(file)
    if(!info.isFile())return reply(404)
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]??'application/octet-stream',
      'Content-Length':info.size,'Content-Security-Policy':csp,'Cache-Control':'no-store'})
    if(req.method==='HEAD'){res.end();return}
    const stream=createReadStream(file)
    stream.on('error',()=>res.destroy());stream.pipe(res)
  } catch { reply(404) }
}).listen(8899,'127.0.0.1')

