import test from 'node:test'
import assert from 'node:assert/strict'
import { needsPublish } from '../scripts/npm-release.mjs'

const pkg = {name: '@tollguard-stacks/sdk', integrity: 'sha512-example'}
const version = '0.1.1'
const registry = (latest, integrity) => ({
  'dist-tags': {latest},
  versions: integrity ? {[version]: {dist: {integrity}}} : {}
})

test('release accepts a new version and skips an identical retry', () => {
  assert.equal(needsPublish(pkg, version, null), true)
  assert.equal(needsPublish(pkg, version, registry('0.1.0')), true)
  assert.equal(needsPublish(pkg, version, registry(version, pkg.integrity)), false)
})
test('release stops on conflicting bytes, a newer release or a stale tag', () => {
  assert.throws(() => needsPublish(pkg, version, registry(version, 'sha512-other')), /conflict/)
  assert.throws(() => needsPublish(pkg, version, registry('0.1.10')), /backwards/)
  assert.throws(() => needsPublish(pkg, version, registry('0.1.0', pkg.integrity)), /Check latest/)
})
