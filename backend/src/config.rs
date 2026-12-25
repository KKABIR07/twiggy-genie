//! Settings come from the environment. `APP_ENV` selects the `TEST_`, `DEV_` or `PROD_` group.

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("APP_ENV must be TEST, DEV or PROD")]
    BadEnvironment,
    #[error("missing required setting {0}")]
    Missing(String),
    #[error("{0} must be a port number")]
    BadPort(String),
}

/// The mail server that sends order emails.
pub struct MailConfig {
    pub host: String,
    pub port: u16,
    /// The name in its certificate, when `host` is an address.
    pub tls_name: String,
    /// Its certificate, if it signs its own: the PEM text without the first and last line.
    pub ca_cert: Option<String>,
    pub user: String,
    pub pass: String,
    pub from: String,
    /// Public address of the website, for links.
    pub site: String,
}

pub struct Config {
    pub database_url: String,
    pub api_addr: String,
    /// None when no mail server is set. Orders work the same without one.
    pub mail: Option<MailConfig>,
}

impl Config {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    fn from_lookup(get: impl Fn(&str) -> Option<String>) -> Result<Self, ConfigError> {
        let env = get("APP_ENV")
            .filter(|e| matches!(e.as_str(), "TEST" | "DEV" | "PROD"))
            .ok_or(ConfigError::BadEnvironment)?;
        let required = |key: &str| {
            let name = format!("{env}_{key}");
            get(&name).filter(|v| !v.trim().is_empty()).ok_or(ConfigError::Missing(name))
        };
        let optional = |key: &str| required(key).ok();
        // Once there is a host, a missing password is a mistake and must not pass quietly.
        let mail = match optional("SMTP_HOST") {
            None => None,
            Some(host) => Some(MailConfig {
                port: match optional("SMTP_PORT") {
                    None => 587,
                    Some(p) => {
                        p.parse().map_err(|_| ConfigError::BadPort(format!("{env}_SMTP_PORT")))?
                    }
                },
                tls_name: optional("SMTP_TLS_NAME").unwrap_or_else(|| host.clone()),
                ca_cert: optional("SMTP_CA_CERT"),
                user: required("SMTP_USER")?,
                pass: required("SMTP_PASS")?,
                from: required("MAIL_FROM")?,
                site: required("SITE_URL")?.trim_end_matches('/').to_string(),
                host,
            }),
        };
        Ok(Self { database_url: required("DATABASE_URL")?, api_addr: required("API_ADDR")?, mail })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(vars: &[(&str, &str)]) -> Result<Config, ConfigError> {
        Config::from_lookup(|k| vars.iter().find(|(n, _)| *n == k).map(|(_, v)| v.to_string()))
    }

    #[test]
    fn uses_only_the_selected_group() {
        let cfg = load(&[
            ("APP_ENV", "DEV"),
            ("DEV_DATABASE_URL", "dev-db"),
            ("PROD_DATABASE_URL", "prod-db"),
            ("DEV_API_ADDR", "127.0.0.1:1"),
        ])
        .unwrap();
        assert_eq!(cfg.database_url, "dev-db");
    }

    #[test]
    fn mail_is_optional_but_never_half_set() {
        let base = [("APP_ENV", "DEV"), ("DEV_DATABASE_URL", "db"), ("DEV_API_ADDR", "a")];
        assert!(load(&base).unwrap().mail.is_none());
        let with = |more: &[(&str, &str)]| load(&[&base[..], more].concat());
        assert!(with(&[("DEV_SMTP_HOST", "")]).unwrap().mail.is_none());
        assert!(matches!(
            with(&[("DEV_SMTP_HOST", "h"), ("DEV_SMTP_USER", "u")]),
            Err(ConfigError::Missing(name)) if name == "DEV_SMTP_PASS"
        ));
    }

    #[test]
    fn rejects_unknown_environment_and_blank_values() {
        assert!(matches!(load(&[("APP_ENV", "dev")]), Err(ConfigError::BadEnvironment)));
        assert!(matches!(
            load(&[("APP_ENV", "PROD"), ("PROD_DATABASE_URL", " ")]),
            Err(ConfigError::Missing(name)) if name == "PROD_DATABASE_URL"
        ));
    }
}
