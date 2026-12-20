CREATE DOMAIN microstx AS numeric(20,0) CHECK (VALUE BETWEEN 1 AND 18446744073709551615);

-- Explicit spending grants are separate from general API access. Rotation can
-- reuse the same stable delegation_id and therefore the same daily budget.
CREATE TABLE sponsor_routes (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  credential_hash tg_id NOT NULL,
  sponsor text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('managed','byos')),
  delegation_id tg_id NOT NULL,
  max_fee microstx NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (operator_id,merchant_id,credential_hash,sponsor,mode),
  FOREIGN KEY (credential_hash,operator_id,merchant_id) REFERENCES access_grants
);
CREATE TABLE sponsor_limits (
  kind text NOT NULL CHECK (kind IN ('wallet','merchant','delegation')),
  subject text NOT NULL,
  daily microstx NOT NULL,
  PRIMARY KEY(kind,subject)
);
CREATE TABLE sponsor_attempts (
  attempt_id tg_id PRIMARY KEY,
  pay_id tg_id NOT NULL UNIQUE REFERENCES offers,
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  credential_hash tg_id NOT NULL,
  delegation_id tg_id NOT NULL,
  mode text NOT NULL,
  sponsor text NOT NULL,
  payer text NOT NULL,
  payer_nonce numeric(20,0) NOT NULL,
  fee microstx NOT NULL,
  reserved_day date NOT NULL,
  origin_box text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN
    ('queued','signing','signed','broadcasting','submitted','spent','denied','review')),
  tx_id tg_id UNIQUE,
  sponsor_nonce numeric(20,0),
  signed_box text,
  error text,
  lease_until timestamptz,
  generation integer NOT NULL DEFAULT 0,
  next_check timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (operator_id,merchant_id,credential_hash,sponsor,mode) REFERENCES sponsor_routes
);
CREATE UNIQUE INDEX sponsor_busy ON sponsor_attempts(sponsor) WHERE state NOT IN ('spent','denied');
CREATE UNIQUE INDEX payer_nonce_once ON sponsor_attempts(payer,payer_nonce) WHERE state <> 'denied';
CREATE UNIQUE INDEX sponsor_nonce_once ON sponsor_attempts(sponsor,sponsor_nonce);
CREATE INDEX sponsorship_queue ON sponsor_attempts(next_check) WHERE state NOT IN ('spent','denied','review');
ALTER TABLE sponsor_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE sponsor_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY route_grant ON sponsor_routes FOR SELECT TO tollguard_app USING (
  enabled AND EXISTS (SELECT FROM access_grants g WHERE g.operator_id=sponsor_routes.operator_id
    AND g.merchant_id=sponsor_routes.merchant_id AND g.credential_hash=sponsor_routes.credential_hash
    AND g.can_read AND g.can_issue)
);
CREATE POLICY visible_attempts ON sponsor_attempts FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM offers o WHERE o.pay_id=sponsor_attempts.pay_id)
);
CREATE POLICY admit_attempts ON sponsor_attempts FOR INSERT TO tollguard_app WITH CHECK (
  EXISTS (SELECT FROM offers o WHERE o.pay_id=sponsor_attempts.pay_id)
);
CREATE POLICY work_attempts ON sponsor_attempts TO tollguard_worker USING (true);
CREATE POLICY worker_routes ON sponsor_routes FOR SELECT TO tollguard_worker USING (true);
CREATE POLICY worker_offers ON offers FOR SELECT TO tollguard_worker USING (true);
CREATE POLICY worker_grants ON access_grants FOR SELECT TO tollguard_worker USING (true);
GRANT SELECT ON sponsor_routes TO tollguard_app,tollguard_worker;
GRANT SELECT(pay_id,state,tx_id,error), INSERT(attempt_id,pay_id,fee,origin_box,payer_nonce)
  ON sponsor_attempts TO tollguard_app;
GRANT SELECT, UPDATE(state,tx_id,sponsor_nonce,signed_box,error,lease_until,generation,next_check)
  ON sponsor_attempts TO tollguard_worker;
GRANT SELECT(pay_id,terms,commitment) ON offers TO tollguard_worker;
GRANT SELECT(operator_id,merchant_id,credential_hash,can_issue,can_read,revoked_at,valid_until)
  ON access_grants TO tollguard_worker;

CREATE FUNCTION reserve_sponsor() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  o offers%ROWTYPE;
  r sponsor_routes%ROWTYPE;
  cap sponsor_limits%ROWTYPE;
  used numeric;
  checked integer := 0;
BEGIN
  SELECT * INTO o FROM offers WHERE pay_id=NEW.pay_id
    AND operator_id=current_setting('tg.operator',true) AND merchant_id=current_setting('tg.merchant',true);
  IF NOT FOUND THEN RAISE EXCEPTION 'NOT_FOUND'; END IF;
  SELECT s.* INTO r FROM sponsor_routes s JOIN access_grants g USING(operator_id,merchant_id,credential_hash)
    WHERE s.operator_id=o.operator_id AND s.merchant_id=o.merchant_id
      AND s.credential_hash=current_setting('tg.credential',true) AND s.sponsor=o.terms->>'sponsor'
      AND s.mode=o.terms->>'sponsorship' AND s.enabled AND g.can_issue AND g.can_read
      AND g.revoked_at IS NULL AND g.valid_until>clock_timestamp() FOR SHARE OF s,g;
  IF NOT FOUND OR NEW.fee>r.max_fee THEN RAISE EXCEPTION 'SPONSOR_POLICY'; END IF;
  NEW.operator_id:=r.operator_id;
  NEW.merchant_id:=r.merchant_id;
  NEW.credential_hash:=r.credential_hash;
  NEW.sponsor:=r.sponsor;
  NEW.mode:=r.mode;
  NEW.delegation_id:=r.delegation_id;
  NEW.payer:=o.terms->>'payer';
  NEW.reserved_day:=(clock_timestamp() AT TIME ZONE 'UTC')::date;
  -- Lock every applicable ceiling in a deterministic order. Carry outstanding
  -- holds across UTC midnight until a definitive outcome is recorded.
  FOR cap IN SELECT * FROM sponsor_limits WHERE
    (kind='wallet' AND subject=r.sponsor) OR
    (kind='merchant' AND subject=r.operator_id||':'||r.merchant_id) OR
    (kind='delegation' AND subject=r.operator_id||':'||r.delegation_id)
    ORDER BY kind,subject FOR UPDATE
  LOOP
    checked:=checked+1;
    SELECT coalesce(sum(fee),0) INTO used FROM sponsor_attempts a
      WHERE state<>'denied' AND (state<>'spent' OR reserved_day=NEW.reserved_day)
        AND CASE cap.kind WHEN 'wallet' THEN a.sponsor=r.sponsor
          WHEN 'merchant' THEN a.operator_id=r.operator_id AND a.merchant_id=r.merchant_id
          ELSE a.operator_id=r.operator_id AND a.delegation_id=r.delegation_id END;
    IF used+NEW.fee>cap.daily THEN RAISE EXCEPTION 'SPONSOR_BUDGET_EXCEEDED'; END IF;
  END LOOP;
  IF checked<>3 THEN RAISE EXCEPTION 'SPONSOR_POLICY'; END IF;
  IF extract(epoch FROM clock_timestamp()) >= (o.terms->>'expires')::bigint THEN RAISE EXCEPTION 'QUOTE_EXPIRED'; END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION reserve_sponsor() FROM PUBLIC;
CREATE TRIGGER reserve_attempt BEFORE INSERT ON sponsor_attempts
  FOR EACH ROW EXECUTE FUNCTION reserve_sponsor();
