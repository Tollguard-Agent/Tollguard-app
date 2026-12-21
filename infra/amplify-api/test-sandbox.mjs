import assert from 'node:assert/strict'
import {randomBytes,hash} from 'node:crypto'
import {op,merchant,other,credential} from './write-cases.mjs'

const id=()=>randomBytes(32).toString('hex')
const origin='https://sandbox.example',request=hash('sha256','GET\n'+origin+'/agent-pass')
const payer='ST'+id().slice(0,34).toUpperCase()
const addr=m=>'ST'+m.slice(0,34).toUpperCase()
const offer=m=>({resource:'agent-pass',commitment:id(),terms:{
  operatorId:op,merchantId:m,payId:id(),purchaseId:id(),deliveryHash:id(),requestHash:request,
  resourceHash:hash('sha256','agent-pass:1'),subjectHash:null,payer,payee:'payee-'+m,amount:'125',
  depth:2,sponsor:addr(m),sponsorship:'managed',mode:'standard',settlement:null,
  issued:Math.floor(Date.now()/1000)-1}})
const ref=q=>({payId:q.terms.payId,commitment:q.commitment})
const admission=(q,n)=>({...ref(q),attemptId:id(),nonce:id().slice(0,32),payerNonce:String(n),fee:'10',originBox:'fixture'})

export async function sandboxCases(sql,call){
 const run=s=>sql('BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog; '+s+'; COMMIT;')
 await run([merchant,other].map(m=>`
   INSERT INTO sponsor_limits VALUES ('wallet','${addr(m)}',50000);
   UPDATE sponsor_limits SET daily=50000 WHERE kind='merchant' AND subject='${op}:${m}';
   INSERT INTO resource_policies VALUES ('${op}','${m}','agent-pass',1,'${request}','payee-${m}','${addr(m)}','managed',125,2,true,'${origin}',NULL);
   INSERT INTO sponsor_routes VALUES ('${op}','${m}','${credential}','${addr(m)}','managed','${m}',10000,true);
   INSERT INTO sandbox_routes(operator_id,merchant_id,credential_hash,sponsor,origin,payer_daily,ip_minute,global_minute)
   VALUES ('${op}','${m}','${credential}','${addr(m)}','${origin}',1,2,3);`).join(''))
 const payload={lane:'new',sourceHash:id()}
 const gate=(actor,p=payload)=>call(actor,'sandbox_gate',p)
 for(const actor of ['observer','sponsor','readonly','recovery','unknown'])
   assert.equal((await gate(actor)).error,'ACCESS_DENIED')
 for(const extra of [{merchantId:other},{credential},{lane:'fake'},{sourceHash:'127.0.0.1'}])
   assert.equal((await gate('api',{...payload,...extra})).error,'INVALID_REQUEST')
 const a=offer(merchant),b=offer(other),c=offer(merchant)
 for(const q of [a,b,c]) q.terms.expires=q.terms.issued+120
 assert.equal((await gate('api',{...payload,lane:'info'})).accepting,false)
 assert.equal((await call('api','issue',a)).error,'SANDBOX_PAUSED')
 const pause=flag=>run(`UPDATE sandbox_routes SET accepting=${!flag} WHERE operator_id='${op}' AND merchant_id='${merchant}'`)
 await run(`UPDATE sandbox_routes SET accepting=true WHERE operator_id='${op}'`)
 // Skip a minute boundary rather than assume all docker exec clients run in one window.
 if(Date.now()%60000>55000) await new Promise(r=>setTimeout(r,5100))
 const results=await Promise.all(Array.from({length:8},()=>gate('api')))
 assert.equal(results.filter(r=>r.accepting).length,2)
 assert.equal(results.filter(r=>r.limited).length,6)
 assert.equal((await gate('api',{...payload,sourceHash:id()})).sponsor,addr(merchant))
 assert.deepEqual(await gate('api',{...payload,sourceHash:id()}),{limited:true})
 assert.equal((await gate('other')).sponsor,addr(other))
 assert.equal((await gate('api',{...payload,lane:'resume'})).accepting,true)
 for(const q of [a,c]) assert.equal((await call('api','issue',q)).created,true)
 assert.equal((await call('other','issue',b)).created,true)
 assert.equal((await call('other','context',ref(a))).error,'NOT_FOUND')
 assert.equal((await call('other','admit',admission(a,0))).error,'NOT_FOUND')
 await pause(true)
 assert.equal((await call('api','admit',admission(a,0))).error,'SANDBOX_PAUSED')
 assert.equal((await call('api','context',ref(a))).terms.payId,a.terms.payId)
 assert.equal((await gate('other')).accepting,true)
 await pause(false)
 const race=await Promise.all([a,c].map((q,i)=>call('api','admit',admission(q,i))))
 assert.equal(race.filter(v=>v.admitted).length,1)
 assert.equal(race.filter(v=>v.error==='PAYER_DAILY_LIMIT').length,1)
 const foreign=admission(b,2)
 assert.equal((await call('other','admit',foreign)).admitted,true)
 const head=(p={})=>call('sponsor','sponsor_head',p)
 for(const role of ['api','other','observer','recovery','unknown'])
   assert.equal((await call(role,'sponsor_head',{})).error,'ACCESS_DENIED')
 assert.equal((await head({operatorId:op})).error,'INVALID_REQUEST')
 assert.equal((await head({attemptId:foreign.attemptId})).attemptId,null)
 const active=await head()
 assert.equal(active.state,'queued')
 assert.equal(active.enabled,true)
 assert.equal(active.sponsor,addr(merchant))
 assert.ok(!('originBox' in active))
 await pause(true)
 assert.equal((await head()).enabled,false)
 const {attemptId}=active
 const job=await call('sponsor','claim',{attemptId,mode:'sponsor'})
 assert.equal(job.claimed,true,JSON.stringify(job))
 const denial={attemptId,generation:job.generation,mode:'sponsor',state:'denied',error:'PAYER_NONCE_MISMATCH'}
 assert.equal((await call('other','progress',denial)).error,'ACCESS_DENIED')
 assert.equal((await call('sponsor','progress',{...denial,generation:0})).error,'STALE_WORKER')
 assert.equal((await call('sponsor','progress',denial)).state,'denied')
 const result=await call('api','context',{payId:job.payId})
 assert.equal(result.settlement,'failed')
 assert.equal(result.error,denial.error)
 assert.equal(result.txId,null)
 const audit=await head({attemptId})
 assert.deepEqual(audit.trace.map(x=>x.stage),['queued','denied'])
 assert.equal(audit.trace[1].code,denial.error)
 assert.equal((await head({attemptId:foreign.attemptId})).trace,null)
 console.log('OK M14.9: scoped transition history, stale denial rejected, reason delivered')
 assert.equal((await head()).attemptId,null)
 assert.equal((await head({attemptId:active.attemptId})).state,'denied')
 console.log('OK M14.3: private sponsor discovery, foreign attempt hidden and terminal acknowledgement recovered')
 await run("UPDATE workloads SET revoked_at=now() WHERE subject='api'")
 assert.equal((await gate('api')).error,'ACCESS_DENIED')
 console.log('OK M14.1: JWT scope, pause, concurrent IP/global and payer limits, same payer across merchants, revocation')
}
