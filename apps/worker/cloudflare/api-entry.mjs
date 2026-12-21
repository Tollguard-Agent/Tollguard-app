import {WorkerEntrypoint} from 'cloudflare:workers'
import {sandboxApi} from './sandbox.mjs'
export {default} from './api-live.mjs'
export class Sandbox extends WorkerEntrypoint {
 fetch(request){return sandboxApi(request,this.env)}
}
