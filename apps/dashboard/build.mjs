import {cpSync, readFileSync, writeFileSync,rmSync} from 'node:fs'
import assert from 'node:assert/strict'

const read=path=>JSON.parse(readFileSync(path,'utf8'))
const version=read('packages/sdk/package.json').version
const rows=[]
let guard,writer
for(const mode of ['strict','standard']) for(const sponsorship of ['byos','managed']){
  const d=read('evidence/m1/m09-'+mode+'-'+sponsorship+'.json')
  const last=d.observations.at(-1)
  const txId=d.txId.replace(/^0x/,'')
  const observed=last.observed??last[1]
  assert.equal(d.network,'testnet')
  assert.equal(d.profile??d.mode,mode)
  assert.equal(d.sponsorship,sponsorship)
  assert.equal(d.txStatus,'success')
  assert.equal(last.settlement??last[0],'confirmed')
  assert.ok(observed>=2 && d.postgres.deliveryRows===1 && (d.postgres.delivery??d.postgres.outcome)==='served')
  for(const id of [txId,d.payId]) assert.match(id,/^[a-f0-9]{64}$/)
  if(mode==='strict'){
    guard??=d.consumption.guard
    writer??=d.consumption.writer
    assert.equal(guard,d.consumption.guard)
    assert.equal(writer,d.consumption.writer)
  }
  rows.push({mode,sponsorship,payId:d.payId,txId,observed,required:2,amount:d.sats,block:d.block,
    fee:d.feeMicroSTX,utc:d.utc,network:'stacks:2147483648',settlement:'confirmed',delivery:'served'})
}
assert.equal(new Set(rows.map(r=>r.txId)).size,4)
const dir='apps/dashboard/dist'
rmSync(dir,{recursive:true,force:true})
cpSync('apps/dashboard/public',dir,{recursive:true})
writeFileSync(dir+'/demo.json',JSON.stringify({version,rows,guard,writer}))

// Self-contained public demo. Never embed inputs from a connected agent.
import {mkdirSync} from 'node:fs'
mkdirSync('.cache',{recursive:true})
const css=readFileSync(dir+'/style.css','utf8')
const js=readFileSync(dir+'/app.js','utf8')
  .replace("await (await fetch('./demo.json')).json()",()=>readFileSync(dir+'/demo.json','utf8').replaceAll('<','\\u003c'))
const standalone=readFileSync(dir+'/index.html','utf8')
  .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+css+'</style>')
  .replace('<script type="module" src="app.js"></script>',()=>'<script type="module">'+js+'</script>')
writeFileSync('.cache/tollguard-m1.html',standalone)
