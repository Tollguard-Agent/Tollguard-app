import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

// Keep the previous name in the migration document only.
const title = readFileSync('MIGRATION.md', 'utf8').split('\n')[0]
const previous = /^# From (\S+) to Tollguard$/.exec(title)?.[1]
if (!previous) throw new Error('Revisar el título de MIGRATION.md antes de validar la marca')

const result = spawnSync('git', [
  'grep', '--untracked', '-I', '-i', '-l', '-F', '-e', previous, '--', '.', ':(exclude)MIGRATION.md'
], { stdio: 'inherit' })
if (result.error) throw result.error
if (result.status === 0) throw new Error('Quedan menciones de la marca anterior en los archivos indicados')
if (result.status !== 1) throw new Error('No se pudo verificar el repositorio')
console.log('Tollguard: marca anterior ausente fuera de MIGRATION.md')
