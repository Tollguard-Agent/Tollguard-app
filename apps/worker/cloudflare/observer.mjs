import {hiro,observer} from '../dist/observer.js'

// One bounded testnet observation per event. The store is a private RPC binding.
export default {
  async scheduled(_event,env) {
    if (!env.OBSERVATIONS) throw Error('MISSING_OBSERVATIONS_BINDING')
    const [target]=await env.OBSERVATIONS.due()
    if (!target) return
    if (!/^[a-f0-9]{64}$/.test(target.pay_id)) throw Error('INVALID_PAY_ID')
    await observer(env.OBSERVATIONS,hiro('https://api.testnet.hiro.so'))(target.pay_id)
  }
}
