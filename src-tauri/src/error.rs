//! One error type for every command, so the UI can tell *why* something
//! failed (e.g. "Colima isn't running") rather than just showing a raw message.

use serde::Serialize;

/// What kind of failure happened. The frontend switches on this to pick a
/// friendly empty/error state.
#[derive(Debug, Serialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    /// The `colima` program couldn't be found on this Mac.
    ColimaNotFound,
    /// Colima is installed but the requested profile isn't running.
    ColimaNotRunning,
    /// We couldn't reach the Docker socket (VM stopped, socket missing, ...).
    DockerUnreachable,
    /// Anything else.
    Other,
}

/// Sent to the frontend as `{ "kind": "...", "message": "..." }`.
#[derive(Debug, Serialize)]
pub struct AppError {
    pub kind: ErrorKind,
    pub message: String,
}

impl AppError {
    pub fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        Self { kind, message: message.into() }
    }
}

/// Lets us write `docker_call().await?` and have bollard errors converted
/// automatically. Connection-level failures become `DockerUnreachable`.
impl From<bollard::errors::Error> for AppError {
    fn from(err: bollard::errors::Error) -> Self {
        use bollard::errors::Error as E;
        let kind = match &err {
            E::HyperResponseError { .. }
            | E::IOError { .. }
            | E::HyperLegacyError { .. }
            | E::SocketNotFoundError(_)
            | E::RequestTimeoutError => ErrorKind::DockerUnreachable,
            _ => ErrorKind::Other,
        };
        AppError::new(kind, err.to_string())
    }
}

pub type AppResult<T> = Result<T, AppError>;
