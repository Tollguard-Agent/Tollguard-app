import { Cl } from '@stacks/transactions'
import { execFileSync } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import assert from 'node:assert/strict'
import { quoteTuple, commitment } from '../dist/index.js'
import { quote } from './fixture.mjs'

for (const mode of ['standard', 'strict']) {
  const q = quote(mode)
  const cv = quoteTuple(q)
  const value = '(unwrap-panic (to-consensus-buff? ' + Cl.stringify(cv) + '))'
  const input = value + '\n(sha256 ' + value + ')\n::quit\n'
  const output = stripVTControlCharacters(execFileSync('clarinet', ['console','-d'], {
    env:{...process.env,TERM:'dumb'},cwd: new URL('../../../contracts/', import.meta.url), input, encoding: 'utf8',
  }))
  const lines = output.split('\n').map(l => l.trim().replace(/^>> /, ""))
  for (const expected of [Cl.serialize(cv), commitment(q)]) {
    assert.ok(lines.includes('0x' + expected), lines.filter(l=>l.includes("0x")||l.includes("error")).map(l=>l.slice(0,100)).join("\n"))
  }
  console.log(mode, 'Clarity = TypeScript', Cl.serialize(cv).length / 2, 'bytes, Q', commitment(q))
}
