//! Talking to Colima by running its command-line tool.
//!
//! Colima has no API of its own, so we do what you'd do in a terminal:
//! run `colima list --json` / `colima status --json` and parse the output.

use std::path::PathBuf;
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult, ErrorKind};

/// Apps launched from Finder get a minimal PATH (no Homebrew), so we add the
/// usual install locations ourselves. Colima itself also shells out to
/// `limactl` and `docker`, so the child process needs this PATH too.
const EXTRA_PATHS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"];

/// Build a PATH value: our extra locations first, then whatever we inherited.
fn search_path() -> String {
    let mut parts: Vec<String> = EXTRA_PATHS.iter().map(|s| s.to_string()).collect();
    if let Ok(home) = std::env::var("HOME") {
        parts.push(format!("{home}/.nix-profile/bin"));
        parts.push(format!("{home}/.local/bin"));
    }
    if let Ok(existing) = std::env::var("PATH") {
        parts.push(existing);
    }
    parts.join(":")
}

/// Find a program by name in our search path.
pub fn find_binary(name: &str) -> Option<PathBuf> {
    search_path()
        .split(':')
        .map(|dir| PathBuf::from(dir).join(name))
        .find(|p| p.is_file())
}

/// Find the `colima` executable, or explain that it's missing.
fn colima_binary() -> AppResult<PathBuf> {
    find_binary("colima").ok_or_else(|| {
            AppError::new(
                ErrorKind::ColimaNotFound,
            "Couldn't find the `colima` command. Install it with `brew install colima docker`.",
        )
    })
}

/// Run `colima <args>` and return stdout. A non-zero exit becomes an error
/// carrying colima's own message.
fn run_colima(args: &[&str]) -> AppResult<String> {
    let output = Command::new(colima_binary()?)
        .args(args)
        .env("PATH", search_path())
        .output()
        .map_err(|e| AppError::new(ErrorKind::Other, format!("Failed to run colima: {e}")))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).into_owned())
    } else {
        // colima prints its errors to stderr, often as log lines like
        // `time="..." level=fatal msg="colima is not running"`.
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = stderr
            .lines()
            .filter(|l| l.contains("msg="))
            .map(clean_log_line)
            .last()
            .unwrap_or_else(|| stderr.trim().to_string());
        let kind = if message.contains("not running") {
            ErrorKind::ColimaNotRunning
        } else {
            ErrorKind::Other
        };
        Err(AppError::new(kind, message))
    }
}

/// One Colima instance ("profile"), as printed by `colima list --json`.
/// Memory and disk are in bytes.
#[derive(Debug, Deserialize, Serialize)]
pub struct Instance {
    pub name: String,
    pub status: String,
    #[serde(default)]
    pub arch: String,
    #[serde(default)]
    pub cpus: u32,
    #[serde(default)]
    pub memory: u64,
    #[serde(default)]
    pub disk: u64,
    #[serde(default)]
    pub runtime: String,
    #[serde(default)]
    pub address: String,
}

/// Extra details for a *running* instance, from `colima status --json`.
#[derive(Debug, Deserialize, Serialize)]
pub struct Status {
    #[serde(default)]
    pub driver: String,
    #[serde(default)]
    pub mount_type: String,
    #[serde(default)]
    pub docker_socket: String,
    #[serde(default)]
    pub kubernetes: bool,
}

/// All Colima instances. `colima list --json` prints one JSON object per line.
pub fn list_instances() -> AppResult<Vec<Instance>> {
    run_colima(&["list", "--json"])?
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| {
            serde_json::from_str(l).map_err(|e| {
                AppError::new(ErrorKind::Other, format!("Unexpected colima output: {e}"))
            })
        })
        .collect()
}

/// Details for one running profile. Fails with `ColimaNotRunning` if stopped.
pub fn status(profile: &str) -> AppResult<Status> {
    let out = run_colima(&["status", "-p", profile, "--json"])?;
    serde_json::from_str(&out)
        .map_err(|e| AppError::new(ErrorKind::Other, format!("Unexpected colima output: {e}")))
}

/// Where Colima keeps its files: $COLIMA_HOME, or ~/.colima.
fn colima_home() -> PathBuf {
    if let Ok(dir) = std::env::var("COLIMA_HOME") {
        return PathBuf::from(dir);
    }
    PathBuf::from(std::env::var("HOME").unwrap_or_default()).join(".colima")
}

/// The Docker socket for a profile, without running any command.
/// Colima always puts it at `<colima home>/<profile>/docker.sock`.
pub fn docker_socket_path(profile: &str) -> PathBuf {
    colima_home().join(profile).join("docker.sock")
}

/// Turn colima's log format (`time="..." level=info msg="starting colima"`)
/// into just the message. Other lines are returned unchanged.
pub fn clean_log_line(line: &str) -> String {
    match line.split_once("msg=") {
        Some((_, msg)) => msg.trim().trim_matches('"').replace("\\\"", "\""),
        None => line.to_string(),
    }
}

/// Events sent to the UI while a long colima command runs.
#[derive(Serialize, Clone)]
#[serde(tag = "event", content = "data", rename_all = "snake_case")]
pub enum ColimaEvent {
    Line(String),
    Done { success: bool },
}

/// Run `colima start|stop|restart -p <profile>`, sending each output line to
/// `on_event` as it appears. These commands can take a minute or more.
/// Blocking: call it from a background thread.
pub fn run_streaming(
    action: &str,
    profile: &str,
    on_event: impl Fn(ColimaEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    use std::sync::Arc;

    if !matches!(action, "start" | "stop" | "restart") {
        return Err(AppError::new(ErrorKind::Other, format!("Unknown colima action: {action}")));
    }
    let mut child = Command::new(colima_binary()?)
        .args([action, "-p", profile])
        .env("PATH", search_path())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| AppError::new(ErrorKind::Other, format!("Failed to run colima: {e}")))?;

    // colima writes progress to stderr; read stdout and stderr on separate
    // threads so neither pipe fills up and blocks the process.
    let on_event = Arc::new(on_event);
    let last_line = Arc::new(std::sync::Mutex::new(String::new()));
    let readers: Vec<_> = [
        child.stdout.take().map(|s| Box::new(s) as Box<dyn std::io::Read + Send>),
        child.stderr.take().map(|s| Box::new(s) as Box<dyn std::io::Read + Send>),
    ]
    .into_iter()
    .flatten()
    .map(|pipe| {
        let on_event = on_event.clone();
        let last_line = last_line.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(pipe).lines().map_while(Result::ok) {
                let line = clean_log_line(&line);
                *last_line.lock().unwrap() = line.clone();
                on_event(ColimaEvent::Line(line));
            }
        })
    })
    .collect();
    for r in readers {
        let _ = r.join();
    }

    let status = child
        .wait()
        .map_err(|e| AppError::new(ErrorKind::Other, format!("colima failed: {e}")))?;
    on_event(ColimaEvent::Done { success: status.success() });
    if status.success() {
        Ok(())
    } else {
        let last = last_line.lock().unwrap().clone();
        Err(AppError::new(ErrorKind::Other, format!("colima {action} failed: {last}")))
    }
}
