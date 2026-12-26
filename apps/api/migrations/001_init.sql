CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  name text NOT NULL,
  category text NOT NULL,
  description text NOT NULL DEFAULT '',
  accent text NOT NULL DEFAULT '#2b4bf2' CHECK (accent ~ '^#[0-9a-f]{6}$'),
  currency text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  slot_step_min int NOT NULL DEFAULT 15 CHECK (slot_step_min IN (5, 10, 15, 20, 30, 60)),
  min_notice_min int NOT NULL DEFAULT 120 CHECK (min_notice_min BETWEEN 0 AND 20160),
  max_advance_days int NOT NULL DEFAULT 60 CHECK (max_advance_days BETWEEN 1 AND 365),
  cancel_cutoff_min int NOT NULL DEFAULT 1440 CHECK (cancel_cutoff_min BETWEEN 0 AND 20160),
  auto_confirm boolean NOT NULL DEFAULT true,
  is_demo boolean NOT NULL DEFAULT false,
  suspended boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text NOT NULL,
  password_hash text,
  is_platform_admin boolean NOT NULL DEFAULT false,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE memberships (
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'staff')),
  PRIMARY KEY (tenant_id, user_id)
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  tenant_id uuid REFERENCES tenants ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  name text NOT NULL,
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  timezone text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id)
);

CREATE TABLE staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  user_id uuid REFERENCES users ON DELETE SET NULL,
  name text NOT NULL,
  title text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '#2b4bf2',
  active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  duration_min int NOT NULL CHECK (duration_min BETWEEN 5 AND 720),
  buffer_before_min int NOT NULL DEFAULT 0 CHECK (buffer_before_min BETWEEN 0 AND 240),
  buffer_after_min int NOT NULL DEFAULT 0 CHECK (buffer_after_min BETWEEN 0 AND 240),
  price_cents int NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  color text NOT NULL DEFAULT '#2b4bf2',
  active boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id)
);

CREATE TABLE staff_services (
  tenant_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  service_id uuid NOT NULL,
  PRIMARY KEY (staff_id, service_id),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, service_id) REFERENCES services (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  location_id uuid NOT NULL,
  weekday int NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_min int NOT NULL CHECK (start_min BETWEEN 0 AND 1439),
  end_min int NOT NULL CHECK (end_min BETWEEN 1 AND 1440),
  CHECK (end_min > start_min),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id) ON DELETE CASCADE,
  EXCLUDE USING gist (staff_id WITH =, weekday WITH =, int4range(start_min, end_min) WITH &&)
);

CREATE TABLE time_off (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  reason text NOT NULL DEFAULT '',
  CHECK (ends_at > starts_at),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  name text NOT NULL,
  email text CHECK (email = lower(email)),
  phone text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, email)
);

CREATE TABLE appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  location_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  service_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  -- The interval the staff member is unavailable: the visit plus its buffers.
  block_start timestamptz NOT NULL,
  block_end timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'completed', 'no_show', 'cancelled')),
  price_cents int NOT NULL,
  notes text NOT NULL DEFAULT '',
  source text NOT NULL CHECK (source IN ('online', 'staff')),
  manage_token text NOT NULL UNIQUE,
  idempotency_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at AND block_start <= starts_at AND block_end >= ends_at),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES staff (tenant_id, id),
  FOREIGN KEY (tenant_id, service_id) REFERENCES services (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES customers (tenant_id, id),
  -- The double-booking guarantee: it holds for every writer and under any concurrency.
  CONSTRAINT appointments_no_overlap EXCLUDE USING gist
    (staff_id WITH =, tstzrange(block_start, block_end) WITH &&) WHERE (status <> 'cancelled')
);
CREATE INDEX ON appointments (tenant_id, starts_at);
CREATE INDEX ON appointments (tenant_id, customer_id);
CREATE INDEX ON appointments (tenant_id, created_at);

CREATE TABLE one_time_tokens (
  token_hash text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('invite', 'reset', 'portal')),
  tenant_id uuid REFERENCES tenants ON DELETE CASCADE,
  user_id uuid REFERENCES users ON DELETE CASCADE,
  customer_id uuid REFERENCES customers ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE subscriptions (
  tenant_id uuid PRIMARY KEY REFERENCES tenants ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('starter', 'studio', 'clinic')),
  status text NOT NULL CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  trial_ends_at timestamptz,
  period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  stripe_customer_id text UNIQUE,
  stripe_subscription_id text UNIQUE
);

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  amount_cents int NOT NULL,
  status text NOT NULL CHECK (status IN ('paid', 'failed')),
  description text NOT NULL,
  provider_ref text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE stripe_events (id text PRIMARY KEY, received_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants ON DELETE CASCADE,
  actor text NOT NULL,
  action text NOT NULL,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_log (tenant_id, created_at DESC);

CREATE TABLE outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid REFERENCES tenants ON DELETE CASCADE,
  to_email text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  sent_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION notify_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('appointments', NEW.tenant_id::text);
  RETURN NULL;
END $$;
CREATE TRIGGER appointments_notify AFTER INSERT OR UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION notify_appointment();

-- Row-level security: the request role sees only the tenant named in app.tenant_id.
GRANT USAGE ON SCHEMA public TO slotwise_app, slotwise_system;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO slotwise_system;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['locations','staff','services','staff_services','schedules','time_off','customers',
                           'appointments','subscriptions','invoices','audit_log','outbox','tenants','memberships'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY system_all ON %I TO slotwise_system USING (true) WITH CHECK (true)', t);
    EXECUTE format('CREATE POLICY tenant_only ON %I TO slotwise_app USING (%I = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
                   t, CASE WHEN t = 'tenants' THEN 'id' ELSE 'tenant_id' END);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON locations, staff, services, staff_services, schedules, time_off,
  customers, appointments TO slotwise_app;
GRANT SELECT, UPDATE ON tenants TO slotwise_app;
GRANT SELECT, UPDATE ON subscriptions TO slotwise_app;
GRANT SELECT ON invoices, memberships TO slotwise_app;
GRANT SELECT, INSERT ON audit_log TO slotwise_app;
GRANT INSERT ON outbox TO slotwise_app;
