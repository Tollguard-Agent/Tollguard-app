-- A service subject is provisioned out of band. Never accept a role, tenant or
-- grant from user-editable metadata. A subject maps to exactly one capability.
CREATE TABLE tollguard_private.workloads (
  subject text PRIMARY KEY REFERENCES auth."user"(id) ON DELETE CASCADE,
  capability text NOT NULL CHECK (capability IN ('api','observer','recovery')),
  operator_id tollguard_private.tg_id NOT NULL,
  merchant_id tollguard_private.tg_id NOT NULL,
  credential_hash tollguard_private.tg_id NOT NULL,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  revoked_at timestamptz,
  FOREIGN KEY (credential_hash,operator_id,merchant_id)
    REFERENCES tollguard_private.access_grants ON DELETE CASCADE
);
REVOKE ALL ON tollguard_private.workloads FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE tollguard_private.workloads ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_workload ON tollguard_private.workloads FOR SELECT TO authenticated
  USING (subject = (SELECT auth.uid()) AND revoked_at IS NULL AND expires_at > statement_timestamp());

CREATE POLICY workload_access ON tollguard_private.access_grants FOR SELECT TO authenticated
  USING (can_read AND revoked_at IS NULL AND valid_until > statement_timestamp()
    AND EXISTS (SELECT FROM tollguard_private.workloads w
      WHERE (w.operator_id,w.merchant_id,w.credential_hash) =
        (access_grants.operator_id,access_grants.merchant_id,access_grants.credential_hash)));

CREATE POLICY workload_attempt ON tollguard_private.sponsor_attempts FOR SELECT TO authenticated
  USING (EXISTS (SELECT FROM tollguard_private.access_grants g
    WHERE (g.operator_id,g.merchant_id,g.credential_hash) =
      (sponsor_attempts.operator_id,sponsor_attempts.merchant_id,sponsor_attempts.credential_hash)));
CREATE POLICY workload_view ON tollguard_private.payment_views FOR SELECT TO authenticated
  USING (EXISTS (SELECT FROM tollguard_private.sponsor_attempts a
    WHERE a.pay_id=payment_views.pay_id AND a.tx_id=payment_views.tx_id));

-- Views resolve names at creation. Callers cannot resolve the private schema.
GRANT SELECT (subject,capability,operator_id,merchant_id,credential_hash)
  ON tollguard_private.workloads TO authenticated;
GRANT SELECT (operator_id,merchant_id,credential_hash) ON tollguard_private.access_grants TO authenticated;
GRANT SELECT (operator_id,merchant_id,credential_hash,pay_id,tx_id,state,attempt_id,
  sponsor,mode,lease_until,next_check) ON tollguard_private.sponsor_attempts TO authenticated;
GRANT SELECT (pay_id,tx_id,checked_at,observed,settlement,incident)
  ON tollguard_private.payment_views TO authenticated;

CREATE VIEW public.tg_api_status WITH (security_invoker=true, security_barrier=true) AS
SELECT a.pay_id::text AS pay_id,
  CASE WHEN v.checked_at BETWEEN statement_timestamp()-interval '30 seconds' AND statement_timestamp()
    THEN v.settlement ELSE 'reconciling' END AS settlement,
  CASE WHEN v.checked_at BETWEEN statement_timestamp()-interval '30 seconds' AND statement_timestamp()
    THEN v.observed ELSE 0 END AS observed, v.incident, v.checked_at
FROM tollguard_private.sponsor_attempts a
JOIN tollguard_private.workloads w USING (operator_id,merchant_id,credential_hash)
JOIN tollguard_private.payment_views v USING (pay_id,tx_id)
WHERE current_user='authenticated' AND w.capability='api';

CREATE VIEW public.tg_observer_due WITH (security_invoker=true, security_barrier=true) AS
SELECT a.pay_id::text AS pay_id
FROM tollguard_private.sponsor_attempts a
JOIN tollguard_private.workloads w USING (operator_id,merchant_id,credential_hash)
LEFT JOIN tollguard_private.payment_views v USING (pay_id,tx_id)
WHERE current_user='authenticated' AND w.capability='observer'
  AND a.tx_id IS NOT NULL AND a.state IN ('broadcasting','submitted','spent','review')
  AND (v.checked_at IS NULL OR v.checked_at < statement_timestamp()-interval '5 seconds')
ORDER BY v.checked_at NULLS FIRST, a.pay_id LIMIT 32;

CREATE VIEW public.tg_recovery_due WITH (security_invoker=true, security_barrier=true) AS
SELECT a.attempt_id::text AS attempt_id,a.sponsor,a.mode
FROM tollguard_private.sponsor_attempts a
JOIN tollguard_private.workloads w USING (operator_id,merchant_id,credential_hash)
WHERE current_user='authenticated' AND w.capability='recovery'
  AND a.state IN ('signing','signed','broadcasting','submitted','review')
  AND (a.lease_until IS NULL OR a.lease_until<=statement_timestamp())
  AND a.next_check<=statement_timestamp()
ORDER BY a.next_check,a.attempt_id LIMIT 32;

REVOKE ALL ON public.tg_api_status,public.tg_observer_due,public.tg_recovery_due
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.tg_api_status,public.tg_observer_due,public.tg_recovery_due TO authenticated;

-- Fail the deployment on incompatible default privileges.
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES ('anon'),('service_role'),('authenticated')) AS r(name)
    WHERE has_schema_privilege(r.name,'tollguard_private','USAGE')
      OR has_schema_privilege(r.name,'public','CREATE')
  ) OR EXISTS (
    SELECT FROM pg_class c CROSS JOIN (VALUES ('anon'),('service_role'),('authenticated')) AS r(name)
    WHERE c.relnamespace='public'::regnamespace
      AND c.relname IN ('tg_api_status','tg_observer_due','tg_recovery_due')
      AND (has_table_privilege(r.name,c.oid,'INSERT,UPDATE,DELETE')
           OR has_table_privilege(r.name,c.oid,'SELECT') <> (r.name='authenticated'))
  ) OR EXISTS (
    SELECT FROM pg_class WHERE relnamespace='tollguard_private'::regnamespace
      AND relkind='r' AND NOT relrowsecurity
  ) OR (SELECT rolbypassrls FROM pg_roles WHERE rolname='authenticated')
  THEN RAISE EXCEPTION 'Unsafe workload ACL'; END IF;
END $$;
