-- A cancelled order is confirmed by email too.
ALTER TABLE order_mail DROP CONSTRAINT order_mail_kind_check;
ALTER TABLE order_mail ADD CONSTRAINT order_mail_kind_check CHECK (kind IN ('placed', 'delivered', 'cancelled'));
