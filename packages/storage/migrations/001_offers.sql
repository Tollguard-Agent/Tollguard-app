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
CREATE POLICY scoped_grants ON access_grants FOR SELECT TO tollguard_app USING (
  credential_hash = current_setting('tg.credential', true)
  AND operator_id = current_setting('tg.operator', true)
  AND merchant_id = current_setting('tg.merchant', true)
  AND revoked_at IS NULL AND valid_until > statement_timestamp()
);
CREATE POLICY scoped_policy ON resource_policies FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM access_grants g WHERE g.operator_id = resource_policies.operator_id
    AND g.merchant_id = resource_policies.merchant_id AND g.can_issue)
);
CREATE POLICY read_offer ON offers FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM access_grants g WHERE g.operator_id = offers.operator_id
    AND g.merchant_id = offers.merchant_id AND g.can_read)
);
CREATE POLICY issue_offer ON offers FOR INSERT TO tollguard_app WITH CHECK (
  EXISTS (SELECT FROM access_grants g WHERE g.operator_id = offers.operator_id
    AND g.merchant_id = offers.merchant_id AND g.can_issue AND g.can_read)
);
GRANT SELECT ON access_grants, resource_policies, offers TO tollguard_app;
GRANT INSERT ON offers TO tollguard_app;
