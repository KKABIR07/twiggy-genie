-- One rating per delivered order. Kept apart from orders so that no AI client is ever sent a comment.
CREATE TABLE feedback (
    order_id   uuid PRIMARY KEY REFERENCES orders ON DELETE CASCADE,
    stars      smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment    text NOT NULL DEFAULT '' CHECK (char_length(comment) <= 500),
    updated_at timestamptz NOT NULL DEFAULT now()
);
