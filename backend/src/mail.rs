//! Sends the queued order emails. Orders never wait for this: they only add rows to `order_mail`.

use crate::{
    commerce::{self, Order},
    config::MailConfig,
    error::AppError,
    feedback,
};
use lettre::{
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
    message::{Mailbox, MultiPart},
    transport::smtp::{
        authentication::Credentials,
        client::{Certificate, Tls, TlsParameters},
    },
};
use sqlx::PgPool;
use std::{sync::Arc, time::Duration};
use uuid::Uuid;

const POLL: Duration = Duration::from_secs(5);
/// The mail library limits only connecting. Without this, a server that goes silent would stop all mail.
const SEND_LIMIT: Duration = Duration::from_secs(60);
const MAX_ATTEMPTS: i16 = 5;
/// Anyone can type any address, so no address and no day gets more than this.
const PER_ADDRESS_PER_DAY: i64 = 20;
/// Below the 200 a day that our mail server accepts from one mailbox.
const PER_DAY: i64 = 180;

type BoxError = Box<dyn std::error::Error + Send + Sync>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Placed,
    Delivered,
    Cancelled,
}

pub struct OrderMail {
    pub to: String,
    pub kind: Kind,
    pub order: Order,
    /// Lets the reader rate the order without signing in. Only once it is delivered.
    pub rate: Option<String>,
}

pub struct SendError {
    /// The server refused for good, so trying again is pointless.
    pub permanent: bool,
    /// For the log. Must not contain the address.
    pub reason: String,
}

/// Sends every email that is due, once each. Returns how many were sent.
pub async fn send_due<F>(pool: &PgPool, send: impl Fn(OrderMail) -> F) -> Result<usize, AppError>
where
    F: Future<Output = Result<(), SendError>>,
{
    let mut sent = 0;
    while let Some((order_id, user, to, kind, attempts)) = claim(pool).await? {
        let order = commerce::load_order(&mut *pool.acquire().await?, user, Some(order_id)).await?;
        let number = order.order_number.clone();
        let mail_kind = match kind.as_str() {
            "placed" => Kind::Placed,
            "delivered" => Kind::Delivered,
            _ => Kind::Cancelled,
        };
        let rate = match mail_kind {
            Kind::Placed | Kind::Cancelled => None,
            Kind::Delivered => Some(feedback::new_link(pool, order_id).await?),
        };
        let done = match send(OrderMail { to, kind: mail_kind, order, rate }).await {
            Ok(()) => {
                tracing::info!(order = %number, %kind, "order email sent");
                sent += 1;
                "UPDATE order_mail SET sent_at = now() WHERE order_id = $1 AND kind = $2"
            }
            Err(e) => {
                tracing::warn!(order = %number, %kind, attempts, reason = %e.reason, "order email not sent");
                if !e.permanent && attempts < MAX_ATTEMPTS {
                    continue;
                }
                "UPDATE order_mail SET failed_at = now() WHERE order_id = $1 AND kind = $2"
            }
        };
        sqlx::query(done).bind(order_id).bind(&kind).execute(pool).await?;
    }
    Ok(sent)
}

/// Takes the next email. Its next try is set before sending, so a crash cannot repeat it at once.
/// Mail over two hours old is left alone: late news of an order only confuses. All tries fit in that time.
async fn claim(pool: &PgPool) -> Result<Option<(Uuid, Uuid, String, String, i16)>, AppError> {
    let row = sqlx::query_as(
        r"UPDATE order_mail m
          SET attempts = m.attempts + 1,
              next_try_at = now() + make_interval(mins => power(3, m.attempts)::int)
          FROM order_contacts c JOIN orders o ON o.id = c.order_id
          WHERE c.order_id = m.order_id AND (m.order_id, m.kind) = (
            SELECT w.order_id, w.kind FROM order_mail w
            JOIN order_contacts wc USING (order_id) JOIN orders wo ON wo.id = w.order_id
            WHERE w.sent_at IS NULL AND w.failed_at IS NULL AND w.next_try_at <= now()
              AND w.attempts < $1 AND w.due_at > now() - interval '2 hours'
              -- Once cancelled, only the email that says so.
              AND (w.kind = 'cancelled') = (wo.cancelled_at IS NOT NULL)
              -- Reserved names that can never receive mail. Our own tests use them.
              AND wc.email !~ '[@.](example\.(com|net|org)|example|test|invalid|localhost)$'
              AND (SELECT count(*) FROM order_mail s JOIN order_contacts sc USING (order_id)
                   WHERE sc.email = wc.email AND s.sent_at > now() - interval '1 day') < $2
              AND (SELECT count(*) FROM order_mail WHERE sent_at > now() - interval '1 day') < $3
            ORDER BY w.next_try_at LIMIT 1 FOR UPDATE OF w SKIP LOCKED)
          RETURNING m.order_id, o.user_id, c.email, m.kind, m.attempts",
    )
    .bind(MAX_ATTEMPTS)
    .bind(PER_ADDRESS_PER_DAY)
    .bind(PER_DAY)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Subject, plain text and HTML.
fn write(mail: &OrderMail, site: &str) -> (String, String, String) {
    let OrderMail { kind, order, rate, .. } = mail;
    let Order { order_number: number, restaurant_name: place, total, .. } = order;
    // After the #, so that the secret stays in the browser and out of every server log.
    let secret = rate.as_ref().map(|r| format!("#rate={r}")).unwrap_or_default();
    let link = format!("{site}/order/{}{secret}", order.order_id);
    let (subject, title, lead, button) = match kind {
        Kind::Placed => (
            format!("Order {number} is placed"),
            "Your order is placed",
            // Not the delivery address: people type it freely, and this may go to a stranger.
            format!("{place} has your order."),
            "Track your order",
        ),
        Kind::Delivered => (
            format!("Order {number} is delivered"),
            "Your order is delivered",
            format!("Your food from {place} has arrived. How was it?"),
            "Rate your order",
        ),
        Kind::Cancelled => (
            format!("Order {number} is cancelled"),
            "Your order is cancelled",
            format!("{place} will not make this order, and nothing is on its way."),
            "See the cancelled order",
        ),
    };
    let note = "Twiggy Genie is a demo. The order is simulated: no food is cooked and nothing is charged. You got this email because this address was given for the order.";
    let lines: Vec<(String, i32)> = order
        .items
        .iter()
        .map(|i| (format!("{} × {}", i.quantity, i.name), i.unit_price * i.quantity))
        .collect();
    let list: String = lines.iter().map(|(name, price)| format!("{name}: ₹{price}\n")).collect();
    let text = format!(
        "{title}\n\n{lead}\n\nOrder {number}\n{list}Total: ₹{total}\n\n{button}: {link}\n\n{note}\n"
    );
    let rows: String = lines
        .iter()
        .map(|(name, price)| {
            format!(
                "<tr><td style=\"padding:6px 0\">{}</td><td align=\"right\">₹{price}</td></tr>",
                escape(name)
            )
        })
        .collect();
    let html = format!(
        "<!doctype html><html lang=\"en\"><body style=\"margin:0;padding:24px;background:#f6f1ea;color:#2a1a12;font-family:Arial,sans-serif;font-size:16px;line-height:1.5\">\
<div style=\"max-width:520px;margin:auto;padding:24px;background:#ffffff;border-radius:12px\">\
<h1 style=\"margin:0 0 8px;font-size:24px\">{title}</h1><p>{}</p><p><b>Order {number}</b></p>\
<table width=\"100%\" style=\"border-collapse:collapse\">{rows}<tr><td style=\"padding:10px 0;border-top:1px solid #dddddd\"><b>Total</b></td><td align=\"right\" style=\"border-top:1px solid #dddddd\"><b>₹{total}</b></td></tr></table>\
<p><a href=\"{link}\" style=\"display:inline-block;padding:12px 18px;background:#8a2f12;color:#ffffff;border-radius:8px;text-decoration:none\">{button}</a></p>\
<p style=\"font-size:13px;color:#6b5a50\">{note}</p></div></body></html>",
        escape(&lead)
    );
    (subject, text, html)
}

pub struct Mailer {
    smtp: AsyncSmtpTransport<Tokio1Executor>,
    from: Mailbox,
    site: String,
}

impl Mailer {
    pub fn new(config: MailConfig) -> Result<Self, BoxError> {
        let mut tls = TlsParameters::builder(config.tls_name);
        if let Some(body) = config.ca_cert {
            // Our mail server signs its own certificate, so exactly that one is trusted.
            let pem = format!("-----BEGIN CERTIFICATE-----\n{body}\n-----END CERTIFICATE-----\n");
            tls = tls.add_root_certificate(Certificate::from_pem(pem.as_bytes())?);
        }
        let smtp = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(config.host)
            .port(config.port)
            .tls(Tls::Required(tls.build()?))
            .credentials(Credentials::new(config.user, config.pass))
            .timeout(Some(Duration::from_secs(20)))
            .build();
        Ok(Self { smtp, from: config.from.parse()?, site: config.site })
    }

    fn message(&self, mail: &OrderMail) -> Result<Message, BoxError> {
        let (subject, text, html) = write(mail, &self.site);
        // The same id if it is ever sent twice, so mail programs can drop the copy.
        let id = format!("<{}.{:?}@{}>", mail.order.order_id, mail.kind, self.from.email.domain());
        Ok(Message::builder()
            .from(self.from.clone())
            .to(mail.to.parse()?)
            .subject(subject)
            .message_id(Some(id))
            .multipart(MultiPart::alternative_plain_html(text, html))?)
    }

    async fn send(&self, mail: OrderMail) -> Result<(), SendError> {
        let message = self.message(&mail).map_err(|_| SendError {
            permanent: true,
            reason: "the message could not be built".into(),
        })?;
        // The server's own words can repeat the address, so only its code is kept.
        let sending = tokio::time::timeout(SEND_LIMIT, self.smtp.send(message));
        let Ok(answer) = sending.await else {
            return Err(SendError { permanent: false, reason: "timed out".into() });
        };
        answer.map(|_| ()).map_err(|e| SendError {
            // A refused login is a mistake in our settings and gets fixed, so those are tried again.
            permanent: e.is_permanent() && e.status().is_none_or(|s| s.to_string() != "535"),
            reason: e.status().map_or_else(
                || if e.is_timeout() { "timed out".into() } else { "no connection".into() },
                |code| format!("the mail server answered {code}"),
            ),
        })
    }

    /// Runs until the process ends.
    pub async fn run(self, pool: PgPool) {
        match tokio::time::timeout(SEND_LIMIT, self.smtp.test_connection()).await {
            Ok(Ok(true)) => tracing::info!("order emails are on"),
            _ => tracing::error!("the mail server did not accept us; order emails will be retried"),
        }
        let mailer = Arc::new(self);
        let send = |mail| {
            let mailer = mailer.clone();
            async move { mailer.send(mail).await }
        };
        loop {
            if let Err(error) = send_due(&pool, send).await {
                tracing::error!(%error, "order emails could not be read");
            }
            tokio::time::sleep(POLL).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commerce::{OrderItem, OrderStatus};

    fn mail(kind: Kind) -> OrderMail {
        let order = Order {
            order_id: "0b0e".into(),
            order_number: "TG-100001".into(),
            status: OrderStatus::Placed,
            restaurant_id: "R001".into(),
            restaurant_name: "Dosa & Sons".into(),
            items: vec![OrderItem {
                dish_id: "D0001".into(),
                name: "Dosa".into(),
                quantity: 2,
                unit_price: 150,
            }],
            total: 300,
            deliver_to: "<b>Flat 1</b>, Pune".into(),
            eta_minutes: 30,
            placed_at: chrono::Utc::now(),
            can_cancel: true,
            history: vec![],
        };
        OrderMail { to: "asha@example.com".into(), kind, order, rate: Some("rate_x".into()) }
    }

    #[test]
    fn says_what_was_ordered_and_nothing_that_people_typed() {
        let (subject, text, html) = write(&mail(Kind::Placed), "https://x.y");
        assert_eq!(subject, "Order TG-100001 is placed");
        assert!(
            text.contains("2 × Dosa: ₹300") && text.contains("https://x.y/order/0b0e#rate=rate_x")
        );
        assert!(
            !html.contains("Flat 1")
                && !text.contains("Flat 1")
                && html.contains("Dosa &amp; Sons")
        );
        assert!(text.contains("simulated") && html.contains("simulated"));
    }

    #[tokio::test]
    async fn a_silent_mail_server_does_not_stop_the_queue() {
        // Accepts connections and never says a word.
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = server.local_addr().unwrap().port();
        let mailer = Mailer::new(MailConfig {
            host: "127.0.0.1".into(),
            port,
            tls_name: "localhost".into(),
            ca_cert: None,
            user: "u".into(),
            pass: "p".into(),
            from: "orders@example.org".into(),
            site: "https://x.y".into(),
        })
        .unwrap();
        let sending = tokio::spawn(async move { mailer.send(mail(Kind::Placed)).await });
        let (_open, _) = server.accept().await.unwrap();
        // Skips the minute instead of waiting for it.
        tokio::time::pause();
        let error = sending.await.unwrap().unwrap_err();
        assert!(!error.permanent && error.reason == "timed out");
    }

    #[tokio::test]
    async fn builds_a_message_with_a_fixed_id() {
        let mailer = Mailer::new(MailConfig {
            host: "127.0.0.1".into(),
            port: 587,
            tls_name: "localhost".into(),
            ca_cert: None,
            user: "u".into(),
            pass: "p".into(),
            from: "Twiggy Genie <orders@example.org>".into(),
            site: "https://x.y".into(),
        })
        .unwrap();
        let raw = mailer.message(&mail(Kind::Delivered)).unwrap().formatted();
        let raw = String::from_utf8(raw).unwrap();
        assert!(raw.contains("Message-ID: <0b0e.Delivered@example.org>"), "{raw}");
        assert!(raw.contains("Subject: Order TG-100001 is delivered"));
    }
}
