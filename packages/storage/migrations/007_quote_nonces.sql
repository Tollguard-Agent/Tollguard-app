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
CREATE POLICY insert_quote_nonce ON quote_nonces FOR INSERT TO tollguard_app WITH CHECK (
  EXISTS (SELECT FROM access_grants g WHERE g.operator_id=quote_nonces.operator_id
    AND g.merchant_id=quote_nonces.merchant_id AND g.can_issue AND g.can_read)
);
GRANT INSERT ON quote_nonces TO tollguard_app;
