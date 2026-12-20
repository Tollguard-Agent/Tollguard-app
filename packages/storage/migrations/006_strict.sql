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
