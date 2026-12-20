// Public GETs only. Deliberately separate from the offline CI suite.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { testnet } from '../dist/index.js'

const get = path => JSON.parse(execFileSync('curl', ['--max-time','20','-fsS',
  'https://api.testnet.hiro.so/v2/' + path], {encoding:'utf8'}))
const info = get('info')
assert.equal(info.network_id, testnet.chainId)
const {source, publish_height} = get('contracts/source/' + testnet.token.replace('.', '/'))
assert.equal(hash('sha256', source), testnet.sourceSha256)
assert.ok(source.includes('(define-fungible-token ' + testnet.asset + ')'))
assert.ok(source.includes('(define-public (transfer (amount uint) (sender principal) (recipient principal) (memo (optional (buff 34))))'))
console.log(JSON.stringify({utc:new Date().toISOString(), tip:info.stacks_tip_height, publish_height, ...testnet}))
