import {trace} from '../coordinator/trace.mjs'
import {preflight,testnetNode} from '@tollguard/sponsorship'
import {payments} from '../../api/payments.mjs'
import {validate,sponsorFee} from '../coordinator/policy.mjs'
import {authorized,checked} from './edge.mjs'
import {transport} from './pilot.mjs'
import policy from '../../../infra/sandbox/cloud.json' with {type:'json'}

const {origin,path,resource,payee,sponsor,operatorId,merchantId}=policy
const target={origin,resource,url:origin+path}
const prefix='https://api.tollguard.dev/internal/v1/'+operatorId+'/'+merchantId+'/'
const configs=new WeakMap()
const reply=(status,data)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}})
const error=(status,error)=>reply(status,{error})
const chain=testnetNode('https://api.testnet.hiro.so',false,transport)
export async function cloudApi(req,bindings,ctx,preview=false){
 try{
  if(!configs.has(bindings))configs.set(bindings,JSON.parse(bindings.SANDBOX_CONFIG))
  const env=configs.get(bindings)
  if(!authorized(req,env))return error(401,'UNAUTHORIZED')
  if(env.OPERATOR!==operatorId||env.MERCHANT!==merchantId||env.WALLET!==sponsor||env.PAYEE!==payee||
   !/^[a-f0-9]{64}$/.test(env.VAULT))throw Error('WRONG_SCOPE')
  const db=checked(env,preview)
  const sourceHash=req.headers.get('x-sandbox-source')
  if(!req.url.startsWith(prefix)||!/^[a-f0-9]{64}$/.test(sourceHash??''))return error(400,'INVALID_SOURCE')
  const route=req.url.slice(prefix.length)
  const info=route==='sandbox'&&req.method==='GET'
  const finish=/^payments\/[a-f0-9]{64}\/finish$/.test(route)&&req.method==='POST'
  const opening=route==='buyer/offers'||(req.method==='POST'&&/^buyer\/payments\/[a-f0-9]{64}$/.test(route))
  // Finish uses an unguessable reservation token. Rate limiting it can strand an already served pass.
  if(!finish){
   const gate=await db('tg_sandbox_window',{sourceHash,lane:info?'info':opening?'new':'resume'})
   if(gate.limited)return error(429,'RATE_LIMITED')
   if(gate.origin!==origin||gate.payee!==payee||gate.sponsor!==sponsor||gate.payerDaily!==2)throw Error('WRONG_POLICY')
   const accepting=gate.accepting===true&&Date.parse(gate.until)>Date.now()&&!preview&&!!bindings.JOBS&&!!bindings.WATCHER
   if(!preview&&(info||opening)&&!await bindings.JOBS.ready())return error(503,'SERVICE_UNAVAILABLE')
   if(info)return reply(200,{...policy,asset:'SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1.sbtc-token::sbtc-token',
    accepting,quoteOnly:false,broadcast:accepting,payerDaily:2,until:gate.until,maxFeeMicroStx:10000,dailyMicroStx:50000})
   if(opening&&!accepting&&!(preview&&route==='buyer/offers'&&gate.accepting===true))return error(503,'SANDBOX_PAUSED')
  }
  const handle=payments({target,trace,validate:q=>validate(q,policy),
   async fee(env,q,nonce,bytes){
    const [estimate,wallet]=await Promise.all([preflight(chain,q,bytes,nonce),chain.sponsor(sponsor)])
    if(wallet.busy)throw Error('SPONSOR_BUSY')
    const fee=sponsorFee(estimate)
    if(wallet.available<fee)throw Error('SPONSOR_INSUFFICIENT_STX')
    return String(fee)
   },
   async refresh(view){
    if(view.txId&&view.settlement==='reconciling'){
     // Status has a five-second HTTP deadline. Return the conservative snapshot
     // and let a fresh signed poll see the verified result after the chain read.
     ctx.waitUntil(bindings.WATCHER.observe(view.terms.payId))
    }
    return view
   },
   after:()=>bindings.JOBS.wake()
  })
  return await handle(req,env,ctx,route,db,reply)
 }catch(e){
  if(['PAYMENT_REPLAY','PROOF_REPLAY','PURCHASE_CONFLICT','NONCE_REPLAY','PAYMENT_IN_PROGRESS','SPONSOR_BUSY'].includes(e.message))return error(409,e.message)
  if(['PAYER_DAILY_LIMIT','SPONSOR_BUDGET_EXCEEDED'].includes(e.message))return error(429,e.message)
  if(['PAYER_INSUFFICIENT_SBTC','PAYER_NONCE_MISMATCH','SPONSOR_INSUFFICIENT_STX','FEE_OUT_OF_RANGE'].includes(e.message))return error(422,e.message)
  if(['INVALID_REQUEST','INVALID_ORIGIN','INVALID_PROOF','INVALID_PAYMENT'].includes(e.message))return error(400,e.message)
  if(e.message==='NOT_FOUND')return error(404,e.message)
  return error(503,'SANDBOX_UNAVAILABLE')
 }
}
