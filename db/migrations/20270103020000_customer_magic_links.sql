BEGIN;

CREATE TABLE app_data.customer_magic_links (
  code_hash text PRIMARY KEY CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  identity_id uuid NOT NULL REFERENCES ops.customer_identities(id),
  binding_version uuid NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (clock_timestamp() + interval '10 minutes'),
  used_at timestamptz
);

ALTER TABLE app_data.customer_magic_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_data.customer_magic_links FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
