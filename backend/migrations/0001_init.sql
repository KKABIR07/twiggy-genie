CREATE TABLE users (
    id            uuid PRIMARY KEY,
    email         text UNIQUE,
    password_hash text,
    is_test       boolean NOT NULL DEFAULT false,
    created_at    timestamptz NOT NULL DEFAULT now(),
    CHECK (is_test OR (email IS NOT NULL AND password_hash IS NOT NULL))
);

CREATE TABLE profiles (
    user_id      uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    diet         text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
    allergens    text[] NOT NULL DEFAULT '{}',
    city         text NOT NULL,
    address_line text NOT NULL,
    lat          double precision NOT NULL,
    lng          double precision NOT NULL,
    budget       integer NOT NULL DEFAULT 500 CHECK (budget > 0)
);

-- Only SHA-256 hashes of tokens are stored.
CREATE TABLE tokens (
    token_hash bytea PRIMARY KEY,
    user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('session', 'mcp')),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX tokens_user_idx ON tokens (user_id);

CREATE TABLE restaurants (
    id          text PRIMARY KEY,
    name        text NOT NULL,
    city        text NOT NULL,
    cuisine     text NOT NULL,
    description text NOT NULL, -- untrusted: never return this to an AI client
    lat         double precision NOT NULL,
    lng         double precision NOT NULL,
    rating      double precision NOT NULL,
    open_hours  text NOT NULL,
    is_open     boolean NOT NULL,
    price_band  integer NOT NULL
);
CREATE INDEX restaurants_city_idx ON restaurants (city, cuisine);

CREATE TABLE dishes (
    id            text PRIMARY KEY,
    restaurant_id text NOT NULL REFERENCES restaurants,
    name          text NOT NULL,
    veg_type      text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
    jain_friendly boolean NOT NULL,
    spice_level   integer NOT NULL,
    allergens     text[] NOT NULL,
    price         integer NOT NULL CHECK (price > 0),
    prep_minutes  integer NOT NULL,
    rating        double precision NOT NULL
);
CREATE INDEX dishes_restaurant_idx ON dishes (restaurant_id);

-- version increases on every change, which voids earlier confirmations.
CREATE TABLE carts (
    user_id       uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    restaurant_id text REFERENCES restaurants,
    version       bigint NOT NULL DEFAULT 0,
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE cart_items (
    user_id  uuid NOT NULL REFERENCES carts ON DELETE CASCADE,
    dish_id  text NOT NULL REFERENCES dishes,
    quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 50),
    PRIMARY KEY (user_id, dish_id)
);

CREATE TABLE confirmations (
    id_hash      bytea PRIMARY KEY,
    user_id      uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    cart_version bigint NOT NULL,
    total        integer NOT NULL,
    stage        smallint NOT NULL CHECK (stage IN (1, 2)), -- 2 = second yes above the limit
    expires_at   timestamptz NOT NULL,
    consumed_at  timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX confirmations_user_idx ON confirmations (user_id);

-- Status is derived from placed_at and cancelled_at, so it survives restarts.
CREATE TABLE orders (
    id                uuid PRIMARY KEY,
    user_id           uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    restaurant_id     text NOT NULL REFERENCES restaurants,
    confirmation_hash bytea NOT NULL UNIQUE,
    total             integer NOT NULL,
    address_line      text NOT NULL,
    eta_minutes       integer NOT NULL,
    placed_at         timestamptz NOT NULL DEFAULT now(),
    cancelled_at      timestamptz
);
CREATE INDEX orders_user_idx ON orders (user_id, placed_at DESC);
CREATE TABLE order_items (
    order_id   uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    dish_id    text NOT NULL REFERENCES dishes,
    name       text NOT NULL,
    unit_price integer NOT NULL,
    quantity   integer NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, dish_id)
);
