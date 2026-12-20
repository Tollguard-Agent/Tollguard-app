// Synthetic ledger only. No network transaction, wallet or key material.
import {randomBytes,hash} from 'node:crypto'
import assert from 'node:assert/strict'
const id=()=>randomBytes(32).toString('hex')
const nonce=()=>randomBytes(16).toString('hex')
export const op=id(),merchant=id(),other=id(),credential=id()
export const actors=['api','observer','sponsor','recovery','other','readonly']
const routes=['alpha','beta','gamma'].map(resource=>({resource,request:id(),wallet:'ST'+id().slice(0,34).toUpperCase()}))
export const email=k=>'tg-'+op.slice(0,16)+'-'+k+'@example.invalid'
const start='BEGIN; SET LOCAL search_path=tollguard_private,pg_catalog;\n'
export function fixtures(){
 return start+[merchant,other].map(m=>`
 INSERT INTO access_grants VALUES('${credential}','${op}','${m}','merchant',true,true,now()+interval '20 minutes',NULL);
 INSERT INTO sponsor_limits VALUES('merchant','${op}:${m}',150),('delegation','${op}:${m}',1000);
 ${routes.map(({resource,request,wallet})=>`
 INSERT INTO resource_policies VALUES('${op}','${m}','${resource}',1,'${request}','test-payee','${wallet}','managed',125,2,true);
 INSERT INTO sponsor_routes VALUES('${op}','${m}','${credential}','${wallet}','managed','${m}',1000,true);`).join('')}
 `).join('')+routes.map(r=>`INSERT INTO sponsor_limits VALUES('wallet','${r.wallet}',1000);`).join('')+
 actors.map(k=>`INSERT INTO workloads(subject,capability,operator_id,merchant_id,credential_hash,expires_at,writes_enabled)
 SELECT id,'${['other','readonly'].includes(k)?'api':k}','${op}','${k==='other'?other:merchant}','${credential}',now()+interval '15 minutes',${k!=='readonly'}
 FROM auth."user" WHERE email='${email(k)}';`).join('')+'COMMIT;'
}
export function cleanup(){
 return start+`
 DELETE FROM workloads WHERE operator_id='${op}';
 DELETE FROM sponsor_attempts WHERE operator_id='${op}';
 DELETE FROM offers WHERE operator_id='${op}';
 DELETE FROM sponsor_routes WHERE operator_id='${op}';
 DELETE FROM sponsor_limits WHERE subject IN ('${op}:${merchant}','${op}:${other}',${routes.map(r=>"'"+r.wallet+"'").join(',')});
 DELETE FROM resource_policies WHERE operator_id='${op}';
 DELETE FROM access_grants WHERE operator_id='${op}';COMMIT;`
}
function offer(i){
 const r=routes[i],issued=Math.floor(Date.now()/1000)-2
 return {resource:r.resource,commitment:id(),terms:{operatorId:op,merchantId:merchant,payId:id(),purchaseId:id(),
   deliveryHash:id(),requestHash:r.request,resourceHash:hash('sha256',r.resource+':1'),subjectHash:null,
   payer:'ST'+id().slice(0,34).toUpperCase(),payee:'test-payee',amount:'125',depth:2,sponsor:r.wallet,
   sponsorship:'managed',mode:'standard',settlement:null,issued,expires:issued+120}}
}
const parallel=(count,fn)=>Promise.all(Array.from({length:count},(_,i)=>fn(i)))
const one=(rows,key)=>{assert.equal(rows.filter(r=>r[key]).length,1,JSON.stringify(rows.map(r=>r.error??Object.keys(r))));return rows.find(r=>r[key])}
export async function exercise(call,local){
 const api=(cmd,p)=>call('api',cmd,p)
 const q=offer(0),payId=q.terms.payId,commitment=q.commitment,txId=id(),attemptId=id()
 const ref={payId,txId,commitment}
 const admit=(o,fee='100')=>({payId:o.terms.payId,commitment:o.commitment,attemptId:id(),nonce:nonce(),payerNonce:'0',fee,originBox:'synthetic'})
 assert.equal((await call('other','issue',q)).error,'INVALID_QUOTE')
 for(const actor of ['observer','readonly','recovery','sponsor'])assert.equal((await call(actor,'issue',q)).error,'ACCESS_DENIED')
 assert.equal((await api('issue',{...q,terms:{...q.terms,amount:'1'}})).error,'POLICY_MISMATCH')
 const issued=await parallel(6,()=>api('issue',q))
 one(issued,'created')
 assert.ok(issued.every(r=>r.payId===payId))
 assert.equal((await api('issue',{...q,commitment:id()})).error,'PURCHASE_CONFLICT')
 const input={...admit(q),attemptId}
 assert.equal((await call('other','admit',input)).error,'NOT_FOUND')
 const admitted=await parallel(6,()=>api('admit',input))
 one(admitted,'admitted')
 assert.equal(admitted.filter(r=>r.error==='PAYMENT_IN_PROGRESS').length,5)
 console.log('OK: 6 concurrent issuers and admissions, one offer and one budget hold')
 const extra=[offer(1),offer(2)]
 for(const o of extra)assert.equal((await api('issue',o)).created,true)
 const requests=extra.map(o=>admit(o,'50'))
 const competition=await Promise.all(requests.map(p=>api('admit',p)))
 one(competition,'admitted')
 assert.equal(competition.filter(r=>r.error==='SPONSOR_BUDGET_EXCEEDED').length,1)
 console.log('OK: distinct wallets competing for one merchant budget')
 const claim=()=>call('sponsor','claim',{attemptId})
 assert.equal((await call('recovery','claim',{attemptId,mode:'recovery'})).claimed,false)
 const {generation}=one(await parallel(6,claim),'claimed')
 const progress=(state,fields={})=>call('sponsor','progress',{attemptId,generation,state,...fields})
 assert.equal((await progress('signed')).error,'INVALID_TRANSITION')
 assert.equal((await progress('signing',{generation:generation+1})).error,'STALE_WORKER')
 for(const state of ['signing','signed','broadcasting','submitted']){
   const r=await progress(state,{txId,sponsorNonce:'0',signedBox:'synthetic'})
   assert.equal(r.state,state,JSON.stringify(r))
 }
 assert.equal((await progress('spent')).error,'STALE_WORKER')
 console.log('OK: single lease, stale generation and illegal transition rejected')
 const cursor=[1,2].map(height=>({height,hash:'0x'+id(),index:'0x'+id()}))
 const evidence={...ref,revision:'0',settlement:'confirmed',observed:2,cursor,started:new Date(Date.now()-1500).toISOString()}
 const watch=p=>call('observer','observe',p)
 assert.equal((await api('observe',evidence)).error,'ACCESS_DENIED')
 assert.equal((await watch({...evidence,observed:1})).error,'INVALID_EVIDENCE')
 assert.equal((await watch({...evidence,txId:id()})).error,'NOT_FOUND')
 const early={...ref,nonce:nonce()}
 assert.equal((await api('reserve',early)).error,'PAYMENT_NOT_READY')
 const polls=await parallel(5,()=>watch(evidence))
 one(polls,'revision')
 assert.equal(polls.filter(r=>r.error==='STALE_OBSERVATION').length,4)
 assert.equal((await api('reserve',early)).error,'NONCE_REPLAY')
 assert.equal((await call('other','reserve',{...ref,nonce:nonce()})).error,'NOT_FOUND')
 assert.equal((await api('reserve',{...ref,commitment:id(),nonce:nonce()})).error,'NOT_FOUND')
 let served=0
 const grants=local ? await local.http(()=>api('reserve',{...ref,nonce:nonce()})) : await parallel(12,async()=>{
   const result=await api('reserve',{...ref,nonce:nonce()})
   if(result.token)served++
   return result
 })
 const {token}=one(grants,'token')
 if(!local)assert.equal(served,1)
 assert.equal(grants.filter(r=>r.error==='PAYMENT_REPLAY').length,11)
 const receipt={...ref,token,outcome:'served'}
 assert.equal((await call('other','finish',receipt)).error,'NOT_FOUND')
 assert.equal((await api('finish',{...receipt,token:id()})).error,'NOT_FOUND')
 const finishes=await parallel(5,()=>api('finish',receipt))
 assert.equal(one(finishes,'delivery').delivery,'served')
 assert.equal(finishes.filter(r=>r.error==='NOT_FOUND').length,4)
 const lost=await watch({...ref,revision:1,started:new Date(Date.now()-500).toISOString(),observed:0,
   cursor:[],lost:true,settlement:'reconciling'})
 assert.equal(lost.incident,true)
 assert.equal((await api('reserve',{...ref,nonce:nonce()})).error,'PAYMENT_REPLAY')
 console.log('OK: 5 observations, 12 delivery contenders, 1 simulated serve, 1 finish, reorg replay rejected')
 if(local){
   const second=requests[competition.findIndex(x=>x.admitted)]
   const job={attemptId:second.attemptId}
   const binding={payId:second.payId,commitment:second.commitment,txId:id()}
   const lease=await call('sponsor','claim',job)
   assert.equal(lease.claimed,true)
   await local.sql(`UPDATE tollguard_private.sponsor_attempts SET lease_until=now()-interval '1 second' WHERE attempt_id='${job.attemptId}';`)
   const next=await call('sponsor','claim',job)
   assert.equal(next.generation,lease.generation+1)
   assert.equal((await call('sponsor','progress',{...job,generation:lease.generation,state:'signing'})).error,'STALE_WORKER')
   for(const state of ['signing','signed','broadcasting','submitted']){
     const r=await call('sponsor','progress',{...job,state,generation:next.generation,
       txId:binding.txId,sponsorNonce:'0',signedBox:'synthetic'})
     assert.equal(r.state,state)
   }
   const fresh={...evidence,...binding,started:new Date(Date.now()-500).toISOString()}
   assert.equal((await watch({...fresh,started:new Date(Date.now()-60000).toISOString()})).error,'INVALID_EVIDENCE')
   assert.equal((await watch(fresh)).revision,1)
   const grant=await api('reserve',{...binding,nonce:nonce()})
   assert.ok(grant.token)
   await local.sql(`UPDATE tollguard_private.deliveries SET reserved_at=now()-interval '31 seconds' WHERE pay_id='${binding.payId}';`)
   assert.equal((await api('finish',{...binding,token:grant.token,outcome:'served'})).error,'NOT_FOUND')
   assert.equal((await api('reserve',{...binding,nonce:nonce()})).error,'PAYMENT_REPLAY')
   console.log('OK: expired lease reclaimed, stale observer blocked, abandoned grant cannot be reissued')
 }
}
export const verify=(revisions=2)=>start+`DO $$
BEGIN
 IF (SELECT count(*) FROM offers WHERE operator_id='${op}')<>3
 OR (SELECT count(*) FROM sponsor_attempts WHERE operator_id='${op}')<>2
 OR (SELECT sum(fee) FROM sponsor_attempts WHERE operator_id='${op}')<>150
 OR (SELECT count(*) FROM deliveries JOIN offers USING(pay_id) WHERE operator_id='${op}' AND outcome='served')<>1
 OR (SELECT count(*) FROM payment_history JOIN offers USING(pay_id) WHERE operator_id='${op}')<>${revisions}
 THEN RAISE EXCEPTION 'ledger mismatch'; END IF;
END $$; COMMIT;`
