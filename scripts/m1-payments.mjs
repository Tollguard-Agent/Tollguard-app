// Public records only. No wallet, environment credentials, payment or claim.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
const root=new URL('../evidence/',import.meta.url)
const read=path=>JSON.parse(readFileSync(new URL(path,root),'utf8'))
const files=['m1/m09-standard-managed','m1/m09-standard-byos','m1/m09-strict-managed',
  'm1/m09-strict-byos','m1/m09-edge-standard-managed','m1/demo-agent-pass',
  'm13/agent-pass','m14/cloud-purchase','m14/lucas-0.1.2','m14/lucas-0.1.3-2026-12-21','m14/lucas-0.1.3']
const asset='SN3VMHXEN64ZZF71JQ5VESXDWTR301XTTXGF4J8F1.sbtc-token::sbtc-token'
const payments=[]
for(const id of files){
  const file=id+'.json', d=read(file)
  const txId=d.txId.replace(/^0x/,'')
  const row={file,mode:d.mode??d.profile,sponsorship:d.sponsorship,payId:d.payId,txId,
    blockHeight:d.blockHeight??d.block??d.canonicalBlocks[0].height,
    amountSats:String(d.amountSats??d.sats),feeMicroSTX:String(d.feeMicroSTX??d.feeMicroStx)}
  for(const key of ['payId','txId']){
    assert.match(row[key],/^[a-f0-9]{64}$/)
    assert.ok(!payments.some(p=>p[key]===row[key]),'duplicate '+key)
  }
  assert.equal(row.amountSats,'125')
  assert.ok(Number.isSafeInteger(row.blockHeight)&&row.blockHeight>0)
  assert.ok(Number(row.feeMicroSTX)>0 && Number(row.feeMicroSTX)<=10000)
  assert.ok(['managed','byos'].includes(row.sponsorship)&&['standard','strict'].includes(row.mode))
  payments.push(row)
  if(process.argv.includes('--hiro')){
    const r=await fetch('https://api.testnet.hiro.so/extended/v1/tx/0x'+txId,{signal:AbortSignal.timeout(20000)})
    assert.equal(r.status,200,file+' HTTP '+r.status)
    const tx=await r.json()
    assert.equal(tx.tx_id,'0x'+txId)
    assert.equal(tx.canonical,true)
    assert.equal(tx.tx_status,'success')
    assert.equal(tx.block_height,row.blockHeight)
    assert.equal(tx.fee_rate,row.feeMicroSTX)
    assert.equal(tx.sponsored,true)
    if(d.payer) assert.equal(tx.sender_address,d.payer)
    if(d.sponsor) assert.equal(tx.sponsor_address,d.sponsor)
    const transfers=tx.events.filter(e=>e.asset?.asset_event_type==='transfer' && e.asset.asset_id===asset)
    assert.equal(transfers.length,1)
    const {sender,recipient,amount}=transfers[0].asset
    assert.equal(sender,tx.sender_address)
    if(d.payee) assert.equal(recipient,d.payee)
    assert.equal(amount,row.amountSats)
    console.log(file,txId,'OK')
    await sleep(1100)
  }
}
const manifest={network:'stacks:2147483648',asset,payments}
const path='m1/payments.json'
if(process.argv.includes('--write')) writeFileSync(new URL(path,root),JSON.stringify(manifest,null,2)+'\n')
else assert.deepEqual(read(path),manifest)
console.log(payments.length,'unique payments')
