BEGIN;

CREATE TABLE app_data.customer_link_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identity_id uuid NOT NULL REFERENCES ops.customer_identities(id),
  platform text NOT NULL CHECK (platform IN ('line', 'facebook_messenger')),
  account_key text NOT NULL,
  platform_user_id text NOT NULL,
  phone text NOT NULL CHECK (phone ~ '^[0-9]{9,15}$'),
  name text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  decided_by text,
  customer_id text REFERENCES app_data."Customers"("CustomerID"),
  verification_method text CHECK (verification_method IN ('called_phone', 'known_chat')),
  telegram_message_id bigint,
  telegram_customer_id text,
  CHECK ((status = 'open' AND decided_at IS NULL AND decided_by IS NULL) OR
         (status <> 'open' AND decided_at IS NOT NULL AND decided_by IS NOT NULL)),
  CHECK ((status = 'approved' AND customer_id IS NOT NULL AND verification_method IS NOT NULL) OR
         (status <> 'approved' AND customer_id IS NULL AND verification_method IS NULL))
);

CREATE UNIQUE INDEX customer_link_requests_open_account ON app_data.customer_link_requests
  (platform, account_key, platform_user_id) WHERE status = 'open';
CREATE INDEX customer_link_requests_account_day ON app_data.customer_link_requests
  (platform, account_key, platform_user_id, created_at);

CREATE TABLE app_data.customer_link_telegram_staff (
  telegram_user_id text PRIMARY KEY CHECK (telegram_user_id ~ '^[1-9][0-9]{0,15}$'),
  staff_id text NOT NULL UNIQUE,
  registered_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE app_data.customer_link_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_data.customer_link_telegram_staff ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app_data.customer_link_requests, app_data.customer_link_telegram_staff FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
