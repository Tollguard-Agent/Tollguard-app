import {hash,randomBytes} from 'node:crypto'
import {join} from 'node:path'
import {Cl} from '@stacks/transactions'
import {commitment} from '@tollguard/protocol'
import {consumptionKey,strictIssuer,strictHeight} from '@tollguard/sponsorship'
import {candidates} from './prepare-g1.mjs'
import {checkStep,deploymentState,readGuard} from './deploy-testnet.mjs'
import {check,create,read,write} from './m09.mjs'
import {admin,dir,home,origin,mode,cap,sats} from './standard.mjs'

export const strictDir=join(dir,'strict-v1')
export const strictResource='m09-strict-v1-'+mode

export function prepareRoute(plan) {
  const {writer}=candidates(plan)
  const {operatorId:o,merchantId:m,addresses:{[mode]:s,payee:p},delegations:{[mode]:d}}=plan
  if (!s || !/^[a-f0-9]{64}$/.test(d)) throw Error('MISSING_SPONSOR')
  const request=hash('sha256','GET\n'+origin+'/'+strictResource)
  check(dir,true)
  create(strictDir)
  const credential=randomBytes(32).toString('hex')
  write(strictDir,'merchant.key',credential)
  const actor=hash('sha256',credential)
  // Keep the same wallet, delegation and merchant limits across Standard and Strict.
  admin(`BEGIN;
    INSERT INTO access_grants VALUES ('${actor}','${o}','${m}','platform',true,true,now()+interval '1 day',null);
    INSERT INTO resource_policies VALUES ('${o}','${m}','${strictResource}',1,'${request}',
      '${p}','${s}','${mode}',${sats},2,true,'${origin}','${JSON.stringify(writer)}');
    INSERT INTO sponsor_routes VALUES ('${o}','${m}','${actor}','${s}','${mode}','${d}',${cap},false);
    COMMIT;`)
}

export function issuerFor(plan,writer) {
  return strictIssuer([{operatorId:plan.operatorId,privateKey:read(home,'issuer.key'),writers:[writer]}])
}

export async function ready(plan,chain) {
  const candidate=candidates(plan)
  checkStep('strict',(await deploymentState(candidate)).depths)
  const {operatorId,merchantId,addresses:{payer}}=plan
  await strictHeight(chain,{operatorId,merchantId,payer,payId:randomBytes(32).toString('hex')},candidate.writer)
  return candidate.writer
}

export async function consumption(q,height,call=readGuard) {
  const s=q.settlement
  const key=consumptionKey(q)
  const record=await call(s,q.payer,'get-consumption',[key])
  const expected=Cl.some(Cl.tuple({digest:Cl.bufferFromHex(commitment(q)),
    writer:Cl.principal(s.contract),generation:Cl.uint(s.generation),height:Cl.uint(height)}))
  if (Cl.serialize(record)!==Cl.serialize(expected)) throw Error('CONSUMPTION_MISMATCH')
  return {K:Cl.serialize(key),Q:commitment(q),writer:s.contract,guard:s.guard,generation:s.generation,height}
}
