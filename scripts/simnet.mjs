import { execFileSync } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import assert from 'node:assert/strict'

const id = '01'.repeat(32)
const input = [id, id, '01'].map(x => '(contract-call? .replay-guard consume 0x' + x + ')').join('\n')
const result = execFileSync('clarinet', ['console'], {
  cwd: 'contracts', encoding: 'utf8', input: input + '\n::quit\n'
})
const responses = stripVTControlCharacters(result).match(/\((?:ok true|err u\d+)\)/g)
console.log('Simnet: initial, replay, short ID', responses)
assert.deepEqual(responses, ['(ok true)', '(err u409)', '(err u400)'])
