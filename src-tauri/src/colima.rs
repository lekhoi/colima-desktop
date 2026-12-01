//! Talking to Colima by running its command-line tool.
//!
//! Colima has no API of its own, so we do what you'd do in a terminal:
//! run `colima list --json` / `colima status --json` and parse the output.
//! Which `colima` (the app's own or a Homebrew one) is decided in `runtime.rs`.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult, ErrorKind};
use crate::runtime;

/// Run `colima <args>` and return stdout. A non-zero exit becomes an error
/// carrying colima's own message.
fn run_colima(args: &[&str]) -> AppResult<String> {
    let output = runtime::colima_command()?
        .args(args)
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

/// The Docker socket for a profile, without running any command.
/// Colima always puts it at `<colima home>/<profile>/docker.sock`.
/// (The default profile's folder is called `default`.)
pub fn docker_socket_path(profile: &str) -> PathBuf {
    runtime::colima_home().join(profile).join("docker.sock")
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
    if !matches!(action, "start" | "stop" | "restart") {
        return Err(AppError::new(ErrorKind::Other, format!("Unknown colima action: {action}")));
    }
    run_streaming_args(&[action, "-p", profile], on_event)
}

/// Run `colima <args>`, sending each output line to `on_event` as it appears.
/// Blocking: call it from a background thread.
pub fn run_streaming_args(
    args: &[&str],
    on_event: impl Fn(ColimaEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    run_streaming_inner(args, false, on_event)
}

/// Process group of the colima command `cancel_cancellable` would stop.
static CANCELLABLE: std::sync::Mutex<Option<u32>> = std::sync::Mutex::new(None);

/// Like `run_streaming_args`, but `cancel_cancellable()` can stop it (used
/// for the first `colima start` in the setup wizard). colima runs in its own
/// process group so the limactl it starts is stopped with it.
pub fn run_streaming_cancellable(
    args: &[&str],
    on_event: impl Fn(ColimaEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    let result = run_streaming_inner(args, true, on_event);
    *CANCELLABLE.lock().unwrap() = None;
    result
}

/// Stop the command `run_streaming_cancellable` is running, if any.
/// Returns true if there was one.
pub fn cancel_cancellable() -> bool {
    let Some(pgid) = CANCELLABLE.lock().unwrap().take() else { return false };
    // Negative pid: the whole process group.
    let _ = std::process::Command::new("/bin/kill").args(["-TERM", &format!("-{pgid}")]).status();
    true
}

fn run_streaming_inner(
    args: &[&str],
    cancellable: bool,
    on_event: impl Fn(ColimaEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    use std::io::{BufRead, BufReader};
    use std::os::unix::process::CommandExt;
    use std::process::Stdio;
    use std::sync::Arc;

    let action = args.first().copied().unwrap_or_default();
    let mut cmd = runtime::colima_command()?;
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if cancellable {
        cmd.process_group(0);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| AppError::new(ErrorKind::Other, format!("Failed to run colima: {e}")))?;
    if cancellable {
        *CANCELLABLE.lock().unwrap() = Some(child.id());
    }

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
