import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { Cl,deserializeTransaction } from '@stacks/transactions'
import { testnet } from '@tollguard-stacks/protocol'

const local=JSON.parse(readFileSync('contracts/simnet.json','utf8'))
export const guard=local.guard

// Execute the two arguments from the actual sponsor-signed transaction.
// As in M07, only the isolated project substitutes the Simnet sponsor context.
export function executeStrict(q,bytes) {
  const cwd=mkdtempSync(join(tmpdir(),'tg-strict-'))
  try {
    for (const name of ['Clarinet.toml','settings/Devnet.toml','deployments/default.simnet-plan.yaml',
      'fixtures/sbtc-token.clar','contracts']) cpSync('contracts/'+name,join(cwd,name),{recursive:true})
    function configure(name,from,to) {
      const file=join(cwd,'contracts',name+'.clar')
      const source=readFileSync(file,'utf8')
      assert.ok(source.includes(from))
      writeFileSync(file,source.replace(from,to))
    }
    configure('replay-guard',local.operator,q.operatorId)
    const s=q.settlement
    assert.equal(s.guard,guard)
    assert.equal(s.contract,local.writers[s.version-1].contract)
    configure('settlement-v'+s.version,'tx-sponsor?',"(some '"+q.sponsor+")")
    const {payload}=deserializeTransaction(bytes)
    const [terms,proof]=payload.functionArgs
    const schedule=`(contract-call? '${guard} schedule u0 '${s.contract} u${s.generation} 0x${s.issuerKeyId} u20 u200)`
    const settle=`(contract-call? '${s.contract} settle ${Cl.stringify(terms)} ${Cl.stringify(proof)})`
    const key=`{operator: 0x${q.operatorId}, merchant: 0x${q.merchantId}, pay: 0x${q.payId}}`
    const [a,b]=local.administration.council
    const commands=[
      '::set_tx_sender '+a,schedule,'::set_tx_sender '+b,schedule,
      '::advance_stacks_chain_tip 98','stacks-block-height','::set_tx_sender '+q.payer,
      `(contract-call? '${testnet.token} fund '${q.payer})`,settle,settle,
      `(contract-call? '${testnet.token} balance '${q.payer})`,
      `(contract-call? '${testnet.token} balance '${q.payee})`,
      `(unwrap-panic (to-consensus-buff? {key: ${key}, consumption: (unwrap-panic (contract-call? '${guard} get-consumption ${key}))}))`,
    ]
    const output=stripVTControlCharacters(execFileSync('clarinet',['console','-d'],{
      env:{...process.env,TERM:'dumb'},cwd,input:commands.join('\n')+'\n',encoding:'utf8',maxBuffer:1024*1024,
    }))
    const lines=output.split('>> ').slice(1).map(s=>s.trim().split('\n').at(-1))
    assert.equal(lines[1],'(ok false)')
    assert.equal(lines[3],'(ok true)')
    assert.equal(lines[5],'u100')
    assert.equal(lines[8],'(ok true)')
    assert.equal(lines[9],'(err u409)')
    assert.equal(lines[10],'u'+(50000n-BigInt(q.amount)))
    assert.equal(lines[11],'u'+q.amount)
    assert.match(lines[12],/^0x[a-f0-9]+$/)
    return lines[12]
  } finally { rmSync(cwd,{recursive:true,force:true}) }
}

// A single G1 instance sees the original payment, the new operator's payment
// and a second merchant still using V1. Only the sponsor context is emulated.
export function sharedGuard(first,next,peer) {
  const cwd=mkdtempSync(join(tmpdir(),'tg-shared-'))
  try {
    for (const file of ['Clarinet.toml','settings/Devnet.toml','deployments/default.simnet-plan.yaml',
      'fixtures/sbtc-token.clar','contracts']) cpSync('contracts/'+file,join(cwd,file),{recursive:true})
    const change=(name,from,to)=>{
      const file=join(cwd,'contracts',name+'.clar')
      const src=readFileSync(file,'utf8')
      assert.ok(src.includes(from))
      writeFileSync(file,src.replace(from,to))
    }
    change('replay-guard',local.operator,first.q.operatorId)
    change('settlement-v1','tx-sponsor?',"(some (if (is-eq tx-sender '"+first.q.payer+") '"+first.q.sponsor+" '"+peer.q.sponsor+"))")
    change('settlement-v2','tx-sponsor?',"(some '"+next.q.sponsor+")")
    const commands=[],checks=[]
    const add=(cmd,expected)=>{commands.push(cmd);checks.push(expected)}
    for(const [rev,{q}] of [first,next].entries()){
      const s=q.settlement
      const vote=`(contract-call? '${guard} schedule u${rev} '${s.contract} u${s.generation} 0x${s.issuerKeyId} u20 u200)`
      for(const [i,member] of local.administration.council.slice(0,2).entries()){
        add('::set_tx_sender '+member)
        add(vote,i?'(ok true)':'(ok false)')
      }
    }
    add('::advance_stacks_chain_tip 98')
    add('stacks-block-height','u100')
    const settle=({q,bytes})=>{
      const args=deserializeTransaction(bytes).payload.functionArgs.map(x=>Cl.stringify(x))
      return `(contract-call? '${q.settlement.contract} settle ${args.join(' ')})`
    }
    for(const payment of [first,next,peer]){
      const {q}=payment
      add('::set_tx_sender '+q.payer)
      add(`(contract-call? '${testnet.token} fund '${q.payer})`)
      add(settle(payment),'(ok true)')
    }
    add('::set_tx_sender '+first.q.payer)
    add(settle(first),'(err u409)')
    add(`(contract-call? '${testnet.token} balance '${first.q.payee})`,'u375')
    const raw=execFileSync('clarinet',['console','-d'],{env:{...process.env,TERM:'dumb'},cwd,input:commands.join('\n')+'\n',encoding:'utf8'})
    const results=stripVTControlCharacters(raw).split('>> ').slice(1).map(s=>s.trim().split('\n').at(-1))
    checks.forEach((expected,i)=>{if(expected) assert.equal(results[i],expected,'Simnet command '+i)})
  } finally {rmSync(cwd,{recursive:true,force:true})}
}
