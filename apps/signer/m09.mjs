// Local testnet preparation. No signing, broadcasting or database writes.
import { hash, randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getAddressFromPrivateKey, privateKeyToPublic, randomPrivateKey, validateStacksAddress } from '@stacks/transactions'
import { testnetNode } from '@tollguard/sponsorship'

export const root = fileURLToPath(new URL('../../.secrets', import.meta.url))
const fixtures = readFileSync(new URL('../../contracts/simnet.json', import.meta.url), 'utf8')
const local = ['payer','payee','managed','issuer','deployer']
const council = ['council1','council2','council3','guardian']
const external = [...council,'byos']
const modes = ['managed','byos']
const randomId = () => randomBytes(32).toString('hex')
const address = key => getAddressFromPrivateKey(key,'testnet')
const issuerId = key => hash('sha256',Buffer.from(privateKeyToPublic(key),'hex'))

export function check(path,dir=false) {
  const stat = lstatSync(path)
  if (stat.uid !== process.getuid() || (stat.mode & 0o777) !== (dir ? 0o700 : 0o600) ||
      (dir ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) throw Error('UNSAFE_STORAGE')
}
export function create(path) {
  mkdirSync(path,{mode:0o700})
  check(path,true)
}
export function write(dir,name,value) {
  writeFileSync(join(dir,name),value+'\n',{flag:'wx',mode:0o600})
}
export function read(dir,name) {
  const path = join(dir,name)
  check(path)
  return readFileSync(path,'utf8').trim()
}

export function initialize(base,role='operator') {
  if (role !== 'operator' && !external.includes(role)) throw Error('INVALID_ROLE')
  if (!lstatSync(base,{throwIfNoEntry:false})) create(base)
  check(base,true)
  // One custody domain per installation. Never resume a partial initialization.
  const dir = join(base,'m09')
  create(dir)
  const addresses = {}
  let issuerKeyId
  for (const name of role === 'operator' ? local : [role]) {
    const key = randomPrivateKey()
    write(dir,name+'.key',key)
    addresses[name] = address(key)
    if (name === 'issuer') issuerKeyId = issuerId(key)
    if (modes.includes(name)) write(dir,name+'-journal.key',randomId())
  }
  const plan = {network:'testnet',addresses}
  if (role === 'operator') {
    for (const name of external) addresses[name] = null
    Object.assign(plan,{issuerKeyId,operatorId:randomId(),merchantId:randomId(),
      delegations:{managed:randomId(),byos:randomId()}})
  }
  write(dir,'plan.json',JSON.stringify(plan,null,2))
  return plan
}

export function inspect(base) {
  check(base,true)
  const dir = join(base,'m09')
  check(dir,true)
  const plan = JSON.parse(read(dir,'plan.json'))
  const {network,addresses,operatorId,merchantId,delegations,issuerKeyId} = plan
  const ids = [operatorId,merchantId,delegations?.managed,delegations?.byos]
  if (network !== 'testnet' || new Set(ids).size !== ids.length ||
      ids.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))) throw Error('INVALID_PLAN')
  const seen = new Set()
  for (const role of [...local,...external]) {
    const value = addresses[role]
    if (external.includes(role) && value === null) continue
    if (typeof value !== 'string' || !/^ST[0-9A-HJKMNP-TV-Z]{26,39}$/.test(value) || !validateStacksAddress(value) ||
        fixtures.includes(value) || value === 'ST000000000000000000002AMW42H' || seen.has(value))
      throw Error('INVALID_OR_REUSED_ADDRESS')
    seen.add(value)
    if (local.includes(role)) {
      const key = read(dir,role+'.key')
      if (address(key) !== value || (role === 'issuer' && issuerId(key) !== issuerKeyId))
        throw Error('WALLET_MISMATCH')
    }
  }
  if (!/^[a-f0-9]{64}$/.test(read(dir,'managed-journal.key'))) throw Error('INVALID_JOURNAL_KEY')
  return plan
}

// Calculation only. All daily dimensions constrain the same sponsor spend.
export function preview(plan,sats='0',fee='0') {
  const {operatorId,merchantId,delegations,addresses} = plan
  if (![sats,fee].every(n => typeof n === 'string' && /^(0|[1-9][0-9]{0,18})$/.test(n)) ||
      (fee === '0') !== (sats === '0') || BigInt(fee)*4n > 2n**64n-1n) throw Error('INVALID_BUDGET')
  const daily = String(BigInt(fee)*2n)
  const total = String(BigInt(fee)*4n)
  const routes = modes.map(mode => ({mode,sponsor:addresses[mode],delegation_id:delegations[mode],
    max_fee:fee,enabled:false}))
  const limits = [{kind:'merchant',subject:operatorId+':'+merchantId,daily:total}]
  for (const route of routes) {
    if (route.sponsor) limits.push({kind:'wallet',subject:route.sponsor,daily})
    limits.push({kind:'delegation',subject:operatorId+':'+route.delegation_id,daily})
  }
  return {network:'testnet',broadcast:false,effectiveMicroSTX:'0',deploymentMicroSTX:'0',adminMicroSTX:'0',
    pendingAddresses:external.filter(role => !addresses[role]),
    simulation:{payments:['standard','strict'].flatMap(mode => modes.map(sponsor => ({mode,sponsor,sats}))),
      payerSats:String(BigInt(sats)*4n),feesMicroSTX:total,perSponsorMicroSTX:daily,routes,limits}}
}

export async function balances(plan,scenario,node) {
  const result = {}
  for (const role of ['payer',...modes]) {
    const principal = plan.addresses[role]
    if (!principal) continue
    const payer = role === 'payer'
    const state = await (payer ? node.payer(principal) : node.sponsor(principal))
    const target = BigInt(payer ? scenario.payerSats : scenario.perSponsorMicroSTX)
    result[role] = {unit:payer?'sats':'microSTX',available:String(state.available),
      shortfall:target ? String(target > state.available ? target-state.available : 0n) : null,
      nonce:String(state.nonce),busy:state.busy}
  }
  return result
}

if (import.meta.main) {
  try {
    const [cmd,...args] = process.argv.slice(2)
    if ((cmd === 'init' && !args.length) || (cmd === 'wallet' && args.length === 1 && external.includes(args[0]))) {
      console.log(JSON.stringify(initialize(root,args[0]),null,2))
    } else if (['status','online'].includes(cmd) && [0,2].includes(args.length)) {
      const plan = inspect(root)
      const report = preview(plan,...args)
      if (cmd === 'online') report.balances = await balances(plan,report.simulation,
        testnetNode('https://api.testnet.hiro.so',false))
      console.log(JSON.stringify(report,null,2))
    } else throw Error('INVALID_ARGUMENTS')
  } catch (error) {
    // Never echo input, filesystem contents or raw provider errors.
    console.error(error.code === 'EEXIST' ? 'M09_ALREADY_EXISTS' :
      error.code === 'ENOENT' ? 'M09_MISSING_FILE' :
      /^[A-Z_]+$/.test(error.message) ? error.message : 'M09_CHECK_FAILED')
    process.exitCode = 1
  }
}
