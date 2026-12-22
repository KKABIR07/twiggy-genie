//! Settings come from the environment. `APP_ENV` selects the `TEST_`, `DEV_` or `PROD_` group.

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("APP_ENV must be TEST, DEV or PROD")]
    BadEnvironment,
    #[error("missing required setting {0}")]
    Missing(String),
}

pub struct Config {
    pub database_url: String,
    pub api_addr: String,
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
            get(&name)
                .filter(|v| !v.trim().is_empty())
                .ok_or(ConfigError::Missing(name))
        };
        Ok(Self {
            database_url: required("DATABASE_URL")?,
            api_addr: required("API_ADDR")?,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn load(vars: &[(&str, &str)]) -> Result<Config, ConfigError> {
        Config::from_lookup(|k| {
            vars.iter()
                .find(|(n, _)| *n == k)
                .map(|(_, v)| v.to_string())
        })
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
    fn rejects_unknown_environment_and_blank_values() {
        assert!(matches!(
            load(&[("APP_ENV", "dev")]),
            Err(ConfigError::BadEnvironment)
        ));
        assert!(matches!(
            load(&[("APP_ENV", "PROD"), ("PROD_DATABASE_URL", " ")]),
            Err(ConfigError::Missing(name)) if name == "PROD_DATABASE_URL"
        ));
    }
}
