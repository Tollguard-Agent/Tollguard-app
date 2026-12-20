import { Cl, deserializeTransaction, serializePayloadBytes } from '@stacks/transactions'
import { testnet } from '@tollguard/protocol'
import type { Chain } from './index.js'

function integer(input:unknown) {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input<0) throw Error('INVALID_NODE_RESPONSE')
  return BigInt(input)
}

export function testnetNode(base:string, enableBroadcast=false, transport=fetch):Chain {
  if (new URL(base).origin!==base || !base.startsWith('https://')) throw Error('INVALID_NODE')
  async function request(path:string,body?:unknown,allow404=false) {
    const res=await transport(base+path,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(8000),
      headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined})
    if (allow404 && res.status===404) return null
    if (!res.ok) throw Error('NODE_UNAVAILABLE')
    return res.json()
  }
  async function tip() {
    const info=await request('/v2/info')
    if (info.network_id!==testnet.chainId || !/^[0-9a-f]{64}$/.test(info.stacks_tip)) throw Error('INVALID_NETWORK')
    const block=await request('/extended/v2/blocks/'+info.stacks_tip_height)
    if (!block.canonical || block.hash!=='0x'+info.stacks_tip || !/^0x[a-f0-9]{64}$/.test(block.index_block_hash)) throw Error('STALE_TIP')
    return {...info,stacks_tip:block.index_block_hash.slice(2)}
  }
  async function account(address:string,block:string) {
    const principal=encodeURIComponent(address)
    const [acct,index]=await Promise.all([
      request('/v2/accounts/'+principal+'?proof=0&tip='+block),
      request('/extended/v3/principals/'+principal+'/nonces'),
    ])
    const pool=index.mempool
    if (!Array.isArray(pool?.pending_nonces) || !Array.isArray(pool?.missing_nonces))
      throw Error('INVALID_NONCE_INDEX')
    const busy=pool.pending_nonces.length>0 || pool.missing_nonces.length>0 ||
      integer(index.next_nonce)!==integer(acct.nonce)
    return {...acct,busy}
  }
  return {
    async payer(address) {
      const {stacks_tip: block}=await tip()
      const [acct,call]=await Promise.all([
        account(address,block),
        request('/v2/contracts/call-read/'+testnet.token.replace('.','/')+'/get-balance-available?tip='+block,
          {sender:address,arguments:['0x'+Cl.serialize(Cl.principal(address))]}),
      ])
      if (call.okay!==true) throw Error('SBTC_UNAVAILABLE')
      const cv=Cl.deserialize(call.result)
      if (cv.type!=='ok' || cv.value.type!=='uint') throw Error('INVALID_BALANCE')
      return {busy:acct.busy,nonce:integer(acct.nonce),available:BigInt(cv.value.value)}
    },
    async sponsor(address) {
      const acct=await account(address,(await tip()).stacks_tip)
      if (!/^0x[a-f0-9]+$/i.test(acct.balance)) throw Error('INVALID_BALANCE')
      return {busy:acct.busy,nonce:integer(acct.nonce),available:BigInt(acct.balance)}
    },
    async estimate(origin) {
      const tx=deserializeTransaction(origin)
      const data=await request('/v2/fees/transaction',{
        transaction_payload:Buffer.from(serializePayloadBytes(tx.payload)).toString('hex'),
        estimated_len:tx.serializeBytes().length,
      })
      return integer(data.estimations[1].fee)
    },
    async broadcast(bytes) {
      if (!enableBroadcast) throw Error('BROADCAST_DISABLED')
      await tip()
      const id=await request('/v2/transactions',{tx:bytes})
      return id.replace(/^0x/,'')
    },
    async observe(txId) {
      const info=await tip()
      const data=await request('/extended/v1/tx/0x'+txId,undefined,true)
      if (!data || data.tx_id!=='0x'+txId) return 'unknown'
      if (data.tx_status==='pending') return 'seen'
      if (data.canonical!==true || data.microblock_canonical!==true ||
          !['success','abort_by_response','abort_by_post_condition'].includes(data.tx_status)) return 'unknown'
      return integer(info.stacks_tip_height)>integer(data.block_height) ? 'included' : 'seen'
    },
  }
}
