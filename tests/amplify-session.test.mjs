import test from 'node:test'
import assert from 'node:assert/strict'
import {session} from '../apps/worker/cloudflare/session.mjs'
const env={BACKEND:'https://test--tollguard-api.backend.amplify.app',PUBLISHABLE_KEY:'pk',SERVICE_EMAIL:'test',SERVICE_PASSWORD:'fake'}
test('session reuses JWT, refreshes before expiry, reauthenticates expired cookie, retries only 401',async()=>{
 let now=0,login=0,refresh=0,writes=0,expired=false,status=200
 const db=session(env,async(url,init)=>{
   assert.equal(init.redirect,'manual')
   if(url.endsWith('/sign-in/email'))return new Response(null,{headers:{'set-cookie':'sid='+(++login)+'; HttpOnly'}})
   if(url.endsWith('/auth/token')){
     assert.equal(init.headers.cookie,'sid='+login)
     refresh++
     if(expired){expired=false;return new Response(null,{status:401})}
     return Response.json({token:'x.'+Buffer.from(JSON.stringify({exp:now/1000+900})).toString('base64url')+'.y'})
   }
   assert.equal(init.headers.cookie,undefined)
   assert.match(init.headers.authorization,/^Bearer /)
   writes++
   const code=status;status=200
   return Response.json({ok:true},{status:code})
 },()=>now)
 await db('tg_issue');await db('tg_issue')
 assert.deepEqual([login,refresh,writes],[1,1,2])
 now=845000
 await db('tg_issue')
 assert.deepEqual([login,refresh,writes],[1,2,3])
 expired=true;status=401
 await db('tg_issue')
 assert.deepEqual([login,refresh,writes],[2,4,5])
 status=503
 await assert.rejects(db('tg_reserve'),/DATABASE_UNAVAILABLE/)
 assert.equal(writes,6)
 assert.throws(()=>session({...env,BACKEND:'https://another.example'}))
})
