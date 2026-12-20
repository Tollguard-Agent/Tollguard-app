import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const types={'/':'text/html','/app.js':'text/javascript','/style.css':'text/css','/demo.json':'application/json'}
// Only bind a single operation chosen by the agent, never an ID from the browser.
export function dashboard(inspect) {
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'none'")
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    const host='127.0.0.1:'+server.address().port
    const fail=(code,error)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify({error}))
    if(req.headers.host!==host) return fail(403,'DENIED')
    if(req.method==='POST' && req.url==='/inspect'){
      if(req.headers.origin!=='http://'+host || req.headers['x-tollguard-dashboard']!=='1') return fail(403,'DENIED')
      if(!inspect) return fail(404,'DEMO')
      try {
        const {network,mode,sponsorship,payId,amount,txId,settlement,delivery,incident,observed,required}=await inspect()
        return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({
          network,mode,sponsorship,payId,amount,txId,settlement,delivery,incident,observed,required
        }))
      } catch(e){
        const code=['UNKNOWN_OPERATION','PROOF_EXPIRED','NO_STATUS_PROOF','STATUS_MISMATCH'].includes(e.message)?e.message:'STATUS_UNAVAILABLE'
        return fail(422,code)
      }
    }
    if(req.method!=='GET'||!Object.hasOwn(types,req.url)) return fail(404,'NOT_FOUND')
    try{
      const body=readFileSync(new URL('./dist'+(req.url==='/'?'/index.html':req.url),import.meta.url))
      res.writeHead(200,{'Content-Type':types[req.url]+'; charset=utf-8'}).end(body)
    }catch{fail(503,'BUILD_REQUIRED')}
  })
  return server
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  dashboard().listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
}
