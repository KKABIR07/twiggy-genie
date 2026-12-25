use axum::{
    Json,
    extract::{FromRequest, Request, rejection::JsonRejection},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::de::DeserializeOwned;
use serde_json::json;

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0}")]
    Invalid(String),
    #[error("Sign in with a valid bearer token.")]
    Unauthorized,
    #[error("Email or password is incorrect.")]
    BadCredentials,
    #[error("An account with this email already exists.")]
    EmailTaken,
    #[error("{0}")]
    NotFound(String),
    /// A business or safety rule refused the request.
    #[error("{message}")]
    Rule { code: &'static str, message: String },
    #[error("Too many requests. Try again in a minute.")]
    RateLimited,
    #[error("Something went wrong. Please try again.")]
    Internal(String),
}

impl AppError {
    pub fn rule(code: &'static str, message: impl Into<String>) -> Self {
        Self::Rule { code, message: message.into() }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Self::Invalid(_) => "INVALID_INPUT",
            Self::Unauthorized => "UNAUTHORIZED",
            Self::BadCredentials => "BAD_CREDENTIALS",
            Self::EmailTaken => "EMAIL_TAKEN",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Rule { code, .. } => code,
            Self::RateLimited => "RATE_LIMITED",
            Self::Internal(_) => "INTERNAL",
        }
    }

    fn status(&self) -> StatusCode {
        match self {
            Self::Invalid(_) => StatusCode::BAD_REQUEST,
            Self::Unauthorized | Self::BadCredentials => StatusCode::UNAUTHORIZED,
            Self::EmailTaken => StatusCode::CONFLICT,
            Self::NotFound(_) => StatusCode::NOT_FOUND,
            Self::Rule { .. } => StatusCode::UNPROCESSABLE_ENTITY,
            Self::RateLimited => StatusCode::TOO_MANY_REQUESTS,
            Self::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}

impl From<sqlx::Error> for AppError {
    fn from(error: sqlx::Error) -> Self {
        // PostgreSQL text cannot hold a zero byte, so this is the caller's mistake.
        if error.as_database_error().and_then(|e| e.code()).is_some_and(|c| c == "22021") {
            return Self::Invalid("text must not contain a zero byte".into());
        }
        Self::Internal(error.to_string())
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        if let Self::Internal(detail) = &self {
            tracing::error!(%detail, "request failed");
        }
        let body = json!({ "error": { "code": self.code(), "message": self.to_string() } });
        let mut response = (self.status(), Json(body)).into_response();
        if self.status() == StatusCode::UNAUTHORIZED {
            response
                .headers_mut()
                .insert("www-authenticate", "Bearer".parse().expect("static header"));
        }
        response
    }
}

/// JSON body whose parse failures use the same error shape as everything else.
pub struct Body<T>(pub T);

impl<S: Send + Sync, T: DeserializeOwned> FromRequest<S> for Body<T> {
    type Rejection = AppError;

    async fn from_request(req: Request, state: &S) -> Result<Self, AppError> {
        Json::<T>::from_request(req, state)
            .await
            .map(|Json(value)| Self(value))
            .map_err(|e: JsonRejection| AppError::Invalid(e.body_text()))
    }
}
