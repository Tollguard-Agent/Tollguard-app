import { request } from 'node:https'
import type { Authority, Order } from './index.js'

export type TLS = {ca:Buffer,cert:Buffer,key:Buffer}
export function remoteAuthority(origin:string,tls:TLS):Authority {
  if (!origin.startsWith('https://') || new URL(origin).origin!==origin) throw Error('INVALID_SIGNER')
  function rpc<T>(action:string,order:Order) {
    return new Promise<T>((resolve,reject)=>{
      const req=request(origin+'/v1/'+action,{...tls,method:'POST',rejectUnauthorized:true,agent:false,
        headers:{'content-type':'application/json'},signal:AbortSignal.timeout(15000)},res=>{
        let data=''
        res.setEncoding('utf8')
        res.on('error',reject)
        res.on('data',chunk=>{
          data+=chunk
          if (data.length>32768) res.destroy(Error('RESPONSE_TOO_LARGE'))
        })
        res.on('end',()=>{
          if (res.statusCode!==200) return reject(Error('SIGNER_UNAVAILABLE'))
          try { resolve(JSON.parse(data)) } catch { reject(Error('INVALID_RESPONSE')) }
        })
      })
      req.on('error',reject)
      req.end(JSON.stringify(order))
    })
  }
  return {sign:order=>rpc('sign',order),lookup:order=>rpc('lookup',order),reconcile:order=>rpc('reconcile',order)}
}
