-- How to reach the person who orders. Kept apart from users.email, which means "has an account".
CREATE TABLE contacts (
    user_id    uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
    email      text NOT NULL,
    phone      text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- The contact as it was when the order was placed. Never sent to an AI client or shown on a receipt.
CREATE TABLE order_contacts (
    order_id uuid PRIMARY KEY REFERENCES orders ON DELETE CASCADE,
    email    text NOT NULL,
    phone    text NOT NULL
);
CREATE INDEX order_contacts_email_idx ON order_contacts (email);

-- Emails to send. Written together with the order, so none is lost and none slows an order down.
CREATE TABLE order_mail (
    order_id    uuid NOT NULL REFERENCES order_contacts ON DELETE CASCADE,
    kind        text NOT NULL CHECK (kind IN ('placed', 'delivered')),
    due_at      timestamptz NOT NULL,
    next_try_at timestamptz NOT NULL,
    attempts    smallint NOT NULL DEFAULT 0,
    sent_at     timestamptz,
    failed_at   timestamptz,
    PRIMARY KEY (order_id, kind)
);
CREATE INDEX order_mail_waiting_idx ON order_mail (next_try_at) WHERE sent_at IS NULL AND failed_at IS NULL;
CREATE INDEX order_mail_sent_idx ON order_mail (sent_at) WHERE sent_at IS NOT NULL;
