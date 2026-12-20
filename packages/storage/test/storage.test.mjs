import { checkBuyerStatus } from '../../sdk/test/merchant.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { localDatabase, repository } from '../dist/index.js'
import { facilitator } from '../../../apps/api/dist/facilitator.js'

const id = () => randomBytes(32).toString('hex')
const password = readFileSync('.secrets/pg-app','utf8')
const digest = key => hash('sha256',key)
const admin = input => execFileSync('docker',['compose','exec','-T','postgres','psql','-XAtq',
  '-U','postgres','-d','tollguard_test','-v','ON_ERROR_STOP=1'],{input,encoding:'utf8'}).trim()

test('PostgreSQL · two facilitator replicas, durable offers, scoped access and revocation', async t => {
  const operator = id(), a = id(), b = id(), platform = id(), owner = id(), other = id()
  const input = {purchaseId:id(), deliveryHash:id(), requestHash:digest('GET\nhttps://reports.example/daily'), resource:'daily',
    payer:'ST000000000000000000002AMW42H'}
  const grant = (key, merchant, actor) =>
    "('" + digest(key) + "','" + operator + "','" + merchant + "','" + actor + "',true,true,now()+interval '1 hour',null)"
  const policy = (merchant,version) => `('${operator}','${merchant}','daily',${version},'${input.requestHash}',
    'ST000000000000000000002AMW42H','ST000000000000000000002AMW42H','byos',${version * 125},2,true,'https://reports.example')`
  admin(`BEGIN;
    INSERT INTO access_grants VALUES ${grant(platform,a,'platform')},${grant(owner,a,'merchant')},${grant(other,b,'merchant')};
    INSERT INTO resource_policies VALUES ${policy(a,1)},${policy(b,1)};
    COMMIT;`)
  t.after(() => admin(`BEGIN;
    DELETE FROM offers WHERE operator_id='${operator}';
    DELETE FROM resource_policies WHERE operator_id='${operator}';
    DELETE FROM access_grants WHERE operator_id='${operator}';
    COMMIT;`))
  async function replica() {
    const db = localDatabase(password,1)
    const server = facilitator(repository(db)).listen(0,'127.0.0.1')
    await once(server,'listening')
    const base = 'http://127.0.0.1:' + server.address().port + '/internal/v1/' + operator + '/'
    let closed = false
    const close = async () => {
      if (closed) return
      closed = true
      await new Promise(resolve=>server.close(resolve))
      await db.end()
    }
    t.after(close)
    return {db,close,async call(key,merchant,payload,proof) {
      const get = typeof payload === 'string'
      const response = await fetch(base+merchant+(get?(proof?'/buyer/payments/':'/payments/')+payload:'/offers'), {
        method:get?'GET':'POST', body:get?undefined:JSON.stringify(payload), signal:AbortSignal.timeout(10000),
        headers:{...proof,authorization:'Bearer '+key, 'content-type':'application/json'},
      })
      assert.equal(response.headers.get('cache-control'),'private, no-store')
      return {code:response.status,body:await response.json()}
    }}
  }
  const left = await replica(), right = await replica()
  const calls = await Promise.all(Array.from({length:32},(_,i)=>
    (i%2?left:right).call(platform,a,input)))
  const first = calls[0]
  assert.equal(first.code,200)
  for (const response of calls) assert.deepEqual(response,first)
  const {payId} = first.body.terms
  assert.equal(first.body.terms.amount,'125')
  assert.equal(admin(`SELECT count(*) FROM offers WHERE operator_id='${operator}'`),'1')
  t.diagnostic('32 concurrent calls, two pools, one persisted offer')
  assert.equal((await left.call(other,b,payId)).code,404)
  assert.equal((await left.call(platform,b,input)).code,404)
  assert.equal((await left.call(other,a,input)).code,404)
  assert.equal((await left.call(owner,a,{...input,amount:'1'})).code,400)
  assert.equal((await left.call(owner,a,{...input,deliveryHash:id()})).code,409)
  assert.equal((await left.call(other,b,input)).code,200)
  assert.equal((await left.call(owner,a,payId)).body.quote,'issued')
  assert.equal((await left.db`SELECT * FROM offers`).length,0)
  await assert.rejects(left.db`UPDATE offers SET resource='tampered'`,{code:'42501'})
  const scope = {operatorId:operator,merchantId:a,credential:owner}
  const r1 = repository(left.db), r2 = repository(right.db)
  assert.equal(await r1.claimEvent({...scope,credential:platform}),null)
  const claims = await Promise.all([r1.claimEvent(scope),r2.claimEvent(scope)])
  assert.equal(claims.filter(Boolean).length,1)
  const old = claims.find(Boolean)
  assert.equal(old.payId,payId)
  assert.equal(await r2.completeEvent({operatorId:operator,merchantId:b,credential:other},old),false)
  admin(`UPDATE offer_events SET lease_until=now()-interval '1 minute' WHERE pay_id='${payId}'`)
  const current = await r2.claimEvent(scope)
  assert.equal(current.generation,old.generation+1)
  assert.equal(await r1.completeEvent(scope,old),false)
  assert.equal(await r2.completeEvent(scope,current),true)
  assert.equal(await r2.completeEvent(scope,current),false)
  t.diagnostic('T16 · stale event lease and cross-merchant completion rejected')
  await left.close()
  await right.close()
  admin(`BEGIN;
    UPDATE resource_policies SET active=false WHERE operator_id='${operator}' AND merchant_id='${a}';
    INSERT INTO resource_policies VALUES ${policy(a,2)};
    UPDATE access_grants SET revoked_at=now() WHERE credential_hash='${digest(platform)}';
    COMMIT;`)
  const fresh = await replica()
  assert.equal((await fresh.call(platform,a,payId)).code,404)
  assert.equal((await fresh.call(platform,a,{...input,purchaseId:id()})).code,404)
  assert.deepEqual(await fresh.call(owner,a,input),first)
  assert.equal((await fresh.call(owner,a,{...input,purchaseId:id()})).body.terms.amount,'250')
  assert.equal((await fresh.call(owner,a,payId)).body.confirmations.required,2)
  const second = await replica()
  await checkBuyerStatus({
    operatorId:operator,merchantId:a,issue:data=>fresh.call(owner,a,data),
    read:(id,h)=>fresh.call(owner,a,id,h),replay:(id,h)=>second.call(owner,a,id,h),
  })
  t.diagnostic('P14 T02 · buyer status verified, cross-replica replay and wrong key rejected')
  t.diagnostic('Restart retained original terms. New price only for new purchases. Delegation revoked.')
})
