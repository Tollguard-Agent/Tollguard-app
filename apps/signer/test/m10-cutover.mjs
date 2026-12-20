import test from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateKey,hash,randomBytes } from 'node:crypto'
import { readdirSync,readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { privateKeyToPublic,randomPrivateKey } from '@stacks/transactions'
import { commitment,signGet } from '@tollguard-stacks/protocol'
import { repository } from '../../../packages/storage/dist/index.js'
import { stacksWallet,createTollguardClient } from '../../../packages/sdk/dist/buyer.js'
import { journal } from '../../../packages/sdk/dist/purchases.js'
import { sharedGuard } from './strict-simnet.mjs'

const id=()=>randomBytes(32).toString('hex')
const digest=x=>hash('sha256',JSON.stringify(x))

// Export only a drained synthetic cohort. Never copy credentials or live attempts.
function snapshot(sql,operator,merchant) {
  const payments=JSON.parse(sql(`SELECT coalesce(json_agg(row_to_json(p) ORDER BY p.pay_id),'[]')
    FROM (SELECT o.purchase_id,o.pay_id,o.commitment,o.terms->>'deliveryHash' AS delivery_hash,
      o.terms->'settlement' AS deployment,a.tx_id,a.state,v.block_height,v.block_hash,
      v.observed,v.incident,v.settlement,d.outcome
      FROM offers o LEFT JOIN sponsor_attempts a USING(pay_id)
      LEFT JOIN payment_views v USING(pay_id,tx_id) LEFT JOIN deliveries d USING(pay_id,tx_id)
      WHERE o.operator_id='${operator}' AND o.merchant_id='${merchant}') p`))
  assert.ok(payments.length && payments.every(p=>p.settlement==='confirmed' && !p.incident &&
    p.state==='spent' && p.observed>=2 && p.outcome==='served'),'unresolved cohort')
  return {version:1,operator,merchant,payments}
}

function reconcile(bundle,expected,ctx) {
  const {operator,merchant,payments}=bundle
  assert.equal(digest(bundle),expected,'manifest mismatch')
  assert.equal(bundle.version,1)
  assert.equal(operator,ctx.operator)
  assert.equal(merchant,ctx.merchant)
  assert.equal(payments.length,1)
  const [row]=payments
  assert.equal(row.commitment,commitment(ctx.data.q))
  assert.equal(row.tx_id,ctx.data.txId)
  assert.equal(row.pay_id,ctx.data.q.payId)
  assert.equal(row.purchase_id,ctx.data.q.purchaseId)
  assert.equal(row.delivery_hash,ctx.data.q.deliveryHash)
  const fields=[operator,merchant,row.purchase_id,row.pay_id,row.commitment,row.tx_id]
  assert.ok(fields.every(x=>/^[a-f0-9]{64}$/.test(x)))
  return "INSERT INTO retired_purchases VALUES ('"+fields.join("','")+"');"
}

export function registerCutover({setup,merchant,sqlFor,origin,payee,chainFixture}) {
  for(const strict of [false,true]) {
    const mode=strict?'strict':'standard'
    test('M10b cutover '+mode,async t=>{
      const sql=sqlFor('tollguard_test'),name='m10_'+id().slice(0,16),target=sqlFor(name)
      const operator=id(),issuerKey=randomPrivateKey()
      const source=await setup(t,'managed',900n,2,strict,4,{operator,issuerKey})
      const peer=await setup(t,'managed',900n,2,strict,4,{operator,issuerKey})
      const mid=source.merchant
      const scope=`operator_id='${operator}' AND merchant_id='${mid}'`
      const url=origin+'/daily'
      async function endpoint(ctx,sponsorship,version) {
        const {base,credential,merchant:merchantId,store,data,sponsor}=ctx
        const writer=ctx.writers[version-1]
        if(strict) ctx.rotate(writer)
        let runs=0,signs=0,key,payment
        const host=await merchant(t,version===1?'Express':'Hono',{origin,base,credential,mode,
          path:'/daily',resource:'daily',version:1,amountSats:125n,waitMs:0},async()=>{
          runs++
          return new Response('report')
        })
        const payer=randomPrivateKey(),operationId=id().slice(0,32)
        const wallet=stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>0n,
          authorize:async s=>{signs++;s.signOrigin(payer)}})
        const client=createTollguardClient({origin,wallet,store,network:'testnet',operatorId:operator,merchantId,
          resources:{'/daily':{resource:'daily',version:1,mode,payee,depth:2,sponsors:{[sponsorship]:sponsor},
            ...(strict?{settlement:writer,currentHeight:async()=>98}:{})}},
          async transport(path,{headers}){
            const r=await fetch(host+path.slice(origin.length),{headers})
            if(headers['tollguard-operation']==='quote'){
              data.q=JSON.parse(Buffer.from(r.headers.get('payment-required'),'base64')).accepts[0].extra.tollguard.terms
              key=createPrivateKey({key:Buffer.from(journal(store).read(operationId).purchase.secret,'base64'),type:'pkcs8',format:'der'})
            }
            if(headers['payment-signature']) payment=headers['payment-signature']
            return new Response(r.body,{status:r.status,headers:r.headers})
          }})
        return {
          host,
          async send(to,op,purchase=data.q.purchaseId){
            const path=op==='status'?'/v1/payments/'+data.q.payId:'/daily'
            const headers=await signGet(origin+path,op,{'tollguard-merchant':merchantId,
              'tollguard-purchase-id':purchase,'tollguard-payer':data.q.payer,
              ...(op==='resume'?{'tollguard-resume':data.q.payId}:op==='pay'?{'payment-signature':payment}:{})},key)
            return fetch(to+path,{headers})
          },
          async begin(){
            const r=await client.get('/daily',{operationId,maxSats:125n})
            assert.equal(r.status,'pending',r.code)
            this.ready=Date.now()+r.retryAfterMs+30
          },
          async finish(){
            const {payId}=data.q
            assert.equal((await ctx.advance(payId)).state,'submitted')
            const fixture=chainFixture(ctx,payId)
            fixture.state.tip=101
            assert.equal((await fixture.tick()).canResume,true)
            data.seen='included';data.nonce++
            assert.equal((await ctx.advance(payId)).state,'spent')
            await delay(Math.max(0,this.ready-Date.now()))
            const result=await client.resume(operationId)
            assert.equal(result.status,'delivered',result.code)
            assert.equal(await result.response.text(),'report')
            const receipt=await client.inspect(operationId)
            assert.equal(receipt.delivery,'served')
            assert.equal(receipt.txId,data.txId)
            assert.equal(receipt.observed,2)
            assert.equal(receipt.payId,payId)
            assert.equal((await this.send(host,'resume')).status,409)
            assert.deepEqual([runs,signs,data.signs,data.broadcasts],[1,1,1,1])
          }
        }
      }
      const old=await endpoint(source,'managed',1),other=await endpoint(peer,'managed',1)
      await old.begin()
      sql(`UPDATE resource_policies SET active=false WHERE ${scope}`)
      assert.equal((await old.send(old.host,'quote',id())).status,404)
      assert.throws(()=>snapshot(sql,operator,mid),/unresolved cohort/)
      await other.begin()
      await old.finish()
      assert.equal((await old.send(other.host,'status')).status,404)
      // Catch up an offline consumer of offer events, once per offer.
      sql(`UPDATE access_grants SET actor='merchant' WHERE ${scope}`)
      const repo=repository(source.db),access={operatorId:operator,merchantId:mid,credential:source.credential}
      const event=await repo.claimEvent(access)
      assert.equal(event.payId,source.data.q.payId)
      assert.equal(await repo.completeEvent(access,event),true)
      assert.equal(await repo.completeEvent(access,event),false)
      assert.equal(await repo.claimEvent(access),null)
      sql(`BEGIN; UPDATE access_grants SET can_issue=false WHERE ${scope};
        UPDATE sponsor_routes SET enabled=false WHERE ${scope}; COMMIT;`)
      const archive=snapshot(sql,operator,mid),expected=digest(archive)
      assert.throws(()=>reconcile({...archive,payments:[]},expected,source),/manifest mismatch/)
      assert.equal(sql(`SELECT count(*) FROM access_grants WHERE ${scope} AND can_issue`),'0')
      t.diagnostic('Managed: new issuance stopped, unresolved cut refused, pending served once, offer event completed once')
      sql('CREATE DATABASE '+name+' WITH ALLOW_CONNECTIONS false')
      let registered=false
      t.after(()=>{if(!registered) sql('DROP DATABASE '+name)})
      sql(`REVOKE CONNECT ON DATABASE ${name} FROM PUBLIC; ALTER DATABASE ${name} ALLOW_CONNECTIONS true;`)
      const dir='packages/storage/migrations'
      target(readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(dir+'/'+f,'utf8')).join('\n')+
        '\n'+reconcile(JSON.parse(JSON.stringify(archive)),expected,source)+
        'GRANT CONNECT ON DATABASE '+name+' TO tollguard_app,tollguard_worker;')
      const dest=await setup(t,'byos',900n,2,strict,4,{name,operator,merchant:mid})
      t.after(()=>sql('DROP DATABASE '+name))
      registered=true
      assert.notEqual(dest.credential,source.credential)
      assert.notEqual(dest.sponsor,source.sponsor)
      const fresh=await endpoint(dest,'byos',2)
      assert.equal((await old.send(fresh.host,'quote')).status,409)
      for(const op of ['status','resume','pay']) {
        const r=await old.send(fresh.host,op)
        assert.ok([400,404,409].includes(r.status),op+' '+r.status)
        assert.equal(r.headers.has('payment-response'),false)
        t.diagnostic('destination rejected historical '+op+' HTTP '+r.status)
      }
      assert.equal(target('SELECT count(*) FROM offers'),'0')
      assert.equal(target('SELECT count(*) FROM sponsor_attempts'),'0')
      assert.equal((await old.send(old.host,'status')).status,200)
      assert.equal((await fetch(dest.base+'/payments/'+source.data.q.payId,{headers:source.auth})).status,404)
      await fresh.begin()
      await Promise.all([fresh.finish(),other.finish()])
      assert.notEqual(dest.data.q.payId,source.data.q.payId)
      if(strict) sharedGuard(source.data,dest.data,peer.data)
      t.diagnostic(JSON.stringify({mode,exported:archive.payments.length,digest:expected,
        sourceDeliveries:1,peerDeliveries:1,destinationDeliveries:1,sharedSimnetGuard:strict}))
    })
  }
}
