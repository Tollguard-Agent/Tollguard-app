import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { hash } from 'node:crypto'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = path => readFileSync(path, 'utf8')
const json = path => JSON.parse(read(path))
const names = ['protocol', 'sdk', 'express', 'hono']
const registry = 'https://registry.npmjs.org'
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function candidate(version) {
  assert.match(version, stable)
  assert.deepEqual(readdirSync('.changeset').filter(f => f.endsWith('.md') && f !== 'README.md'), [],
    'Apply pending changesets before release')
  const dir = resolve('.cache/release', version)
  const manifest = json(dir + '/manifest.json')
  assert.equal(manifest.version, version)
  assert.equal(manifest.lockSha256, hash('sha256', read('pnpm-lock.yaml')))
  assert.deepEqual(manifest.packages.map(p => p.name), names.map(n => '@tollguard-stacks/' + n))
  const packages = manifest.packages.map(({name, filename, sha256}, i) => {
    const folder = 'packages/' + names[i]
    const pkg = json(folder + '/package.json')
    assert.equal(pkg.name, name)
    assert.equal(pkg.version, version)
    assert.equal(filename, 'tollguard-stacks-' + names[i] + '-' + version + '.tgz')
    const file = dir + '/' + filename
    const data = readFileSync(file)
    assert.equal(hash('sha256', data), sha256, filename)
    const packed = JSON.parse(execFileSync('tar', ['-xOzf', file, 'package/package.json']))
    assert.equal(packed.name, name)
    assert.equal(packed.version, version)
    assert.equal(packed.publishConfig.access, 'public')
    assert.equal(packed.repository.url, 'git+https://github.com/Tollguard-Agent/Tollguard-app.git')
    assert.equal(packed.repository.directory, folder)
    const [, heading, ...content] = read(folder + '/CHANGELOG.md').split(/^## (.+)$/m)
    assert.equal(heading, version)
    const notes = content[0].trim()
    assert.ok(notes)
    return {name, file, notes, integrity: 'sha512-' + hash('sha512', data, 'base64')}
  })
  return {dir, packages}
}

// A retry may skip an immutable version only when the registry has these exact bytes.
export function needsPublish(pkg, version, metadata) {
  if (metadata === null) return true
  const latest = metadata['dist-tags']?.latest
  if (latest) {
    assert.match(latest, stable)
    const target = version.split('.').map(Number)
    const diff = latest.split('.').map((v,i) => Number(v) - target[i]).find(n => n !== 0)
    assert.ok(!diff || diff < 0, 'Refusing to move latest backwards for ' + pkg.name)
  }
  const existing = metadata.versions?.[version]
  if (!existing) return true
  assert.equal(existing.dist.integrity, pkg.integrity, 'Registry conflict for ' + pkg.name)
  assert.equal(latest, version, 'Check latest for ' + pkg.name)
  return false
}

async function pending(packages, version) {
  const checks = await Promise.all(packages.map(async pkg => {
    const response = await fetch(registry + '/' + pkg.name.replace('/', '%2f'), {
      redirect: 'error', signal: AbortSignal.timeout(15000)
    })
    if (response.status === 404) return true
    assert.ok(response.ok, 'Registry HTTP ' + response.status)
    const metadata = await response.json()
    assert.equal(metadata.name, pkg.name)
    return needsPublish(pkg, version, metadata)
  }))
  return packages.filter((_, i) => checks[i])
}

async function run(mode, version = json('packages/sdk/package.json').version) {
  assert.ok(['preview', 'publish', 'verify'].includes(mode))
  const {dir, packages} = candidate(version)
  if (mode === 'verify') {
    assert.deepEqual(await pending(packages, version), [], 'Registry propagation pending')
    return
  }
  if (mode === 'preview') {
    const notes = packages.map(({name, notes}) =>
      '## [' + name + '@' + version + '](https://www.npmjs.com/package/' + name + '/v/' + version + ')\n\n' + notes
    ).join('\n\n')
    writeFileSync(dir + '/RELEASE.md', notes + '\n')
  } else {
    assert.equal(process.env.GITHUB_REF, 'refs/heads/main')
    assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch')
    assert.equal(process.env.CONFIRM_RELEASE, 'publish-v' + version)
    assert.ok(process.env.ACTIONS_ID_TOKEN_REQUEST_URL && process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)
    assert.ok(!process.env.NODE_AUTH_TOKEN && !process.env.NPM_TOKEN)
  }
  const plan = mode === 'preview' ? packages : await pending(packages, version)
  for (const {file} of plan) {
    execFileSync('npm', ['publish', file, '--registry=' + registry, '--access=public',
      '--ignore-scripts', '--tag=latest', ...(mode === 'preview' ? ['--dry-run'] : ['--provenance'])],
    {stdio: 'inherit'})
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await run(...process.argv.slice(2))
}
