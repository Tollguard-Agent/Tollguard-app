import {testnet} from '@tollguard-stacks/protocol'
import {observer} from '../worker/dist/observer.js'
import {privateWorker} from '../worker/cloudflare/edge.mjs'
export default privateWorker('observer',async(db,env,{payId,bytes})=>{
 const w=await db('tg_context',{purpose:'observe',payId}),q=w.terms
 const hex=n=>'0x'+String(n).repeat(64)
 const read=async path=>{
  if(path==='/v2/info')return {network_id:testnet.chainId,stacks_tip_height:2,stacks_tip:hex(2).slice(2)}
  if(path.startsWith('/extended/v2/blocks/')){
   const h=Number(path.split('/').pop())
   return {canonical:true,height:h,hash:hex(h),index_block_hash:hex(h+3),parent_block_hash:hex(h-1),
    parent_index_block_hash:hex(h+2),block_time:Math.floor(Date.now()/1000)}
  }
  if(path.endsWith('/raw'))return {raw_tx:'0x'+bytes}
  return {tx_id:'0x'+w.txId,canonical:true,microblock_canonical:true,is_unanchored:false,block_height:1,block_hash:hex(1),
   tx_type:'contract_call',contract_call:{contract_id:testnet.token,function_name:'transfer'},sender_address:q.payer,
   sponsored:true,sponsor_address:q.sponsor,tx_status:'success',tx_result:{hex:'0x0703'},event_count:1,
   events:[{event_type:'fungible_token_asset',asset:{asset_event_type:'transfer',asset_id:testnet.token+'::'+testnet.asset,
    sender:q.payer,recipient:q.payee,amount:q.amount}}]}
 }
 return observer({read:async()=>w,save:(_,e)=>db('tg_observe',{payId,txId:w.txId,commitment:w.digest,
   started:w.started,revision:w.revision,...e})},read)(payId)
})
