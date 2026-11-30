//! The app's own small settings file, `~/.colima-desktop/settings.json`.
//!
//! It remembers which Colima the app uses and every change the app made
//! outside its own folder, so "Remove everything" can undo exactly those.

use std::path::PathBuf;
use std::sync::{LazyLock, RwLock};

use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult, ErrorKind};

/// Which Colima the app drives.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Mode {
    /// The colima/lima/docker programs inside the app, with all their data in
    /// `~/.colima-desktop`. Nothing else on the Mac is touched.
    Bundled,
    /// A Colima the user installed themselves (usually Homebrew), with its
    /// data in `~/.colima`. The app only reads and controls it.
    System,
}

/// When a plain `docker` command (in Terminal) uses Colima Desktop's engine.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DockerScope {
    /// Only when asked: `docker --context colima-desktop …`.
    OnRequest,
    /// Inside the shared folders (a zsh hook in the `~/.zprofile` block sets
    /// DOCKER_CONTEXT there); elsewhere the user's usual Docker.
    ProjectFolders,
    /// Always: `colima-desktop` is made the current Docker context. The
    /// previous one is saved in `previous_context` and restored later.
    Everywhere,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Settings {
    /// `None` until the first-run setup has been completed.
    #[serde(default)]
    pub mode: Option<Mode>,
    /// Bundled mode: leave the Colima VMs running when the app quits.
    /// Off by default, so quitting the app leaves nothing running.
    #[serde(default)]
    pub keep_running_on_quit: bool,
    /// Docker contexts this app added to the user's `~/.docker`.
    #[serde(default)]
    pub docker_contexts: Vec<String>,
    /// True if we added the `docker` command to the Terminal PATH
    /// (a marked block in `~/.zprofile`).
    #[serde(default)]
    pub shell_path: bool,
    /// True if `~/.zprofile` didn't exist before we created it, so removing
    /// our block can remove the file too.
    #[serde(default)]
    pub created_zprofile: bool,
    /// Bundled mode: when `docker` uses this engine. `None` before setup.
    #[serde(default)]
    pub docker_scope: Option<DockerScope>,
    /// The user's current Docker context before we switched it
    /// (`DockerScope::Everywhere`); `None` if they had none.
    #[serde(default)]
    pub previous_context: Option<String>,
    /// Folders shared with the VM (absolute paths). Also written to
    /// `~/.colima-desktop/shared-folders` for the zsh hook.
    #[serde(default)]
    pub shared_folders: Vec<String>,
}

/// The one folder the app owns. Kept short and free of spaces on purpose:
/// Colima and Lima put Unix sockets in here, and macOS limits a socket's
/// full path to 104 characters, so `~/Library/Application Support/...`
/// would be too long for some user and profile names.
pub fn data_dir() -> PathBuf {
    home_dir().join(".colima-desktop")
}

pub fn home_dir() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

fn settings_file() -> PathBuf {
    data_dir().join("settings.json")
}

static SETTINGS: LazyLock<RwLock<Settings>> = LazyLock::new(|| {
    let loaded = std::fs::read_to_string(settings_file())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();
    RwLock::new(loaded)
});

/// A copy of the current settings.
pub fn get() -> Settings {
    SETTINGS.read().unwrap().clone()
}

/// Change the settings and save them to disk.
pub fn update(change: impl FnOnce(&mut Settings)) -> AppResult<Settings> {
    let mut settings = SETTINGS.write().unwrap();
    change(&mut settings);
    std::fs::create_dir_all(data_dir()).map_err(io_error)?;
    let json = serde_json::to_string_pretty(&*settings).expect("settings serialise");
    std::fs::write(settings_file(), json).map_err(io_error)?;
    Ok(settings.clone())
}

/// Forget everything in memory (after "Remove everything" deleted the file).
pub fn reset() {
    *SETTINGS.write().unwrap() = Settings::default();
}

pub fn io_error(e: std::io::Error) -> AppError {
    AppError::new(ErrorKind::Other, e.to_string())
}
