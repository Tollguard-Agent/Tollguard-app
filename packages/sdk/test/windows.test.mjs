import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openPurchaseStore} from '@tollguard-stacks/sdk/buyer'

test('Windows journal accepts private ACLs and refuses shared files and directories',{skip:process.platform!=='win32'},t=>{
 const dir=mkdtempSync(join(tmpdir(),"tg buyer's journal "))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const user=execFileSync('powershell.exe',['-NoProfile','-Command','[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value'],{encoding:'utf8'}).trim()
 const acl=(...args)=>execFileSync('icacls.exe',args)
 acl(dir,'/inheritance:r','/grant:r','*'+user+':(OI)(CI)F')
 const config={key:randomBytes(32),agentId:'windows-test',path:join(dir,'journal.sqlite')}
 openPurchaseStore({...config,create:true}).close()
 openPurchaseStore(config).close()
 acl(config.path,'/setowner','*'+user)
 acl(dir,'/setowner','*'+user)
 openPurchaseStore(config).close()
 acl(config.path,'/grant','*S-1-1-0:R')
 assert.throws(()=>openPurchaseStore(config),/UNSAFE_STORE/)
 acl(dir,'/grant','*S-1-1-0:R')
 assert.throws(()=>openPurchaseStore({...config,path:join(dir,'other.sqlite'),create:true}),/UNSAFE_STORE/)
})
