// One explicit operation per invocation. Never retry a journalled transaction.
import {hash} from 'node:crypto'
import {writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {Cl,PayloadType,fetchFeeEstimateTransfer,serializePayloadBytes,makeUnsignedContractDeploy,makeUnsignedContractCall,privateKeyToPublic,TransactionSigner} from '@stacks/transactions'
import {testnet} from '@tollguard-stacks/protocol'
import {testnetNode} from '@tollguard/sponsorship'
import {chainTip,hiro} from '../worker/dist/observer.js'
import {candidates,pilot,simulate,scheduleTotal,adminPerCall} from './prepare-g1.mjs'
import {read,root} from './m09.mjs'

const base='https://api.testnet.hiro.so'
const get=hiro(base)
const home=join(root,'m09')
function requireOk(ok,message) { if (!ok) throw Error(message) }

export async function readGuard(writer,sender,fn,args=[],transport=fetch) {
  const res=await transport(base+'/v2/contracts/call-read/'+writer.guard.replace('.','/')+'/'+fn,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'content-type':'application/json'},
    body:JSON.stringify({sender,arguments:args.map(arg=>'0x'+Cl.serialize(arg))})})
  requireOk(res.ok,'GUARD_RPC_FAILED')
  const result=await res.json()
  requireOk(result.okay===true,'GUARD_READ_FAILED')
  return Cl.deserialize(result.result)
}

export async function deploymentState(candidate,transport=fetch) {
  const {manifest}=candidate
  const tip=await chainTip(hiro(base,transport))
  const source=async id=>{
    const res=await transport(base+'/v2/contracts/source/'+id.replace('.','/')+'?proof=0',{
      redirect:'error',signal:AbortSignal.timeout(8000)})
    if (res.status===404 && (await res.text()).includes('No contract source data found')) return null
    requireOk(res.ok,'SOURCE_UNAVAILABLE')
    return res.json()
  }
  const token=await source(testnet.token)
  requireOk(token && hash('sha256',token.source)===testnet.sourceSha256,'TOKEN_MISMATCH')
  const depths=[]
  for (const item of manifest.contracts) {
    const result=await source(item.id)
    if (!result) { depths.push(0); continue }
    requireOk(hash('sha256',result.source)===item.sha256,'SOURCE_MISMATCH')
    const h=result.publish_height
    requireOk(Number.isSafeInteger(h) && h>0 && h<=tip.height,'INVALID_PUBLISH_HEIGHT')
    depths.push(tip.height-h+1)
  }
  requireOk(!depths[1] || depths[0]>0,'INVALID_DEPLOYMENT_ORDER')
  return {height:tip.height,depths}
}

export function checkStep(step,depths) {
  if (step==='g1') requireOk(depths[0]===0 && depths[1]===0,'GUARD_ALREADY_EXISTS')
  else if (step==='v1') requireOk(depths[0]>=2 && depths[1]===0,'WRITER_NOT_DEPLOYABLE')
  else requireOk(depths.length===2 && depths.every(n=>n>=2),'DEPLOYMENT_NOT_CONFIRMED')
}

export function scheduleArgs(writer,activation,retirement,height) {
  requireOk(Number.isSafeInteger(activation) && activation>=height+12 &&
    Number.isSafeInteger(retirement) && retirement>activation+24,'INVALID_WINDOW')
  return [Cl.uint(0),Cl.principal(writer.contract),Cl.uint(writer.generation),
    Cl.bufferFromHex(writer.issuerKeyId),Cl.uint(activation),Cl.uint(retirement)]
}

export function validateCost(fee,limit,wallet) {
  requireOk(typeof fee==='bigint' && fee>0n && fee<=limit,'FEE_LIMIT')
  requireOk(!wallet.busy && wallet.available>=fee,'WALLET_NOT_READY')
}

export function voteLimit(cap) {
  requireOk(typeof cap==='string' && /^[1-9][0-9]{0,17}$/.test(cap) && BigInt(cap)>=2n,'ADMIN_BUDGET_DISABLED')
  requireOk(BigInt(cap)<=scheduleTotal,'SCHEDULE_LIMIT_EXCEEDED')
  return BigInt(cap)/2n
}

// Read-only rehearsal. Heights must be refreshed before the first vote.
export async function previewSchedule(c,transport=fetch) {
  const {writer,manifest:m}=c
  const {height,depths}=await deploymentState(c,transport)
  checkStep('vote1',depths)
  const query=(fn,args=[])=>readGuard(writer,m.deployer,fn,args,transport)
  const status=(await query('get-status')).value
  requireOk(status.operator.value===m.operatorId && status.revision.value===0n &&
    status.paused.type==='false' && status.successor.type==='none','GUARD_STATE_CHANGED')
  requireOk((await query('get-writer',[Cl.principal(writer.contract),Cl.uint(writer.generation)])).type==='none' &&
    (await query('issuer-blocked',[Cl.bufferFromHex(writer.issuerKeyId)])).type==='false','WRITER_UNAVAILABLE')
  const activation=height+60,retirement=activation+10000
  const args=scheduleArgs(writer,activation,retirement,height+1)
  // The fee endpoint only receives the payload and the length of a single-sig transaction.
  const tx=await makeUnsignedContractCall({network:'testnet',fee:0n,nonce:0n,
    publicKey:'0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
    contractAddress:m.deployer,contractName:'replay-guard',functionName:'schedule',functionArgs:args,validateWithAbi:false})
  const fee=await quoteVote(tx,transport)
  return {manifestHash:c.manifestHash,height,depths,guard:writer.guard,voters:m.council.slice(0,2),
    function:'schedule',args:args.map(arg=>Cl.stringify(arg)),activation,retirement,exampleOnly:true,
    ...fee,capEachMicroSTX:Number(adminPerCall),totalCapMicroSTX:Number(scheduleTotal),broadcast:false}
}

// Mirror Stacks.js only for a missing contract estimate. Never bypass a quoted fee.
export async function quoteVote(tx,transport=fetch) {
  requireOk(tx.chainId===testnet.chainId && tx.payload.functionName.content==='schedule','INVALID_VOTE')
  return quoteContractFee(tx,adminPerCall,transport)
}

export async function quoteContractFee(tx,limit,transport=fetch) {
  requireOk(tx.chainId===testnet.chainId && tx.payload.payloadType===PayloadType.ContractCall,'INVALID_CALL')
  const response=await transport(base+'/v2/fees/transaction',{method:'POST',redirect:'error',
    signal:AbortSignal.timeout(8000),headers:{'content-type':'application/json'},
    body:JSON.stringify({transaction_payload:Buffer.from(serializePayloadBytes(tx.payload)).toString('hex'),
      estimated_len:tx.serializeBytes().length})})
  const quote=await response.json()
  const result=scheduleQuote(response.status,quote,limit)
  if (result.estimatedEachMicroSTX!==null) return {...result,source:'transaction'}
  const fallback=await fetchFeeEstimateTransfer({transaction:tx,network:'testnet',
    client:{baseUrl:base,fetch:(url,init)=>transport(url,{...init,redirect:'error',signal:AbortSignal.timeout(8000)})}})
  requireOk(fallback>0n && fallback<=BigInt(Number.MAX_SAFE_INTEGER),'INVALID_FEE_ESTIMATE')
  return {...result,source:'per-byte',estimatedEachMicroSTX:Number(fallback),withinLimit:fallback<=limit}
}

export function scheduleQuote(status,quote,limit=adminPerCall) {
  if (status===400 && quote.reason==='NoEstimateAvailable')
    return {estimatedEachMicroSTX:null,estimationError:quote.reason,withinLimit:false}
  const fee=quote.estimations?.[1]?.fee
  requireOk(status===200 && Number.isSafeInteger(fee) && fee>0,'INVALID_FEE_ESTIMATE')
  return {estimatedEachMicroSTX:fee,withinLimit:BigInt(fee)<=limit}
}

async function run() {
  const [step='status',pin,...args]=process.argv.slice(2)
  const vote=['vote1','vote2'].includes(step)
  requireOk(vote || ['status','plan','g1','v1'].includes(step),'INVALID_STEP')
  const c=candidates()
  if (step==='plan') {
    requireOk(pin===undefined,'INVALID_ARGUMENTS')
    console.log(JSON.stringify(await previewSchedule(c)))
    return
  }
  if (step==='status') {
    requireOk(!pin,'INVALID_ARGUMENTS')
    console.log(JSON.stringify({...await deploymentState(c),manifestHash:c.manifestHash,broadcast:false}))
    return
  }
  requireOk(pin===c.manifestHash && process.env.TOLLGUARD_DEPLOY_TESTNET==='yes','DEPLOY_DISABLED')
  requireOk(args.length===(vote?2:0),'INVALID_ARGUMENTS')
  const local=pilot()
  candidates(local)
  requireOk(simulate(c.plan,c.bodies)===c.manifest.simnetChecks,'SIMNET_FAILED')
  const {writer,manifest:m}=c
  const state=await deploymentState(c)
  checkStep(step,state.depths)
  if (step!=='g1') {
    const status=await readGuard(writer,m.deployer,'get-status')
    requireOk(status.type==='tuple' && status.value.operator.value===m.operatorId &&
      status.value.revision.value===0n && status.value.paused.type==='false' &&
      status.value.successor.type==='none','GUARD_STATE_CHANGED')
  }
  const role=vote?(step==='vote1'?'council1':'council2'):'deployer'
  const address=local.addresses[role]
  const key=read(vote?join(root,'pilot-g1',role,'m09'):home,role+'.key')
  const chain=testnetNode(base,false)
  const wallet=await chain.sponsor(address)
  const options={publicKey:privateKeyToPublic(key),network:'testnet',nonce:wallet.nonce,fee:0n}
  let tx,limit=300000n
  if (vote) {
    limit=voteLimit(process.env.TOLLGUARD_SCHEDULE_TOTAL_MICROSTX)
    const functionArgs=scheduleArgs(writer,...args.map(Number),state.height+1)
    if (step==='vote2') {
      const prior=JSON.parse(read(home,'vote1.json'))
      requireOk(prior.pin===pin && JSON.stringify(prior.args)===JSON.stringify(args) &&
        BigInt(prior.fee)<=limit,'PROPOSAL_CHANGED')
      const receipt=await get('/extended/v1/tx/0x'+prior.txId)
      requireOk(receipt?.tx_status==='success' && receipt.canonical && receipt.sender_address===m.council[0] &&
        receipt.tx_id==='0x'+prior.txId && receipt.tx_result.hex==='0x0704' &&
        receipt.contract_call?.contract_id===writer.guard && receipt.contract_call.function_name==='schedule' &&
        receipt.contract_call.function_args?.length===functionArgs.length &&
        functionArgs.every((arg,i)=>receipt.contract_call.function_args[i].hex==='0x'+Cl.serialize(arg)) &&
        state.height>receipt.block_height && state.height+1<receipt.block_height+24,'FIRST_VOTE_UNCONFIRMED_OR_EXPIRED')
    }
    tx=await makeUnsignedContractCall({...options,contractAddress:m.deployer,contractName:'replay-guard',
      functionName:'schedule',functionArgs,validateWithAbi:false})
  } else {
    const i=step==='g1'?0:1
    tx=await makeUnsignedContractDeploy({...options,contractName:m.contracts[i].id.split('.')[1],
      codeBody:c.bodies[i]})
  }
  requireOk(tx.chainId===testnet.chainId,'NETWORK_MISMATCH')
  const estimate=vote?await quoteVote(tx):null
  const fee=vote?BigInt(estimate.estimatedEachMicroSTX):await chain.estimate(tx.serialize())
  if (vote) console.log(JSON.stringify({step,estimate}))
  validateCost(fee,limit,wallet)
  await submitOnce({step,pin,args,tx,key,fee,wallet,journal:home,chain:testnetNode(base,true),
    report:entry=>console.log(JSON.stringify(entry))})
}

export async function submitOnce({step,pin,args,tx,key,fee,wallet,journal,chain,report}) {
  requireOk(['g1','v1','vote1','vote2'].includes(step) && tx.chainId===testnet.chainId,'INVALID_STEP')
  const publishing=step==='g1' || step==='v1'
  if (publishing) requireOk(tx.payload.payloadType===PayloadType.SmartContract,'VERSIONED_DEPLOY_DISABLED')
  tx.setFee(fee)
  const signer=new TransactionSigner(tx)
  signer.signOrigin(key)
  const signed=signer.transaction
  signed.verifyOrigin()
  const txId=signed.txid()
  const entry={step,pin,args,txId,fee:String(fee),nonce:String(wallet.nonce)}
  writeFileSync(join(journal,step+(publishing?'-c7':'')+'.json'),JSON.stringify(entry)+'\n',{flag:'wx',mode:0o600,flush:true})
  report({...entry,state:'prepared'})
  const received=await chain.broadcast(signed.serialize())
  requireOk(received===txId,'TRANSMISSION_UNCERTAIN')
  report({step,state:'submitted',txId})
}

if (import.meta.main) {
  process.umask(0o077)
  try { await run() } catch (e) {
    console.error(e.code==='EEXIST'?'RECONCILE_EXISTING_TX':/^[A-Z_]+$/.test(e.message)?e.message:'DEPLOYMENT_CHECK_FAILED')
    process.exitCode=1
  }
}
