// The cache holds strings, never an in-flight I/O promise shared across Worker requests.
const cache=new WeakMap()
export function database(env){
 if(!cache.has(env))cache.set(env,session(env))
 return cache.get(env)
}
export function session(env,transport=fetch,clock=Date.now){
 const {BACKEND:base,PUBLISHABLE_KEY:apikey,SERVICE_EMAIL:email,SERVICE_PASSWORD:password}=env
 if(!/^https:\/\/([a-z0-9-]+--)?tollguard-api\.backend\.amplify\.app$/.test(base)||!apikey||!email||!password)
   throw Error('INVALID_SERVICE_CONFIG')
 let cookie='',token='',renewAt=0
 const request=(path,extra={},body)=>transport(base+path,{method:body?'POST':'GET',
   redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(8000),
   headers:{apikey,'user-agent':'Tollguard/1.0',accept:'application/json',origin:base.replace('.backend.amplify.app','.amplify.app'),
     ...(body?{'content-type':'application/json'}:{}),...extra},body:body?JSON.stringify(body):undefined})
 function cookies(r){
   const parts=r.headers.getSetCookie?.()??r.headers.getAll?.('Set-Cookie')??[]
   return parts.map(s=>s.split(';')[0]).join('; ')
 }
 async function renew(){
   let current=cookie
   for(let i=0;i<2;i++){
     if(!current){
       const login=await request('/auth/sign-in/email',{},{email,password})
       await login.body?.cancel()
       if(!login.ok||!(current=cookies(login)))throw Error('SERVICE_LOGIN_FAILED')
     }
     const res=await request('/auth/token',{cookie:current})
     if(res.status===401){await res.body?.cancel();current='';continue}
     if(!res.ok)throw Error('SESSION_UNAVAILABLE')
     const jwt=(await res.json()).token
     const exp=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString()).exp
     if(!Number.isSafeInteger(exp)||exp*1000<=clock()+5000)throw Error('INVALID_SESSION')
     cookie=cookies(res)||current
     renewAt=exp*1000-60000
     token=jwt
     return
   }
   throw Error('SESSION_EXPIRED')
 }
 return async (name,p={})=>{
   if(!/^tg_[a-z_]+$/.test(name))throw Error('INVALID_COMMAND')
   if(!token||clock()>=renewAt)await renew()
   for(let attempt=0;attempt<2;attempt++){
     const used=token
     const res=await request('/rest/rpc/'+name,{authorization:'Bearer '+used},{p})
     if(res.status===401&&!attempt){
       await res.body?.cancel()
       if(used===token)await renew()
       continue
     }
     const data=await res.json()
     if(!res.ok)throw Error(/^[A-Z_]{2,64}$/.test(data?.message)?data.message:'DATABASE_UNAVAILABLE')
     return data
   }
 }
}
