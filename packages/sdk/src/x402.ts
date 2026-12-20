import { createTollguardClient,type BuyerConfig,type BuyerResult } from './buyer.js'

// Select before invoking any automatic payment interceptor. Never forward proof headers.
export function routeX402(config:BuyerConfig,legacy:{
  urls:readonly string[],fetch:(url:string)=>Promise<Response>
}) {
  const buyer=createTollguardClient(config)
  const known=new Set(legacy.urls)
  function parse(url:string) {
    const target=new URL(url)
    if (target.href!==url || target.protocol!=='https:' || target.username || target.password ||
        /[%?#\\]/.test(url) || target.pathname.includes('//')) throw Error('AMBIGUOUS_TARGET')
    return target
  }
  for (const url of known) {
    const target=parse(url)
    if (target.origin===config.origin && Object.hasOwn(config.resources,target.pathname))
      throw Error('OVERLAPPING_ROUTES')
  }
  return {
    async get(url:string,purchase?:{operationId:string,maxSats:bigint}):Promise<BuyerResult|Response> {
      const target=parse(url)
      if (known.has(url)) return legacy.fetch(url)
      if (target.origin!==config.origin || !Object.hasOwn(config.resources,target.pathname) || !purchase)
        throw Error('UNTRUSTED_RESOURCE')
      return buyer.get(target.pathname,purchase)
    },
    resume:buyer.resume,wait:buyer.wait,
  }
}
