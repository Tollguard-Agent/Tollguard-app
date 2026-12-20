import {execFile,execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {exercise,fixtures,actors,email,verify,op} from './write-cases.mjs'

const name='tg-writes-'+op.slice(0,12)
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim()
const image=docker('compose','images','-q','postgres')
const command=['exec','-i',name,'psql','-X','-qAt','-U','postgres','-v','ON_ERROR_STOP=1']
function sql(input){
 return new Promise((resolve,reject)=>{
   const child=execFile('docker',command,(error,out,err)=>{
     if(error)return reject(new Error(err))
     resolve(out.trim())
   })
   child.stdin.end(input+'\n')
 })
}
docker('run','-d','--rm','--network','none','--name',name,'-e','POSTGRES_HOST_AUTH_METHOD=trust',image)
try{
 for(let i=0;i<60;i++){
   try{docker('exec',name,'pg_isready','-h','127.0.0.1','-U','postgres');break}catch{await sleep(250)}
 }
 const setup=readFileSync('infra/amplify-api/test-roles.sql','utf8').split('\\i migrations/')[0]
 await sql(setup+'ALTER TABLE auth."user" ADD COLUMN email text UNIQUE; COMMIT;')
 for(const file of readdirSync('migrations').filter(n=>n.endsWith('.sql')).sort()){
   await sql('BEGIN;\n'+readFileSync('migrations/'+file,'utf8')+'\nCOMMIT;')
 }
 await sql(actors.map(k=>"INSERT INTO auth.\"user\" VALUES('"+k+"','"+email(k)+"');").join('\n')+fixtures())
 await exercise(async(actor,fn,p)=>{
   try{
     const out=await sql(`BEGIN;SET LOCAL ROLE authenticated;
       SET LOCAL request.jwt.claims='{"sub":"${actor}"}';
       SELECT public.tg_${fn}('${JSON.stringify(p).replaceAll("'","''")}'::jsonb);COMMIT;`)
     return JSON.parse(out)
   }catch(e){
     const error=e.message.match(/ERROR:\s+([A-Z_]+)\s*\n/)?.[1]
     if(!error)throw e
     return {error}
   }
 })
 await sql(verify)
 console.log('OK: committed ledger totals')
}finally{docker('stop','-t','2',name)}
