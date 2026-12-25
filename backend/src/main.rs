use twiggy_backend::{config::Config, db, http, mail::Mailer};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    // Finds .env in this folder or a parent; real environment variables win.
    dotenvy::dotenv().ok();
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();

    let config = Config::from_env()?;
    let pool = db::connect(&config.database_url).await?;
    db::seed(&pool).await?;

    match config.mail {
        Some(mail) => {
            tokio::spawn(Mailer::new(mail)?.run(pool.clone()));
        }
        None => tracing::warn!("no mail server is set, so order emails are off"),
    }

    let listener = tokio::net::TcpListener::bind(&config.api_addr).await?;
    tracing::info!(addr = %config.api_addr, "backend listening");
    axum::serve(listener, http::router(pool)).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut term = signal(SignalKind::terminate()).expect("install SIGTERM handler");
        tokio::select! {
            _ = term.recv() => {}
            _ = tokio::signal::ctrl_c() => {}
        }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}
