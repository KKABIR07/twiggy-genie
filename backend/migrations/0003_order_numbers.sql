-- A short number people can read out. Existing orders are numbered too.
ALTER TABLE orders ADD COLUMN number bigint GENERATED ALWAYS AS IDENTITY (START WITH 100001);
ALTER TABLE orders ADD CONSTRAINT orders_number_key UNIQUE (number);
