import type postgres from 'postgres'
import { database } from './config.js'

export function workerDatabase(password:string) {
  return database('worker',password)
}

type Changes = {
  state:'signing'|'signed'|'broadcasting'|'submitted'|'spent'|'denied'|'review'
  error?:string
  txId?:string
  nonce?:string
  signedBox?:string
}

export function queue(db:postgres.Sql) {
  return {
    async claim(id?:string,reconcile=false) {
      if (reconcile && !id) throw Error('ATTEMPT_REQUIRED')
      const [job]=await db`
        WITH candidate AS (
          SELECT attempt_id FROM sponsor_attempts WHERE CASE WHEN ${reconcile}::boolean THEN state IN ('signing','signed','broadcasting','submitted','review')
            ELSE state NOT IN ('spent','denied','review') END
          AND (lease_until IS NULL OR lease_until<=clock_timestamp()) AND (${reconcile}::boolean OR next_check<=clock_timestamp())
          AND (${id??null}::text IS NULL OR attempt_id=${id??null})
          ORDER BY next_check,attempt_id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE sponsor_attempts a SET generation=a.generation+1,lease_until=clock_timestamp()+interval '60 seconds'
        FROM candidate c, offers o WHERE c.attempt_id=a.attempt_id AND o.pay_id=a.pay_id
        RETURNING a.*,o.terms,o.commitment`
      return job
    },
    async status(id:string) {
      const [row]=await db`SELECT attempt_id,pay_id,state,error,tx_id,fee FROM sponsor_attempts WHERE attempt_id=${id}`
      return row
    },
    async authorized(id:string) {
      const [grant]=await db`SELECT 1 FROM sponsor_attempts a
        JOIN sponsor_routes r USING(operator_id,merchant_id,credential_hash,sponsor,mode)
        JOIN access_grants g USING(operator_id,merchant_id,credential_hash)
        WHERE a.attempt_id=${id} AND r.enabled AND r.max_fee>=a.fee AND r.delegation_id=a.delegation_id
        AND g.can_issue AND g.can_read AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp()`
      return !!grant
    },
    async update(id:string,generation:number,change:Changes,release=true) {
      const result=await db`UPDATE sponsor_attempts SET state=${change.state},
        tx_id=coalesce(tx_id,${change.txId??null}),error=${change.error??null},
        sponsor_nonce=coalesce(sponsor_nonce,${change.nonce??null}::numeric),
        signed_box=coalesce(signed_box,${change.signedBox??null}),
        lease_until=CASE WHEN ${release} THEN NULL ELSE lease_until END,
        next_check=clock_timestamp()+interval '2 seconds'
        WHERE attempt_id=${id} AND generation=${generation} AND lease_until>clock_timestamp()`
      if (result.count!==1) throw Error('STALE_WORKER')
    },
    async retry(id:string,generation:number) {
      await db`UPDATE sponsor_attempts SET lease_until=NULL,next_check=clock_timestamp()+interval '5 seconds',
        error='DEPENDENCY_UNAVAILABLE' WHERE attempt_id=${id} AND generation=${generation}
        AND lease_until>clock_timestamp()`
    },
  }
}
