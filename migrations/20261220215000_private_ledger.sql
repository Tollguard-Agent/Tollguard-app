-- Snapshot of storage migrations 001-008, adapted for Amplify PostgreSQL 17.
-- Local role grants and policies do not apply here. No access until explicitly granted.
SET LOCAL search_path = tollguard_private, pg_catalog, pg_temp;

-- 001_offers.sql
CREATE DOMAIN tg_id AS text CHECK (VALUE ~ '^[0-9a-f]{64}$');

CREATE TABLE access_grants (
  credential_hash tg_id NOT NULL,
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  actor text NOT NULL CHECK (actor IN ('merchant','platform')),
  can_issue boolean NOT NULL,
  can_read boolean NOT NULL,
  valid_until timestamptz NOT NULL,
  revoked_at timestamptz,
  PRIMARY KEY (credential_hash, operator_id, merchant_id)
);

CREATE TABLE resource_policies (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  resource text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  request_hash tg_id NOT NULL,
  payee text NOT NULL,
  sponsor text NOT NULL,
  sponsorship text NOT NULL CHECK (sponsorship IN ('managed','byos')),
  amount numeric(20,0) NOT NULL CHECK (amount BETWEEN 1 AND 18446744073709551615),
  depth smallint NOT NULL CHECK (depth IN (1,2)),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (operator_id, merchant_id, resource, version)
);
CREATE UNIQUE INDEX active_policy ON resource_policies(operator_id, merchant_id, resource) WHERE active;

CREATE TABLE offers (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  purchase_id tg_id NOT NULL,
  pay_id tg_id PRIMARY KEY,
  resource text NOT NULL,
  version integer NOT NULL,
  terms jsonb NOT NULL,
  commitment tg_id NOT NULL,
  UNIQUE (operator_id, merchant_id, purchase_id),
  FOREIGN KEY (operator_id, merchant_id, resource, version)
    REFERENCES resource_policies(operator_id, merchant_id, resource, version),
  CHECK ((terms->>'payId' = pay_id AND terms->>'purchaseId' = purchase_id
    AND terms->>'operatorId' = operator_id AND terms->>'merchantId' = merchant_id) IS TRUE)
);

ALTER TABLE access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE resource_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE offers ENABLE ROW LEVEL SECURITY;

-- 002_offer_events.sql
-- Only non-economic work may be retried when a lease expires.
CREATE TABLE offer_events (
  pay_id tg_id PRIMARY KEY REFERENCES offers(pay_id) ON DELETE CASCADE,
  generation integer NOT NULL DEFAULT 0,
  lease_until timestamptz,
  completed_at timestamptz
);
ALTER TABLE offer_events ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION enqueue_offer() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO tollguard_private.offer_events(pay_id) VALUES (NEW.pay_id);
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION enqueue_offer() FROM PUBLIC;
CREATE TRIGGER on_offer AFTER INSERT ON offers
  FOR EACH ROW EXECUTE FUNCTION enqueue_offer();

-- 003_buyer_status.sql
-- A public origin belongs to the policy version used to issue the offer.
-- Pre-existing policies without a trusted origin cannot expose a buyer status.
ALTER TABLE resource_policies ADD COLUMN public_origin text;
CREATE TABLE status_nonces (
  pay_id tg_id NOT NULL REFERENCES offers(pay_id) ON DELETE CASCADE,
  nonce text NOT NULL CHECK (nonce ~ '^[0-9a-f]{32}$'),
  retain_until timestamptz NOT NULL,
  PRIMARY KEY (pay_id, nonce)
);
ALTER TABLE status_nonces ENABLE ROW LEVEL SECURITY;
CREATE INDEX status_nonce_expiry ON status_nonces(retain_until);

-- 004_sponsorship.sql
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

CREATE FUNCTION reserve_sponsor() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
SET search_path = pg_catalog, tollguard_private, pg_temp AS $$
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

-- 005_observer.sql
CREATE TABLE payment_views (
  pay_id tg_id PRIMARY KEY REFERENCES offers ON DELETE CASCADE,
  tx_id tg_id NOT NULL UNIQUE,
  revision bigint NOT NULL,
  settlement text NOT NULL CHECK (settlement IN ('submitted','included','confirmed','reconciling','failed')),
  observed integer NOT NULL CHECK (observed >= 0),
  checked_at timestamptz NOT NULL,
  block_height integer,
  block_hash text,
  cursor_data jsonb NOT NULL,
  reason text,
  incident boolean NOT NULL DEFAULT false
);
CREATE TABLE payment_history (
  pay_id tg_id REFERENCES offers ON DELETE CASCADE,
  revision bigint NOT NULL,
  evidence jsonb NOT NULL,
  PRIMARY KEY(pay_id,revision)
);
CREATE TABLE deliveries (
  pay_id tg_id PRIMARY KEY REFERENCES offers ON DELETE CASCADE,
  tx_id tg_id NOT NULL UNIQUE,
  revision bigint NOT NULL,
  token_hash tg_id NOT NULL,
  outcome text NOT NULL DEFAULT 'reserved' CHECK (outcome IN ('reserved','served','uncertain')),
  reserved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  finished_at timestamptz,
  FOREIGN KEY(pay_id,revision) REFERENCES payment_history
);
ALTER TABLE payment_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliveries ENABLE ROW LEVEL SECURITY;

-- 006_strict.sql
-- Existing policies remain Standard. Rotation changes future quotes only.
ALTER TABLE resource_policies ADD COLUMN strict_deployment jsonb
  CHECK (strict_deployment IS NULL OR (jsonb_typeof(strict_deployment)='object'
    AND strict_deployment ?& ARRAY['contract','guard','generation','version','issuerKeyId']
    AND NOT strict_deployment ? 'expiryHeight'));

ALTER TABLE offers ADD COLUMN issuer_signature text;
ALTER TABLE offers ADD CONSTRAINT signed_strict CHECK (
  CASE terms->>'mode'
    WHEN 'standard' THEN issuer_signature IS NULL
    WHEN 'strict' THEN issuer_signature IS NOT NULL AND issuer_signature ~ '^[a-f0-9]{130}$'
    ELSE false END
);

-- 007_quote_nonces.sql
-- Strict quotes must consume HTTP proof before calling the chain or issuer.
-- At this point no pay_id exists yet.
CREATE TABLE quote_nonces (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  purchase_id tg_id NOT NULL,
  nonce text NOT NULL CHECK (nonce ~ '^[0-9a-f]{32}$'),
  retain_until timestamptz NOT NULL,
  PRIMARY KEY (operator_id,merchant_id,purchase_id,nonce)
);
CREATE INDEX quote_nonce_expiry ON quote_nonces(retain_until);
ALTER TABLE quote_nonces ENABLE ROW LEVEL SECURITY;

-- 008_retired_purchases.sql
-- Imported offline before the target starts issuing. No live grants or signatures.
CREATE TABLE retired_purchases (
  operator_id tg_id NOT NULL,
  merchant_id tg_id NOT NULL,
  purchase_id tg_id NOT NULL,
  pay_id tg_id PRIMARY KEY,
  commitment tg_id NOT NULL,
  tx_id tg_id NOT NULL UNIQUE,
  UNIQUE (operator_id,merchant_id,purchase_id)
);
ALTER TABLE retired_purchases ENABLE ROW LEVEL SECURITY;

ALTER TABLE payment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE sponsor_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA tollguard_private FROM PUBLIC, anon, authenticated, service_role;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA tollguard_private FROM PUBLIC, anon, authenticated, service_role;
RESET search_path;
