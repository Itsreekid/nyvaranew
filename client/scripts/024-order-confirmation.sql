ALTER TABLE orders ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;

CREATE OR REPLACE FUNCTION nyvara_stamp_confirmation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.confirmed_at := CASE WHEN NEW.call_status = 'confirmed' THEN clock_timestamp() END;
  ELSE
    NEW.confirmed_at := OLD.confirmed_at;
    IF OLD.confirmed_at IS NULL AND NEW.call_status = 'confirmed'
       AND OLD.call_status IS DISTINCT FROM 'confirmed' THEN
      NEW.confirmed_at := clock_timestamp();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS nyvara_first_confirmation ON orders;
CREATE TRIGGER nyvara_first_confirmation
BEFORE INSERT OR UPDATE OF call_status, confirmed_at ON orders
FOR EACH ROW EXECUTE FUNCTION nyvara_stamp_confirmation();

CREATE OR REPLACE FUNCTION nyvara_phone_key(raw_phone text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT nullif(regexp_replace(regexp_replace(raw_phone, '[^0-9]', '', 'g'),
    '^(00216|216)([0-9]{8})$', '\2'), '');
$$;

CREATE INDEX IF NOT EXISTS orders_phone_key_idx ON orders (nyvara_phone_key(phone));
