-- The private link in a delivered email. Whoever has it may rate that one order. Only its hash is kept.
CREATE TABLE rate_links (
    token_hash bytea PRIMARY KEY,
    order_id   uuid NOT NULL REFERENCES orders ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rate_links_order_idx ON rate_links (order_id);
