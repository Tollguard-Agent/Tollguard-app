import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const roots = JSON.parse(execFileSync('pnpm', ['-r','list','--depth','Infinity','--json'], {
  encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
}))
const uses = {
  '@hono/node-server': 'local HTTP server for the Hono tests',
  '@x402/core': 'tests of the x402 v2 schemas and headers',
  express: 'tests and Express adapter',
  hono: 'tests and Hono adapter',
  typescript: 'build of the API and the packages',
  '@types/node': 'Node type definitions for the API',
  '@types/express': 'type definitions for the Express adapter'
}
const rows = new Map()
const runtime = new Set()
function collect(node) {
  for (const dep of Object.values({...node.dependencies,...node.optionalDependencies})) {
    if (dep.version.startsWith('link:') || runtime.has(dep.path)) continue
    runtime.add(dep.path)
    collect(dep)
  }
}
for(const root of roots) if(root.name!=='tollguard') collect(root)
const csv=[['Package','Version','Description','Used by','Scope','License','Commercial use','Reference']]

function visit(node, parent) {
  for (const entry of Object.values({ ...node.dependencies, ...node.devDependencies, ...node.optionalDependencies })) {
    if (entry.version.startsWith('link:')) continue
    const p = JSON.parse(readFileSync(entry.path + '/package.json', 'utf8'))
    const id = p.name + '@' + p.version
    if (!rows.has(id)) rows.set(id, { p, parents: new Set(), prod:false })
    const row = rows.get(id)
    row.prod ||= runtime.has(entry.path)
    row.parents.add(parent === 'tollguard' ? uses[p.name] ?? parent : parent)
    visit(entry, p.name)
  }
}
for (const root of roots) visit(root, root.name)
const lines = [
  '# Tollguard library inventory',
  '',
  'Generated with `pnpm inventory` after installing the lockfile. It includes direct and transitive npm dependencies for runtime, development and tests. The runtime scope includes the frameworks of the adapters. Changesets runs as an external versioning tool and is not part of the lockfile. [Download the CSV](OSS.csv). The description comes from the package itself. Transitive packages show their immediate consumer. External services and tools such as Clarinet, Docker, Node.js and pnpm are excluded.',
  '',
  'Commercial use according to the declared license. Keep licenses and notices when redistributing, and review changes and NOTICE for Apache and the non-endorsement clause for BSD. Review the final artifacts before publishing.',
  '',
  '[MIT](https://opensource.org/license/mit) · [ISC](https://opensource.org/license/isc-license-txt) · [BSD-3-Clause](https://opensource.org/license/bsd-3-clause) · [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) · [Unlicense](https://spdx.org/licenses/Unlicense.html)',
  '',
  '| Package and version | Description | Used by | License | Commercial use |',
  '|---|---|---|---|---|'
]
for (const id of [...rows.keys()].sort()) {
  const { p, parents, prod } = rows.get(id)
  const ok = ['MIT','ISC','BSD-3-Clause','Apache-2.0','Unlicense'].includes(p.license)
  const desc = (p.description || 'Review').replaceAll('|','&#124;').replace(/\s+/g,' ')
  lines.push('| ['+id+'](https://www.npmjs.com/package/'+p.name+'/v/'+p.version+') | '+desc+' | '+[...parents].sort().join(', ')+' | '+p.license+' | '+(p.license === 'Unlicense' ? 'Yes' : ok?'Yes, under the license terms':'Review')+' |')
  csv.push([p.name,p.version,desc,[...parents].sort().join(', '),p.name.startsWith('@types/')?'Type definitions':prod?'Runtime':'Development and tests',p.license,
    p.license==='Unlicense'?'Yes':ok?'Yes, under the license terms':'Review','https://www.npmjs.com/package/'+p.name+'/v/'+p.version])
  if (!ok || !p.description) process.exitCode = 1
}
writeFileSync('docs/OSS.md', lines.join('\n')+'\n')
const escape=value=>'"'+String(value).replace(/^[=+-]/,"'$&").replaceAll('"','""')+'"'
writeFileSync('docs/OSS.csv',csv.map(row=>row.map(escape).join(',')).join('\n')+'\n')
console.log(rows.size, 'packages')
