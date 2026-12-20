import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { Cl,deserializeTransaction } from '@stacks/transactions'
import { testnet } from '@tollguard/protocol'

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
      cwd,input:commands.join('\n')+'\n',encoding:'utf8',maxBuffer:1024*1024,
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
