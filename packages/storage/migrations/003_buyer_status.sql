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
CREATE POLICY insert_nonce ON status_nonces FOR INSERT TO tollguard_app WITH CHECK (
  EXISTS (SELECT FROM offers o WHERE o.pay_id = status_nonces.pay_id)
);
GRANT INSERT ON status_nonces TO tollguard_app;
CREATE INDEX status_nonce_expiry ON status_nonces(retain_until);

CREATE POLICY read_origin ON resource_policies FOR SELECT TO tollguard_app USING (
  EXISTS (SELECT FROM access_grants g WHERE g.operator_id = resource_policies.operator_id
    AND g.merchant_id = resource_policies.merchant_id AND g.can_read)
);
