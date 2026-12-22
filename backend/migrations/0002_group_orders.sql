-- A shared link to one user's cart. Only the hash of the link code is stored.
CREATE TABLE group_links (
    code_hash  bytea PRIMARY KEY,
    host_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX group_links_host_idx ON group_links (host_id);

-- Who added what, for display only. The cart itself stays the source of truth.
CREATE TABLE group_adds (
    id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code_hash bytea NOT NULL REFERENCES group_links ON DELETE CASCADE,
    friend    text NOT NULL,
    dish_id   text NOT NULL REFERENCES dishes,
    quantity  integer NOT NULL CHECK (quantity > 0),
    added_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX group_adds_code_idx ON group_adds (code_hash);
