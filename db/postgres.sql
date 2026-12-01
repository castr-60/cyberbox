CREATE TABLE IF NOT EXISTS cyberbox_state (
  mode text PRIMARY KEY CHECK (mode IN ('app', 'demo')),
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object')
);

CREATE TABLE IF NOT EXISTS cyberbox_sessions (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  token_hash text NOT NULL,
  user_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (mode, token_hash)
);

CREATE INDEX IF NOT EXISTS cyberbox_sessions_expiration
  ON cyberbox_sessions (mode, expires_at);

CREATE TABLE IF NOT EXISTS cyberbox_accounts (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  id text NOT NULL,
  position integer NOT NULL,
  role text NOT NULL CHECK (role IN ('client', 'admin', 'reception', 'kitchen')),
  email text NOT NULL CHECK (email = lower(email)),
  first_name text,
  last_name text,
  staff_name text,
  customer_code text,
  dni text CHECK (dni ~ '^[0-9]{8}$'),
  mobile text,
  email_verified boolean,
  registration_pending boolean,
  password_salt text,
  password_hash text,
  google_subject text,
  details jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (mode, id),
  UNIQUE (mode, email),
  UNIQUE (mode, customer_code),
  UNIQUE (mode, dni),
  UNIQUE (mode, google_subject),
  CHECK (role = 'client' OR customer_code IS NULL AND dni IS NULL)
);

CREATE TABLE IF NOT EXISTS cyberbox_boxes (
  id smallint PRIMARY KEY CHECK (id BETWEEN 1 AND 20)
);

INSERT INTO cyberbox_boxes (id)
SELECT generate_series(1, 20) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS cyberbox_service_days (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  service_date date NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  PRIMARY KEY (mode, service_date)
);

CREATE TABLE IF NOT EXISTS cyberbox_service_boxes (
  mode text NOT NULL,
  service_date date NOT NULL,
  box_id smallint NOT NULL REFERENCES cyberbox_boxes (id),
  PRIMARY KEY (mode, service_date, box_id),
  FOREIGN KEY (mode, service_date) REFERENCES cyberbox_service_days (mode, service_date)
);

CREATE TABLE IF NOT EXISTS cyberbox_products (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  id text NOT NULL,
  position integer NOT NULL,
  name text NOT NULL,
  brand text,
  price bigint NOT NULL CHECK (price > 0),
  stock bigint NOT NULL CHECK (stock >= 0),
  removed boolean,
  PRIMARY KEY (mode, id)
);

CREATE TABLE IF NOT EXISTS cyberbox_payments (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  id text NOT NULL,
  method text NOT NULL CHECK (method IN ('onsite', 'demo')),
  status text NOT NULL CHECK (status IN ('pending', 'recorded', 'simulated', 'void')),
  paid_at timestamptz,
  PRIMARY KEY (mode, id)
);

CREATE TABLE IF NOT EXISTS cyberbox_bookings (
  mode text NOT NULL,
  id text NOT NULL,
  position integer NOT NULL,
  code text NOT NULL,
  customer_id text NOT NULL,
  box_id smallint NOT NULL REFERENCES cyberbox_boxes (id),
  slot_date date NOT NULL,
  start_hour smallint NOT NULL CHECK (start_hour BETWEEN 0 AND 23),
  duration smallint NOT NULL CHECK (duration BETWEEN 1 AND 3),
  players smallint NOT NULL CONSTRAINT cyberbox_bookings_player_count CHECK (players BETWEEN 1 AND 6),
  plan text NOT NULL CHECK (plan IN ('valle', 'base', 'pack')),
  rent bigint NOT NULL CHECK (rent >= 0),
  status text NOT NULL CHECK (status IN ('confirmed', 'cancelled')),
  created_at timestamptz NOT NULL,
  payment_id text NOT NULL,
  request_id text,
  PRIMARY KEY (mode, id),
  UNIQUE (mode, code),
  UNIQUE (mode, customer_id, request_id),
  FOREIGN KEY (mode, customer_id) REFERENCES cyberbox_accounts (mode, id),
  FOREIGN KEY (mode, payment_id) REFERENCES cyberbox_payments (mode, id)
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'cyberbox_bookings'::regclass AND conname = 'cyberbox_bookings_players_check'
  ) THEN
    ALTER TABLE cyberbox_bookings
      DROP CONSTRAINT cyberbox_bookings_players_check,
      ADD CONSTRAINT cyberbox_bookings_player_count CHECK (players BETWEEN 1 AND 6);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS cyberbox_attendees (
  mode text NOT NULL,
  booking_id text NOT NULL,
  position smallint NOT NULL,
  first_name text NOT NULL,
  last_name text NOT NULL,
  dni text NOT NULL CHECK (dni ~ '^[0-9]{8}$'),
  PRIMARY KEY (mode, booking_id, position),
  UNIQUE (mode, booking_id, dni),
  FOREIGN KEY (mode, booking_id) REFERENCES cyberbox_bookings (mode, id)
);

CREATE TABLE IF NOT EXISTS cyberbox_orders (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  id text NOT NULL,
  position integer NOT NULL,
  code text NOT NULL,
  customer_id text,
  booking_id text,
  payment_id text NOT NULL,
  source text NOT NULL,
  status text NOT NULL CHECK (status IN ('received', 'preparing', 'ready', 'delivered', 'cancelled')),
  created_at timestamptz NOT NULL,
  included boolean NOT NULL,
  stock_reserved boolean,
  request_id text,
  registered_by text,
  ready_notice jsonb,
  PRIMARY KEY (mode, id),
  UNIQUE (mode, code),
  CHECK (NOT included OR booking_id IS NOT NULL),
  FOREIGN KEY (mode, customer_id) REFERENCES cyberbox_accounts (mode, id),
  FOREIGN KEY (mode, booking_id) REFERENCES cyberbox_bookings (mode, id),
  FOREIGN KEY (mode, payment_id) REFERENCES cyberbox_payments (mode, id),
  FOREIGN KEY (mode, registered_by) REFERENCES cyberbox_accounts (mode, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS cyberbox_orders_included
  ON cyberbox_orders (mode, booking_id) WHERE included;

CREATE TABLE IF NOT EXISTS cyberbox_order_lines (
  mode text NOT NULL,
  order_id text NOT NULL,
  position integer NOT NULL,
  product_id text NOT NULL,
  sold_name text NOT NULL,
  sold_brand text,
  unit_price bigint NOT NULL CHECK (unit_price > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (mode, order_id, position),
  FOREIGN KEY (mode, order_id) REFERENCES cyberbox_orders (mode, id),
  FOREIGN KEY (mode, product_id) REFERENCES cyberbox_products (mode, id)
);

CREATE TABLE IF NOT EXISTS cyberbox_complaints (
  mode text NOT NULL REFERENCES cyberbox_state (mode),
  sheet_number integer NOT NULL CHECK (sheet_number > 0),
  request_id text NOT NULL,
  filed_on date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('Queja', 'Reclamo')),
  consumer_name text NOT NULL,
  document_type text NOT NULL,
  document_number text NOT NULL,
  address text NOT NULL,
  phone text NOT NULL,
  email text NOT NULL,
  representative text NOT NULL,
  purchase text NOT NULL,
  product text NOT NULL,
  amount text NOT NULL,
  detail text NOT NULL,
  requested_resolution text NOT NULL,
  reply_channel text NOT NULL CHECK (reply_channel IN ('email', 'post')),
  provider jsonb NOT NULL,
  copy_requested boolean NOT NULL,
  copy_status text NOT NULL CHECK (copy_status IN ('none', 'pending', 'sent', 'failed')),
  copy_attempts integer NOT NULL DEFAULT 0,
  copy_retry_at bigint NOT NULL,
  replied_on date,
  reply_text text,
  PRIMARY KEY (mode, sheet_number),
  UNIQUE (mode, request_id),
  CHECK ((replied_on IS NULL) = (reply_text IS NULL))
);
