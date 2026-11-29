//! Streaming container logs to the UI.
//!
//! The UI passes a Tauri `Channel`; we push batches of log lines into it as
//! Docker sends them. With `follow`, the stream stays open (like
//! `docker logs -f`) until the UI calls `stop_logs` or the container exits.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use bollard::container::LogOutput;
use bollard::query_parameters::LogsOptions;
use futures_util::StreamExt;
use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::ipc::Channel;

use crate::docker::connect_with_timeout;
use crate::error::AppResult;

/// One line of output.
#[derive(Serialize, Clone)]
pub struct LogLine {
    /// "stdout" or "stderr"
    pub stream: &'static str,
    pub text: String,
}

/// What we send down the channel.
#[derive(Serialize, Clone)]
#[serde(tag = "event", content = "data", rename_all = "snake_case")]
pub enum LogEvent {
    Lines(Vec<LogLine>),
    /// The stream finished (container stopped, or not following). `error` is set if it failed.
    End { error: Option<String> },
}

/// Open log streams, so they can be stopped. Registered as Tauri state in lib.rs.
#[derive(Default)]
pub struct LogStreams {
    next_id: AtomicU32,
    tasks: Mutex<HashMap<u32, JoinHandle<()>>>,
}

impl LogStreams {
    pub fn stop(&self, id: u32) {
        if let Some(task) = self.tasks.lock().unwrap().remove(&id) {
            task.abort();
        }
    }
}

/// Start streaming logs; returns an id to pass to `stop`.
/// `tail` is the number of past lines to include ("all" for everything).
pub fn start(
    streams: &LogStreams,
    profile: &str,
    container: String,
    tail: String,
    follow: bool,
    channel: Channel<LogEvent>,
) -> AppResult<u32> {
    // A followed log stream can stay open for hours, so no short timeout.
    let docker = connect_with_timeout(profile, 60 * 60 * 24)?;
    let id = streams.next_id.fetch_add(1, Ordering::Relaxed);

    let task = tauri::async_runtime::spawn(async move {
        let options = LogsOptions { follow, stdout: true, stderr: true, tail, ..Default::default() };
        let mut stream = docker.logs(&container, Some(options));
        // Docker may split output mid-line; keep the unfinished part per stream.
        let mut partial: [String; 2] = Default::default();

        while let Some(item) = stream.next().await {
            match item {
                Ok(output) => {
                    let (idx, name, bytes) = match output {
                        LogOutput::StdErr { message } => (1, "stderr", message),
                        LogOutput::StdOut { message } | LogOutput::Console { message } => (0, "stdout", message),
                        LogOutput::StdIn { .. } => continue,
                    };
                    partial[idx].push_str(&String::from_utf8_lossy(&bytes));
                    let lines = take_complete_lines(&mut partial[idx], name);
                    // If the UI has gone away (page closed), stop reading.
                    if !lines.is_empty() && channel.send(LogEvent::Lines(lines)).is_err() {
                        return;
                    }
                }
                Err(e) => {
                    let _ = channel.send(LogEvent::End { error: Some(e.to_string()) });
                    return;
                }
            }
        }
        // Flush anything left without a trailing newline.
        let rest: Vec<LogLine> = partial
            .iter()
            .zip(["stdout", "stderr"])
            .filter(|(p, _)| !p.is_empty())
            .map(|(p, stream)| LogLine { stream, text: p.trim_end_matches('\r').to_string() })
            .collect();
        if !rest.is_empty() {
            let _ = channel.send(LogEvent::Lines(rest));
        }
        let _ = channel.send(LogEvent::End { error: None });
    });

    streams.tasks.lock().unwrap().insert(id, task);
    Ok(id)
}

/// Split off every complete line from `buffer`, leaving any trailing partial line.
fn take_complete_lines(buffer: &mut String, stream: &'static str) -> Vec<LogLine> {
    let Some(last_newline) = buffer.rfind('\n') else { return Vec::new() };
    let complete: String = buffer.drain(..=last_newline).collect();
    complete
        .lines()
        .map(|l| LogLine { stream, text: l.trim_end_matches('\r').to_string() })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_lines_and_keeps_partial() {
        let mut buf = String::from("one\ntwo\r\nthr");
        let lines = take_complete_lines(&mut buf, "stdout");
        assert_eq!(lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(), ["one", "two"]);
        assert_eq!(buf, "thr");
        buf.push_str("ee\n");
        assert_eq!(take_complete_lines(&mut buf, "stdout")[0].text, "three");
        assert!(buf.is_empty());
    }
}
