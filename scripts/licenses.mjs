import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const roots = JSON.parse(execFileSync('pnpm', ['-r','list','--depth','Infinity','--json'], {
  encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
}))
const uses = {
  '@hono/node-server': 'Servidor HTTP local para pruebas Hono',
  '@x402/core': 'Pruebas de los esquemas y headers x402 v2',
  express: 'Pruebas y adaptador Express',
  hono: 'Pruebas y adaptador Hono',
  typescript: 'Compilación de API y paquetes',
  '@types/node': 'Tipos de Node para la API',
  '@types/express': 'Tipos del adaptador Express'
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
const csv=[['Librería','Versión','Función','Uso o consumidor','Ámbito','Licencia','Uso comercial','Referencia']]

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
  '# Inventario de librerías de Tollguard',
  '',
  'Generado con `pnpm inventory` tras instalar el lockfile. Incluye dependencias npm directas y transitivas de ejecución, desarrollo y pruebas. El ámbito de ejecución incluye los frameworks de los adaptadores. Changesets se ejecuta como herramienta externa de versionado y no forma parte del lockfile. [Descargar CSV](OSS.csv). La función proviene de la descripción del paquete. En las transitivas figura el consumidor inmediato. Se excluyen servicios y herramientas externas como Clarinet, Docker, Node.js y pnpm.',
  '',
  'Uso comercial según la licencia declarada. Conservar licencias y avisos al redistribuir, revisar cambios y NOTICE en Apache y la cláusula de no aval en BSD. Revisar los artefactos finales antes de publicar.',
  '',
  '[MIT](https://opensource.org/license/mit) · [ISC](https://opensource.org/license/isc-license-txt) · [BSD-3-Clause](https://opensource.org/license/bsd-3-clause) · [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) · [Unlicense](https://spdx.org/licenses/Unlicense.html)',
  '',
  '| Paquete y versión | Función | Uso o consumidor | Licencia | Uso comercial |',
  '|---|---|---|---|---|'
]
for (const id of [...rows.keys()].sort()) {
  const { p, parents, prod } = rows.get(id)
  const ok = ['MIT','ISC','BSD-3-Clause','Apache-2.0','Unlicense'].includes(p.license)
  const desc = (p.description || 'Revisar').replaceAll('|','&#124;').replace(/\s+/g,' ')
  lines.push('| ['+id+'](https://www.npmjs.com/package/'+p.name+'/v/'+p.version+') | '+desc+' | '+[...parents].sort().join(', ')+' | '+p.license+' | '+(p.license === 'Unlicense' ? 'Sí' : ok?'Sí, con condiciones':'Revisar')+' |')
  csv.push([p.name,p.version,desc,[...parents].sort().join(', '),p.name.startsWith('@types/')?'Tipos':prod?'Ejecución':'Desarrollo y pruebas',p.license,
    p.license==='Unlicense'?'Sí':ok?'Sí, con condiciones':'Revisar','https://www.npmjs.com/package/'+p.name+'/v/'+p.version])
  if (!ok || !p.description) process.exitCode = 1
}
writeFileSync('docs/OSS.md', lines.join('\n')+'\n')
const escape=value=>'"'+String(value).replace(/^[=+-]/,"'$&").replaceAll('"','""')+'"'
writeFileSync('docs/OSS.csv',csv.map(row=>row.map(escape).join(',')).join('\n')+'\n')
console.log(rows.size, 'paquetes')
