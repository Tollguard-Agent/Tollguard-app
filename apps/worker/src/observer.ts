import { testnet } from '@tollguard-stacks/protocol'
import { verifySettlement } from '@tollguard/sponsorship'
import { type Block,type Evidence,type Watch,type observations } from '@tollguard/storage'

const validHash=(h:unknown)=>typeof h==='string' && /^0x[a-f0-9]{64}$/.test(h)
const height=(n:number)=>Number.isSafeInteger(n) && n>0
type Read=(path:string)=>Promise<any>

export function hiro(base:string,transport=fetch):Read {
  if (!base.startsWith('https://') || new URL(base).origin!==base) throw Error('INVALID_NODE')
  return async path=>{
    const res=await transport(base+path,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)})
    if (res.status===404 && /^\/extended\/v1\/tx\/0x[a-f0-9]{64}$/.test(path)) return null
    if (!res.ok) throw Error('NODE_UNAVAILABLE')
    return res.json()
  }
}

export async function chainTip(read:Read) {
  const info=await read('/v2/info')
  if (info.network_id!==testnet.chainId || !height(info.stacks_tip_height)) throw Error('INVALID_NETWORK')
  const tip=await block(read,info.stacks_tip_height,true)
  if (tip.hash!=='0x'+info.stacks_tip) throw Error('DIVERGENT_TIP')
  return tip
}

function toBlock(b:any,n:number,latest=false):Block {
  const age=Date.now()/1000-b.block_time
  if (b.canonical!==true || b.height!==n ||
      ![b.hash,b.index_block_hash,b.parent_block_hash,b.parent_index_block_hash].every(validHash) ||
      (latest && (!height(b.block_time) || age>120 || age< -30))) throw Error('INVALID_BLOCK')
  return {height:n,hash:b.hash,index:b.index_block_hash,parent:b.parent_block_hash,parentIndex:b.parent_index_block_hash}
}

async function block(read:Read,n:number,latest=false):Promise<Block> {
  return toBlock(await read('/extended/v2/blocks/'+n),n,latest)
}

const WALK=12 // descendants one observation walks block by block
const KEEP=64 // descendants a cursor keeps after its inclusion block (65 entries in tg_observe)
const PAGE=30 // the largest page Hiro serves on /extended/v2/blocks
const linked=(child:Block,parent:Block)=>child.parentIndex===parent.index && child.parent===parent.hash

// The newest `count` blocks, oldest first, ending at `tip`. Undefined when a page misses a
// height or the tip moved meanwhile.
async function newest(read:Read,tip:Block,count:number):Promise<Block[]|undefined> {
  const offsets=Array.from({length:Math.ceil(count/PAGE)},(_,i)=>i*PAGE)
  const pages=await Promise.all(offsets.map(offset=>
    read('/extended/v2/blocks?limit='+Math.min(PAGE,count-offset)+'&offset='+offset)))
  if (!pages.every(page=>Array.isArray(page?.results))) throw Error('INVALID_BLOCK')
  const listed=pages.flatMap(page=>page.results)
  const byHeight=new Map(listed.map(b=>[b?.height,b]))
  const heights=Array.from({length:count},(_,i)=>tip.height-count+1+i)
  if (listed[0]?.height!==tip.height || !heights.every(n=>byHeight.has(n))) return undefined
  const blocks=heights.map(n=>toBlock(byHeight.get(n),n))
  return blocks.at(-1)!.index===tip.index ? blocks : undefined
}

/**
 * A purchase that is no longer observed (the cloud only observes the active one) falls
 * behind the tip, and walking 12 blocks per observation never catches up: its status stays
 * reconciling. Once the stored cursor holds linked descendants that cover the policy depth,
 * read the newest blocks in pages instead: the whole gap when it fits the cursor, linked to the
 * stored last block, otherwise only the newest 64. The inclusion block and the stored last block
 * were both re-checked as canonical earlier in this observation; past 64 blocks the skipped
 * middle relies on that per-height canonical view of the node. A first observation always
 * walks, whatever the depth.
 * Returns the new cursor, a hold reason, or undefined when the regular walk applies.
 */
export async function catchUp(read:Read,cursor:readonly Block[],tip:Block,depth:number):
    Promise<Block[]|{reason:string}|undefined> {
  const first=cursor[0], last=cursor.at(-1)
  if (!first || !last || cursor.length<2 || last.height-first.height+1<depth || tip.height-last.height<=WALK)
    return undefined
  const from=Math.max(last.height+1,tip.height-KEEP+1)
  const blocks=await newest(read,tip,tip.height-from+1)
  if (!blocks) return {reason:'TIP_CHANGED'}
  const attached=from===last.height+1
  if ((attached && !linked(blocks[0],last)) || !blocks.every((b,i)=>i===0 || linked(b,blocks[i-1])))
    return {reason:'BROKEN_ANCESTRY'}
  return [first,...[...(attached ? cursor.slice(1) : []),...blocks].slice(-KEEP)]
}

function hold(cursor:Block[],reason:string):Evidence {
  return {settlement:'reconciling',observed:0,cursor,reason}
}

async function inspect(read:Read,w:Watch,tip:Block):Promise<Evidence> {
  const path='/extended/v1/tx/0x'+w.txId
  const r=await read(path)
  const previous=w.cursor[0]
  const at=(n:number)=>n===tip.height ? tip : block(read,n)
  if (previous && previous.height>tip.height) return {...hold(w.cursor,'TIP_ROLLBACK'),lost:true}
  if (previous && (await at(previous.height)).index!==previous.index)
    return {...hold([],'REORG'),lost:true}
  if (r===null || r.tx_status==='pending')
    return previous ? {...hold(w.cursor,'INCLUSION_MISSING'),lost:true} :
      {settlement:'submitted',observed:0,cursor:[]}
  if (r.tx_id!=='0x'+w.txId || r.canonical!==true || r.microblock_canonical!==true ||
      r.is_unanchored!==false || !height(r.block_height) || r.block_height>tip.height)
    return {...hold(w.cursor,'NON_CANONICAL'),lost:!!previous}
  const first=await at(r.block_height)
  if (first.hash!==r.block_hash || (previous && previous.index!==first.index))
    return hold(w.cursor,'BLOCK_MISMATCH')
  const raw=await read(path+'/raw')
  let success:boolean
  try { success=await verifySettlement(w,raw.raw_tx,r) }
  catch { return hold(w.cursor,w.terms.settlement?'INVALID_STRICT_EVIDENCE':'INVALID_SBTC_EVIDENCE') }

  // Keep the inclusion and a bounded suffix of its verified descendants.
  let cursor=previous ? [...w.cursor] : [first]
  let last=cursor.at(-1)!
  if (last.height>tip.height || (await at(last.height)).index!==last.index) {
    // Find the last retained common block. A deeper fork restarts at inclusion.
    let lo=0,hi=cursor.length-1
    while (lo+1<hi) {
      const mid=Math.floor((lo+hi)/2), b=cursor[mid]
      if (b.height<=tip.height && (await at(b.height)).index===b.index) lo=mid
      else hi=mid
    }
    return {...hold(cursor.slice(0,lo+1),'REORG'),ancestor:cursor[lo].height}
  }
  const caught=await catchUp(read,cursor,tip,w.terms.depth)
  if (caught && !Array.isArray(caught)) return hold(w.cursor,caught.reason)
  if (caught) { cursor=caught; last=tip }
  for (let i=0;i<WALK && last.height<tip.height;i++) {
    const next=await at(last.height+1)
    if (next.parentIndex!==last.index || next.parent!==last.hash) return hold(w.cursor,'BROKEN_ANCESTRY')
    cursor.push(next)
    if (cursor.length>KEEP+1) cursor.splice(1,1)
    last=next
  }
  if (last.index!==tip.index) return hold(cursor,'BACKFILL')
  const observed=tip.height-first.height+1
  if (!success) return {settlement:'failed',observed:0,cursor,reason:'TRANSACTION_ABORTED',lost:true}
  return {settlement:observed>=w.terms.depth?'confirmed':'included',observed,cursor}
}

export function observer(store:ReturnType<typeof observations>,read:Read) {
  return async (payId:string)=>{
    const w=await store.read(payId)
    if (!w) return false
    let result:Evidence
    try {
      const tip=await chainTip(read)
      result=await inspect(read,w,tip)
      const end=await chainTip(read)
      if (end.index!==tip.index) result=hold(w.cursor,'TIP_CHANGED')
    } catch { result=hold(w.cursor,'NODE_UNAVAILABLE') }
    return store.save(w,result)
  }
}
