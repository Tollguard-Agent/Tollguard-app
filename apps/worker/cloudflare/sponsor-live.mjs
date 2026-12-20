import {testnetNode} from '@tollguard/sponsorship'
import {funds,transport} from './pilot.mjs'
import {privateWorker} from './edge.mjs'
const chain=testnetNode('https://api.testnet.hiro.so',false,transport)
export default privateWorker('sponsor',undefined,async(path,env,{quote,nonce})=>{
 if(path!=='preflight')throw Error('NOT_FOUND')
 return funds(chain,env,quote,nonce)
})
