// Local, authenticated rehearsal only. Never accept arbitrary npm flags.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { candidate } from './npm-release.mjs'

const registry = 'https://registry.npmjs.org'
const npm = (...args) => execFileSync('npm', [...args, '--registry=' + registry], {
  encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe']
}).trim()

const { packages } = candidate('0.1.0')
const user = npm('whoami')
const members = JSON.parse(npm('org', 'ls', 'tollguard-stacks', user, '--json'))
assert.equal(members[user], 'owner', 'Expected an authenticated owner of @tollguard-stacks')
const {tfa, email_verified} = JSON.parse(npm('profile', 'get', 'tfa', '--json'))
assert.equal(email_verified, true, 'Verify the npm email address')
assert.equal(tfa?.mode, 'auth-and-writes', 'Check npm two-factor protection for writes')
const scopedRegistry = npm('config', 'get', '@tollguard-stacks:registry')
assert.ok(['undefined', registry, registry + '/'].includes(scopedRegistry), 'Unexpected scoped registry')
console.log('Verified npm owner and 2FA:', user)
for (const {name} of packages) {
  const response = await fetch(registry + '/' + name.replace('/', '%2f'), {
    redirect: 'error', signal: AbortSignal.timeout(15000)
  })
  await response.body?.cancel()
  assert.equal(response.status, 404, 'Check existing package or registry error for ' + name)
}
for (const {file, name, integrity} of packages) {
  const output = JSON.parse(npm('publish', file, '--dry-run', '--ignore-scripts',
    '--access=public', '--tag=latest', '--json'))
  const result = output[name] ?? output
  assert.equal(result.name, name)
  assert.equal(result.version, '0.1.0')
  assert.equal(result.integrity, integrity)
  console.log('Dry run verified:', name, result.version)
}
