import {commitment,deliveryHash,verifyGet} from '@tollguard-stacks/protocol'
import {authorized,checked} from './edge.mjs'
import {terms} from './pilot.mjs'
import policy from '../../../infra/sandbox/public.json' with {type:'json'}

const configs=new WeakMap()
const {operatorId,merchantId,origin,path,resource,payee,sponsor}=policy
const target={url:origin+path,origin,resource}
const base='https://api.tollguard.dev/internal/v1/'+operatorId+'/'+merchantId
const reply=(status,data)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}})
const error=(status,error)=>reply(status,{error})

// Only the named service binding is allowed here. Never dispatch to tg_admit or a signer.
export async function sandboxApi(req,bindings,preview=false){
 try{
  if(!configs.has(bindings))configs.set(bindings,JSON.parse(bindings.SANDBOX_CONFIG))
  const env=configs.get(bindings)
  if(!authorized(req,env))return error(401,'UNAUTHORIZED')
  if(env.OPERATOR!==operatorId||env.MERCHANT!==merchantId)throw Error('WRONG_SCOPE')
  const db=checked(env,preview)
  const sourceHash=req.headers.get('x-sandbox-source')
  const info=req.method==='GET'&&req.url===base+'/sandbox'
  const draft=req.method==='POST'&&req.url===base+'/buyer/offers'
  if(!info&&!draft)return error(404,'NOT_FOUND')
  if(!/^[a-f0-9]{64}$/.test(sourceHash??''))return error(400,'INVALID_SOURCE')
  let q,gate,digest
  if(draft){
   const proof=Object.fromEntries([...req.headers].filter(([k])=>k.startsWith('tollguard-')||
    ['signature','signature-input','payment-signature'].includes(k)))
   const purchaseId=proof['tollguard-purchase-id']
   if(proof['tollguard-merchant']!==merchantId || !/^[a-f0-9]{64}$/.test(purchaseId??''))return error(400,'INVALID_REQUEST')
   let nonce
   try{
    const body=await req.json()
    if(body.url!==target.url||body.resource!==resource||body.mode!=='standard')return error(400,'INVALID_REQUEST')
    const key=deliveryHash(proof['tollguard-delivery-key'])
    await verifyGet(target.url,'quote',proof,key,async(_,n)=>{nonce=n;return true})
    q=terms({OPERATOR:operatorId,MERCHANT:merchantId,PAYEE:payee,WALLET:sponsor},proof['tollguard-payer'],purchaseId,key,target)
    digest=commitment(q)
   }catch{return error(400,'INVALID_PROOF')}
   gate=await db('tg_sandbox_draft',{sourceHash,purchaseId,nonce})
  }else gate=await db('tg_sandbox_gate',{sourceHash,lane:'info'})
  if(gate.limited)return error(429,'RATE_LIMITED')
  if(gate.replay)return error(409,'PROOF_REPLAY')
  if(gate.accepting!==false||gate.origin!==origin||gate.payee!==payee||gate.sponsor!==sponsor||gate.payerDaily!==2)
   throw Error('INVALID_POLICY')
  if(info)return reply(200,{...policy,asset:'SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1.sbtc-token::sbtc-token',
   accepting:false,quoteOnly:true,broadcast:false,payerDaily:gate.payerDaily})
  if(gate.quoteOnly!==true||gate.operatorId!==operatorId||gate.merchantId!==merchantId)throw Error('INVALID_SCOPE')
  return reply(200,{resource,terms:q,commitment:digest})
 }catch{return error(503,'SANDBOX_UNAVAILABLE')}
}
