import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {catchUp,observer} from '../apps/worker/dist/observer.js'
import {testnet} from '../packages/protocol/dist/index.js'

// The cloud only observes the active purchase, so a closed one falls behind the tip. These
// cases pin how one observation catches up once the cursor has already verified the depth.
const digest=(kind,n,fork='')=>'0x'+createHash('sha256').update(kind+fork+':'+n).digest('hex')
const internal=(n,fork='')=>({height:n,hash:digest('b',n,fork),index:digest('i',n,fork),
  parent:digest('b',n-1),parentIndex:digest('i',n-1)})
const listed=n=>({height:n,canonical:true,block_time:Math.floor(Date.now()/1000),hash:digest('b',n),
  index_block_hash:digest('i',n),parent_block_hash:digest('b',n-1),parent_index_block_hash:digest('i',n-1)})

// Hiro's /extended/v2/blocks pages: newest first, at most 30 per page. `ahead` may depend on the
// page offset, to model a tip that moves between the parallel reads; `page` edits a whole page.
function node(tip,{edit=b=>b,ahead=0,page=results=>results}={}){
  const calls=[]
  const read=async path=>{
    calls.push(path)
    const match=/^\/extended\/v2\/blocks\?limit=(\d+)&offset=(\d+)$/.exec(path)
    if(!match)throw Error('UNEXPECTED_PATH '+path)
    const [limit,offset]=[Number(match[1]),Number(match[2])]
    assert.ok(limit>=1&&limit<=30,'Hiro refuses pages above 30')
    const top=tip+(typeof ahead==='function'?ahead(offset):ahead)-offset
    return {limit,offset,results:page(Array.from({length:limit},(_,i)=>edit(listed(top-i))),offset)}
  }
  return {read,calls}
}

// The rules tg_observe enforces on a saved cursor (migrations/20261220220000_transactional_writes.sql).
function assertSavable(cursor,tip){
  const n=tip.height-cursor[0].height+1
  assert.equal(cursor.length,Math.min(65,n))
  assert.equal(cursor.at(-1).height-cursor[0].height+1,n)
  assert.equal(cursor.at(-1).index,tip.index)
  for(let i=2;i<cursor.length;i++){
    assert.equal(cursor[i].parentIndex,cursor[i-1].index)
    assert.equal(cursor[i].height,cursor[i-1].height+1)
  }
}

test('a delivered purchase 29,277 blocks behind is re-verified in one observation',async()=>{
  const inclusion=1386409,tip=internal(1415686)
  const {read,calls}=node(tip.height)
  const cursor=await catchUp(read,[internal(inclusion),internal(inclusion+1)],tip,2)
  assert.ok(Array.isArray(cursor))
  assert.deepEqual(cursor[0],internal(inclusion))
  assert.equal(cursor[1].height,tip.height-63)
  assertSavable(cursor,tip)
  assert.equal(calls.length,3,'64 blocks in three pages, not one request per block')
})

test('a gap that fits the cursor is verified link by link from the stored cursor',async()=>{
  const tip=internal(131)
  const cursor=await catchUp(node(131).read,[internal(100),internal(101)],tip,2)
  assert.equal(cursor.length,32)
  assert.equal(cursor[2].parentIndex,internal(101).index)
  assertSavable(cursor,tip)
})

test('a cursor of 65 blocks keeps its inclusion and the newest 64 descendants',async()=>{
  const stored=[internal(100),...Array.from({length:64},(_,i)=>internal(137+i))]
  const tip=internal(230)
  const cursor=await catchUp(node(230).read,stored,tip,2)
  assert.deepEqual(cursor[0],internal(100))
  assert.equal(cursor[1].height,167)
  assertSavable(cursor,tip)
})

test('a first observation, an unverified depth or a gap of 12 blocks still walks',async()=>{
  const {read,calls}=node(200)
  assert.equal(await catchUp(read,[internal(100)],internal(200),1),undefined,'depth 1 needs a linked block first')
  assert.equal(await catchUp(read,[internal(100)],internal(114),2),undefined)
  assert.equal(await catchUp(read,[internal(100),internal(101)],internal(113),2),undefined)
  assert.equal(await catchUp(read,[internal(100),internal(101)],internal(200),300),undefined)
  assert.equal(await catchUp(read,[],internal(200),2),undefined)
  assert.equal(calls.length,0)
  assert.ok(Array.isArray(await catchUp(node(114).read,[internal(100),internal(101)],internal(114),2)))
})

test('up to 64 blocks the pages must attach to the stored cursor; past 64 only the newest are read',async()=>{
  const stored=[internal(100),internal(101)]
  const edit=b=>b.height===102?{...b,parent_index_block_hash:digest('i',101,'fork')}:b
  assert.deepEqual(await catchUp(node(165,{edit}).read,stored,internal(165),2),{reason:'BROKEN_ANCESTRY'})
  const tip=internal(166),cursor=await catchUp(node(166,{edit}).read,stored,tip,2)
  assert.equal(cursor[1].height,103)
  assertSavable(cursor,tip)
})

test('a broken parent link inside the pages is never confirmed',async()=>{
  const {read}=node(5000,{edit:b=>b.height===4990?{...b,parent_index_block_hash:digest('i',4989,'fork')}:b})
  assert.deepEqual(await catchUp(read,[internal(100),internal(101)],internal(5000),2),{reason:'BROKEN_ANCESTRY'})
})

test('pages that do not attach to the stored cursor are never confirmed',async()=>{
  const {read}=node(131,{edit:b=>b.height===102?{...b,parent_index_block_hash:digest('i',101,'fork')}:b})
  assert.deepEqual(await catchUp(read,[internal(100),internal(101)],internal(131),2),{reason:'BROKEN_ANCESTRY'})
})

test('a tip that moves while the pages are read holds the payment',async()=>{
  const {read}=node(5000,{ahead:1})
  assert.deepEqual(await catchUp(read,[internal(100),internal(101)],internal(5000),2),{reason:'TIP_CHANGED'})
})

test('a tip replaced at the same height while the pages are read holds the payment',async()=>{
  const {read}=node(5000)
  assert.deepEqual(await catchUp(read,[internal(100),internal(101)],internal(5000,'fork'),2),{reason:'TIP_CHANGED'})
})

test('pages that miss a height hold the payment instead of guessing',async()=>{
  const stored=[internal(100),internal(101)],tip=internal(5000)
  const shifted=node(5000,{ahead:offset=>offset>0?1:0})
  assert.deepEqual(await catchUp(shifted.read,stored,tip,2),{reason:'TIP_CHANGED'})
  const short=node(5000,{page:(results,offset)=>offset===30?results.slice(0,10):results})
  assert.deepEqual(await catchUp(short.read,stored,tip,2),{reason:'TIP_CHANGED'})
})

test('a non-canonical block or a refused page rejects the catch-up',async()=>{
  const stored=[internal(100),internal(101)],tip=internal(5000)
  const forked=node(5000,{edit:b=>b.height===4970?{...b,canonical:false}:b})
  await assert.rejects(catchUp(forked.read,stored,tip,2),/INVALID_BLOCK/)
  const refused=node(5000,{page:(results,offset)=>{if(offset===60)throw Error('NODE_UNAVAILABLE');return results}})
  await assert.rejects(catchUp(refused.read,stored,tip,2),/NODE_UNAVAILABLE/)
})

test('a forked inclusion block is still reported as a reorg, never confirmed',async()=>{
  const txId='a'.repeat(64),tip=listed(5000)
  const read=async path=>{
    if(path==='/v2/info')return {network_id:testnet.chainId,stacks_tip_height:5000,stacks_tip:tip.hash.slice(2)}
    if(path==='/extended/v2/blocks/5000')return tip
    if(path==='/extended/v2/blocks/100')return listed(100)
    if(path==='/extended/v1/tx/0x'+txId)return {tx_id:'0x'+txId,tx_status:'success',canonical:true,
      microblock_canonical:true,is_unanchored:false,block_height:100,block_hash:digest('b',100)}
    throw Error('UNEXPECTED_PATH '+path)
  }
  const saved=[]
  const watch={terms:{depth:2,payId:'b'.repeat(64)},txId,cursor:[internal(100,'fork'),internal(101,'fork')]}
  const store={read:async()=>watch,save:async(_,e)=>{saved.push(e);return true}}
  assert.equal(await observer(store,read)('b'.repeat(64)),true)
  assert.equal(saved[0].settlement,'reconciling')
  assert.equal(saved[0].reason,'REORG')
  assert.equal(saved[0].lost,true)
})
