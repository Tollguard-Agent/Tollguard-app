import {WorkerEntrypoint} from 'cloudflare:workers'
import {cloudApi} from './cloud-api.mjs'
export {default} from './api-live.mjs'
export class Sandbox extends WorkerEntrypoint {
 fetch(request){return cloudApi(request,this.env,this.ctx)}
}
