import postgres from 'postgres'
import {readFileSync} from 'node:fs'

type Role='app'|'worker'
type Env=Record<string,string|undefined>

export function portNumber(value:string) {
  if (!/^[1-9][0-9]{0,4}$/.test(value) || Number(value)>65535) throw Error('INVALID_PORT')
  return Number(value)
}

export function connectionOptions(role:Role,env:Env) {
  const host=env.TOLLGUARD_PG_HOST??'127.0.0.1'
  const local=['127.0.0.1','localhost','::1'].includes(host)
  const database=env.TOLLGUARD_PG_DATABASE??'tollguard_test'
  const tls=env.TOLLGUARD_PG_TLS??(local?'disable':'verify-full')
  const ca=env.TOLLGUARD_PG_CA_FILE
  if (!host || /[\s/,]/.test(host) || !database || !['disable','verify-full'].includes(tls) ||
      (ca && tls==='disable')) throw Error('INVALID_DATABASE_CONFIG')
  return {host,port:portNumber(env.TOLLGUARD_PG_PORT??(local?'55432':'5432')),database,
    user:'tollguard_'+role,connect_timeout:5,idle_timeout:10,
    ssl:tls==='disable'?false:{rejectUnauthorized:true,...(ca?{ca:readFileSync(ca,'utf8')}:{})}}
}

// Rehearsals and fixtures use explicit local credentials, never the service environment.
export function database(role:Role,password:string,max=4,env:Env={}) {
  if (!password) throw Error('MISSING_DATABASE_PASSWORD')
  return postgres({...connectionOptions(role,env),password,max,onnotice:()=>{}})
}

export function serviceDatabase(role:Role,env:Env=process.env) {
  const file=env['TOLLGUARD_PG_'+role.toUpperCase()+'_PASSWORD_FILE']??'.secrets/pg-'+role
  return database(role,readFileSync(file,'utf8').trimEnd(),4,env)
}

export function sponsorshipKey(env:Env=process.env) {
  const raw=readFileSync(env.TOLLGUARD_SPONSORSHIP_KEY_FILE??'.secrets/sponsorship-key','utf8').trim()
  if (!/^[\da-f]{64}$/i.test(raw)) throw Error('INVALID_VAULT_KEY')
  return Buffer.from(raw,'hex')
}
