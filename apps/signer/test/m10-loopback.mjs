// Test-only TCP guard for the Node process running the SDK, API, worker and signer.
// Reject names before DNS. This is not a host firewall for Docker or Clarinet.
import net from 'node:net'
import assert from 'node:assert/strict'
import { after } from 'node:test'
const connect=net.Socket.prototype.connect
let refused=0,local=0
net.Socket.prototype.connect=function(...args){
  const first=Array.isArray(args[0])?args[0][0]:args[0]
  const options=typeof first==='object'?first:{host:args[1]}
  if(options.host!=='127.0.0.1' && options.host!=='::1'){
    refused++
    throw new Error('M10_EXTERNAL_CONNECTION')
  }
  local++
  return connect.apply(this,args)
}
for(const host of ['api.tollguard.dev','billing.tollguard.dev','telemetry.tollguard.dev','portal.tollguard.dev']){
  assert.throws(()=>net.connect({host,port:443}),/M10_EXTERNAL_CONNECTION/)
}
after(()=>{
  assert.equal(refused,4,'unexpected outbound connection')
  assert.ok(local>0)
  console.log('M10b TCP: blocked 4 probes, 0 further external attempts, loopback connections '+local)
})
