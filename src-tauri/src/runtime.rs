//! Which `colima` program the app runs, and with what environment.
//!
//! There are two possibilities (see `settings::Mode`):
//!
//! - **Bundled**: the programs shipped inside the app at
//!   `Colima Desktop.app/Contents/Resources/runtime/bin` (colima, limactl,
//!   docker). We point every place they write to at `~/.colima-desktop`:
//!     - `COLIMA_HOME`       → `~/.colima-desktop/colima` (VM settings, sockets; Lima lives in its `_lima` folder)
//!     - `COLIMA_CACHE_HOME` → `~/.colima-desktop/cache`  (downloaded VM images)
//!     - `DOCKER_CONFIG`     → `~/.colima-desktop/docker` (where colima registers its own docker context)
//!   and give them a PATH with only our folder and the system folders, so a
//!   Homebrew `limactl` or `docker` can never get mixed in.
//!
//! - **System**: a Colima the user installed (Homebrew etc.), run exactly as
//!   they would in a terminal, with its data in `~/.colima`.

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::OnceLock;

use crate::error::{AppError, AppResult, ErrorKind};
use crate::settings::{self, Mode};

/// Apps launched from Finder get a minimal PATH (no Homebrew), so for a
/// system Colima we add the usual install locations ourselves.
const EXTRA_PATHS: &[&str] = &["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"];

/// Where Tauri put the app's resources; set once at startup.
static RESOURCE_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn init(resource_dir: PathBuf) {
    let _ = RESOURCE_DIR.set(resource_dir);
}

/// `.../Contents/Resources/runtime`, if this build includes the runtime.
pub fn bundled_dir() -> Option<PathBuf> {
    let dir = RESOURCE_DIR.get()?.join("runtime");
    dir.join("bin/colima").is_file().then_some(dir)
}

/// The bundled program `name` (colima, limactl or docker).
pub fn bundled_binary(name: &str) -> Option<PathBuf> {
    bundled_dir().map(|d| d.join("bin").join(name))
}

/// Versions of the bundled programs, from the stamp written by
/// scripts/fetch-runtime.sh (e.g. `COLIMA_VERSION=0.10.3`).
pub fn bundled_versions() -> Vec<(String, String)> {
    let Some(dir) = bundled_dir() else { return vec![] };
    std::fs::read_to_string(dir.join("VERSIONS"))
        .unwrap_or_default()
        .lines()
        .filter_map(|l| l.split_once('='))
        .filter(|(k, _)| k.ends_with("_VERSION"))
        .map(|(k, v)| (k.trim_end_matches("_VERSION").to_lowercase(), v.to_string()))
        .collect()
}

// --- The app's own folder (bundled mode) -----------------------------------

pub fn colima_home_bundled() -> PathBuf {
    settings::data_dir().join("colima")
}
fn cache_dir() -> PathBuf {
    settings::data_dir().join("cache")
}
fn docker_config_dir() -> PathBuf {
    settings::data_dir().join("docker")
}

/// `.../Contents/Resources/runtime/cli-plugins`: docker-compose and docker-buildx.
pub fn bundled_plugins_dir() -> Option<PathBuf> {
    bundled_dir().map(|d| d.join("cli-plugins"))
}

/// Create the folders bundled mode needs. Colima only honours `COLIMA_HOME`
/// if the folder already exists.
pub fn ensure_dirs() -> AppResult<()> {
    for dir in [colima_home_bundled(), cache_dir(), docker_config_dir()] {
        std::fs::create_dir_all(&dir).map_err(settings::io_error)?;
    }
    point_docker_at_plugins()
}

/// Our private docker config (`DOCKER_CONFIG`) gets `cliPluginsExtraDirs`
/// pointing at the bundled plugins, so `docker compose` / `docker buildx`
/// work for the bundled docker. Other keys (colima's context) are kept.
/// Checked every time, so it follows the app if it's moved.
fn point_docker_at_plugins() -> AppResult<()> {
    let Some(plugins) = bundled_plugins_dir() else { return Ok(()) };
    let file = docker_config_dir().join("config.json");
    let text = std::fs::read_to_string(&file).unwrap_or_default();
    let mut config: serde_json::Map<String, serde_json::Value> =
        serde_json::from_str(&text).unwrap_or_default();
    let wanted = serde_json::json!([plugins.display().to_string()]);
    if config.get("cliPluginsExtraDirs") == Some(&wanted) {
        return Ok(());
    }
    config.insert("cliPluginsExtraDirs".into(), wanted);
    let json = serde_json::to_string_pretty(&config).expect("config serialises");
    std::fs::write(&file, json).map_err(settings::io_error)
}

// --- A system-installed Colima -------------------------------------------------

/// PATH for running a system Colima: the usual install locations, then
/// whatever we inherited.
fn system_search_path() -> String {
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

/// Find a program the user installed, by name. Never returns our bundled copy.
pub fn find_system_binary(name: &str) -> Option<PathBuf> {
    let ours = bundled_dir();
    system_search_path()
        .split(':')
        .filter(|dir| !dir.is_empty())
        .map(|dir| PathBuf::from(dir).join(name))
        .filter(|p| ours.as_ref().is_none_or(|o| !p.starts_with(o)))
        .find(|p| p.is_file())
}

/// System Colima's data folder: $COLIMA_HOME, or ~/.colima.
fn colima_home_system() -> PathBuf {
    if let Ok(dir) = std::env::var("COLIMA_HOME") {
        return PathBuf::from(dir);
    }
    settings::home_dir().join(".colima")
}

// --- Picking one ---------------------------------------------------------------

/// The mode in use. Before first-run setup is done, a Mac that already has
/// Colima keeps working as it did in v0.1 (system mode).
pub fn mode() -> Option<Mode> {
    settings::get().mode.or_else(|| find_system_binary("colima").map(|_| Mode::System))
}

/// Colima's data folder for the mode in use: profiles live in
/// `<home>/<profile>/`, e.g. the Docker socket at `<home>/<profile>/docker.sock`.
pub fn colima_home() -> PathBuf {
    match mode() {
        Some(Mode::Bundled) => colima_home_bundled(),
        _ => colima_home_system(),
    }
}

/// A ready-to-run `colima` command for the mode in use.
pub fn colima_command() -> AppResult<Command> {
    match mode() {
        Some(Mode::Bundled) => bundled_command("colima"),
        Some(Mode::System) => {
            let colima = find_system_binary("colima").ok_or_else(|| {
                AppError::new(
                    ErrorKind::ColimaNotFound,
                    "Couldn't find your Colima any more. Install it again with `brew install colima docker`, \
                     or switch to the Colima built into this app in Settings.",
                )
            })?;
            let mut cmd = Command::new(colima);
            // colima runs `limactl` and `docker` itself, so it needs this PATH too.
            cmd.env("PATH", system_search_path());
            Ok(cmd)
        }
        None => Err(AppError::new(ErrorKind::ColimaNotFound, "Colima isn't set up yet.")),
    }
}

/// A bundled program (`colima` or `docker`) set up to keep all its files in
/// `~/.colima-desktop`.
pub fn bundled_command(name: &str) -> AppResult<Command> {
    let dir = bundled_dir().ok_or_else(|| {
        AppError::new(ErrorKind::ColimaNotFound, "This copy of Colima Desktop doesn't include Colima.")
    })?;
    ensure_dirs()?;
    let mut cmd = Command::new(dir.join("bin").join(name));
    apply_bundled_env(&mut cmd, &dir);
    Ok(cmd)
}

fn apply_bundled_env(cmd: &mut Command, dir: &Path) {
    cmd.env("PATH", format!("{}:/usr/bin:/bin:/usr/sbin:/sbin", dir.join("bin").display()))
        .env("COLIMA_HOME", colima_home_bundled())
        .env("COLIMA_CACHE_HOME", cache_dir())
        .env("DOCKER_CONFIG", docker_config_dir())
        // Settings from the user's shell that would point our copy somewhere else.
        .env_remove("LIMA_HOME")
        .env_remove("XDG_CONFIG_HOME")
        .env_remove("XDG_CACHE_HOME")
        .env_remove("DOCKER_HOST")
        .env_remove("DOCKER_CONTEXT");
}
