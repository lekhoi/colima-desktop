//! First-run setup and "Remove everything".
//!
//! On first launch the UI calls `detect()` to see what's already on the Mac,
//! then either `use_system()` (keep using a Colima the user installed) or
//! `setup_bundled()` (start the Colima built into the app).
//!
//! The rule for bundled mode is *leave no trace*: programs stay inside the
//! app, data stays in `~/.colima-desktop`. The only changes outside that
//! folder are two opt-ins, both recorded in settings.json so they can be
//! undone exactly:
//!   - a `colima-desktop` Docker context in `~/.docker` (so the docker CLI,
//!     VS Code and other tools can find the engine), and
//!   - a marked block in `~/.zprofile` that adds a `docker` command to the
//!     *end* of the Terminal PATH (so an existing docker still wins).
//!
//! Never touched: `/var/run/docker.sock`, the current Docker context, the
//! user's own `~/.colima`, system folders, login items, admin rights.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::colima::{self, ColimaEvent};
use crate::error::{AppError, AppResult, ErrorKind};
use crate::runtime;
use crate::settings::{self, io_error, Mode, Settings};

// --- What's on this Mac ------------------------------------------------------

/// Another app that runs a Docker engine. They can all run side by side with
/// ours because each uses its own socket.
#[derive(Serialize)]
pub struct OtherEngine {
    pub name: String,
    pub path: String,
}

#[derive(Serialize)]
pub struct Detection {
    /// The mode chosen at setup, or `None` on first run.
    pub mode: Option<Mode>,
    /// "aarch64" or "x86_64": what this copy of the app runs as.
    pub arch: String,
    /// True on M-series Macs, even if the app runs under Rosetta.
    pub apple_silicon: bool,
    /// Versions of the Colima built into the app, e.g. [["colima","0.10.3"], ...].
    /// Empty if this build doesn't include it.
    pub bundled: Vec<(String, String)>,
    /// A Colima the user installed, e.g. "/opt/homebrew/bin/colima".
    pub system_colima: Option<String>,
    /// The user's Colima has VMs already (`~/.colima` exists).
    pub system_colima_has_data: bool,
    pub other_engines: Vec<OtherEngine>,
    pub settings: Settings,
    /// Where the app keeps everything in bundled mode.
    pub data_dir: String,
    /// The user's home folder, e.g. "/Users/khoi".
    pub home: String,
    /// Usual project folders that exist on this Mac (absolute paths), offered
    /// as the folders to share with the VM.
    pub folder_suggestions: Vec<String>,
}

/// Usual places people keep code. None are macOS-protected folders (unlike
/// Desktop, Documents or Downloads), so sharing them causes no permission prompts.
const FOLDER_SUGGESTIONS: &[&str] = &[
    "Projects", "Developer", "Development", "dev", "code", "Code", "src",
    "workspace", "Workspace", "git", "repos", "GitHub",
];

pub fn detect() -> Detection {
    let home = settings::home_dir();
    let apps = [
        ("Docker Desktop", "Docker.app"),
        ("Rancher Desktop", "Rancher Desktop.app"),
        ("OrbStack", "OrbStack.app"),
        ("Podman Desktop", "Podman Desktop.app"),
    ];
    let other_engines = apps
        .iter()
        .flat_map(|(name, app)| {
            [PathBuf::from("/Applications").join(app), home.join("Applications").join(app)]
                .into_iter()
                .filter(|p| p.exists())
                .map(|p| OtherEngine { name: name.to_string(), path: p.display().to_string() })
        })
        .collect();

    Detection {
        mode: settings::get().mode,
        arch: std::env::consts::ARCH.to_string(),
        apple_silicon: is_apple_silicon(),
        bundled: runtime::bundled_versions(),
        system_colima: runtime::find_system_binary("colima").map(|p| p.display().to_string()),
        system_colima_has_data: home.join(".colima").is_dir(),
        other_engines,
        settings: settings::get(),
        data_dir: settings::data_dir().display().to_string(),
        folder_suggestions: FOLDER_SUGGESTIONS
            .iter()
            .map(|name| home.join(name))
            .filter(|p| p.is_dir())
            .map(|p| p.display().to_string())
            .collect(),
        home: home.display().to_string(),
    }
}

/// `hw.optional.arm64` is 1 on Apple Silicon (also when running under
/// Rosetta) and missing on Intel Macs.
fn is_apple_silicon() -> bool {
    if std::env::consts::ARCH == "aarch64" {
        return true;
    }
    Command::new("/usr/sbin/sysctl")
        .args(["-n", "hw.optional.arm64"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim() == "1")
        .unwrap_or(false)
}

// --- Choosing --------------------------------------------------------------------

/// Keep using the Colima the user installed.
pub fn use_system() -> AppResult<Settings> {
    if runtime::find_system_binary("colima").is_none() {
        return Err(AppError::new(ErrorKind::ColimaNotFound, "Couldn't find an installed Colima."));
    }
    settings::update(|s| s.mode = Some(Mode::System))
}

/// What the user picked in the wizard.
#[derive(Deserialize)]
pub struct BundledOptions {
    pub cpus: u32,
    /// GiB
    pub memory: u32,
    /// GiB
    pub disk: u32,
    pub add_docker_context: bool,
    pub add_to_shell_path: bool,
    /// Folders containers can use (`docker run -v`, Compose bind mounts),
    /// shared writable. Empty shares nothing.
    pub mounts: Vec<String>,
}

/// Create and start the app's own Colima VM (profile "default"), streaming
/// colima's output. The first start downloads a ~300 MB Linux image into
/// `~/.colima-desktop/cache`, so it takes a few minutes.
pub fn setup_bundled(
    options: BundledOptions,
    on_event: impl Fn(ColimaEvent) + Send + Sync + 'static,
) -> AppResult<()> {
    if !is_apple_silicon() {
        return Err(AppError::new(ErrorKind::Other, "The built-in Colima needs a Mac with Apple Silicon."));
    }
    runtime::ensure_dirs()?;
    prepare_mounts(&options.mounts, &settings::home_dir())?;
    settings::update(|s| s.mode = Some(Mode::Bundled))?;

    let mut args: Vec<String> = [
        "start", "-p", "default",
        // Apple's own Virtualization framework (macOS 13+): no QEMU needed.
        "--vm-type", "vz", "--mount-type", "virtiofs",
        // Don't switch the current Docker context.
        "--activate=false",
        // Don't add `Include ~/.colima-desktop/colima/ssh_config` to the
        // user's ~/.ssh/config (colima does by default, and never takes
        // it out again, even on delete). Saved in the profile's colima.yaml.
        "--ssh-config=false",
    ]
    .map(String::from)
    .into();
    args.extend(["--cpus".into(), options.cpus.to_string()]);
    args.extend(["--memory".into(), options.memory.to_string()]);
    args.extend(["--disk".into(), options.disk.to_string()]);
    // Colima shares the whole home folder by default, and macOS then asks
    // for permission whenever something reaches Desktop, Documents or
    // Downloads through it. Share only the folders the user picked.
    if options.mounts.is_empty() {
        args.extend(["--mount".into(), "none".into()]);
    }
    for folder in &options.mounts {
        args.extend(["--mount".into(), format!("{folder}:w")]);
    }
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    colima::run_streaming_args(&args, on_event)?;

    if options.add_docker_context || options.add_to_shell_path {
        add_docker_context("default")?;
    }
    if options.add_to_shell_path {
        add_to_shell_path()?;
    }
    Ok(())
}

/// Check the folders to share before starting: they must be absolute paths.
/// A missing one inside the home folder is created (the wizard offers to
/// create `~/Projects` when the user has no usual project folder); a missing
/// one anywhere else is an error. Remove everything never deletes these,
/// because they hold the user's own files.
fn prepare_mounts(mounts: &[String], home: &Path) -> AppResult<()> {
    for folder in mounts {
        let path = Path::new(folder);
        if !path.is_absolute() {
            return Err(AppError::new(ErrorKind::Other, format!("Can't share \"{folder}\": use a full path.")));
        }
        if path.is_dir() {
            continue;
        }
        if path.starts_with(home) && path != home {
            std::fs::create_dir_all(path).map_err(io_error)?;
        } else {
            return Err(AppError::new(ErrorKind::Other, format!("Can't share {folder}: there's no such folder.")));
        }
    }
    Ok(())
}

// --- Opt-in 1: a Docker context in ~/.docker --------------------------------------

/// "colima-desktop" for the default profile, "colima-desktop-<name>" otherwise.
pub fn context_name(profile: &str) -> String {
    if profile == "default" { "colima-desktop".into() } else { format!("colima-desktop-{profile}") }
}

/// The bundled docker CLI, but using the user's normal `~/.docker` (not
/// the app's private one), because that's where these opt-ins belong.
fn user_docker() -> AppResult<Command> {
    let mut cmd = runtime::bundled_command("docker")?;
    cmd.env_remove("DOCKER_CONFIG");
    Ok(cmd)
}

fn run_ok(mut cmd: Command) -> AppResult<String> {
    let out = cmd.output().map_err(io_error)?;
    if out.status.success() {
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    } else {
        Err(AppError::new(ErrorKind::Other, String::from_utf8_lossy(&out.stderr).trim().to_string()))
    }
}

/// Add (or repoint) a Docker context for a bundled profile. It is *not* made
/// the current context: `docker --context colima-desktop ps`, or pick it in
/// VS Code / `docker context use colima-desktop`.
pub fn add_docker_context(profile: &str) -> AppResult<Settings> {
    let name = context_name(profile);
    let host = format!("host=unix://{}", runtime::colima_home_bundled().join(profile).join("docker.sock").display());
    let exists = user_docker()?.args(["context", "inspect", &name]).output().map(|o| o.status.success()).unwrap_or(false);
    let mut cmd = user_docker()?;
    if exists {
        cmd.args(["context", "update", &name, "--docker", &host]);
    } else {
        cmd.args(["context", "create", &name, "--description", &format!("Colima Desktop ({profile})"), "--docker", &host]);
    }
    run_ok(cmd)?;
    settings::update(|s| {
        if !s.docker_contexts.contains(&name) {
            s.docker_contexts.push(name);
        }
    })
}

pub fn remove_docker_context(name: &str) -> AppResult<Settings> {
    let mut cmd = user_docker()?;
    cmd.args(["context", "rm", "--force", name]);
    // Already gone is fine.
    let _ = run_ok(cmd);
    settings::update(|s| s.docker_contexts.retain(|c| c != name))
}

// --- Opt-in 2: `docker` in the Terminal ------------------------------------------

const BLOCK_START: &str = "# >>> Colima Desktop >>>";
const BLOCK_END: &str = "# <<< Colima Desktop <<<";

fn zprofile() -> PathBuf {
    settings::home_dir().join(".zprofile")
}
fn shim_dir() -> PathBuf {
    settings::data_dir().join("bin")
}

/// Write `~/.colima-desktop/bin/docker`: a tiny script that runs the docker
/// inside the app. If nothing else tells docker which engine to use (no
/// DOCKER_HOST, DOCKER_CONTEXT or chosen context), it uses ours.
/// Rewritten at every launch so it follows the app if it's moved.
pub fn write_docker_shim() -> AppResult<()> {
    let Some(docker) = runtime::bundled_binary("docker") else { return Ok(()) };
    let socket = runtime::colima_home_bundled().join("default").join("docker.sock");
    let script = format!(
        r#"#!/bin/sh
# Added by Colima Desktop. Runs the docker CLI inside the app.
# Remove it with Colima Desktop → Settings → Remove everything.
if [ -z "$DOCKER_HOST" ] && [ -z "$DOCKER_CONTEXT" ] && \
   ! grep -qs '"currentContext"' "${{DOCKER_CONFIG:-$HOME/.docker}}/config.json"; then
  export DOCKER_HOST="unix://{socket}"
fi
exec "{docker}" "$@"
"#,
        socket = socket.display(),
        docker = docker.display()
    );
    std::fs::create_dir_all(shim_dir()).map_err(io_error)?;
    let path = shim_dir().join("docker");
    std::fs::write(&path, script).map_err(io_error)?;
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).map_err(io_error)
}

pub fn add_to_shell_path() -> AppResult<Settings> {
    write_docker_shim()?;
    let file = zprofile();
    let existed = file.exists();
    let mut text = std::fs::read_to_string(&file).unwrap_or_default();
    if !text.contains(BLOCK_START) {
        if !text.is_empty() && !text.ends_with('\n') {
            text.push('\n');
        }
        text.push_str(&format!(
            "{BLOCK_START}\n# Added by Colima Desktop: makes `docker` available (after any docker you already have).\n\
             export PATH=\"$PATH:$HOME/.colima-desktop/bin\"\n{BLOCK_END}\n"
        ));
        std::fs::write(&file, text).map_err(io_error)?;
    }
    settings::update(|s| {
        s.shell_path = true;
        if !existed {
            s.created_zprofile = true;
        }
    })
}

pub fn remove_from_shell_path() -> AppResult<Settings> {
    let file = zprofile();
    if let Ok(text) = std::fs::read_to_string(&file) {
        let cleaned = strip_block(&text);
        if cleaned.trim().is_empty() && settings::get().created_zprofile {
            std::fs::remove_file(&file).map_err(io_error)?;
        } else if cleaned != text {
            std::fs::write(&file, cleaned).map_err(io_error)?;
        }
    }
    let _ = std::fs::remove_dir_all(shim_dir());
    settings::update(|s| {
        s.shell_path = false;
        s.created_zprofile = false;
    })
}

/// Remove our marked block (and only it) from a shell file's text.
fn strip_block(text: &str) -> String {
    let mut out = String::new();
    let mut inside = false;
    for line in text.split_inclusive('\n') {
        let t = line.trim_end();
        if t == BLOCK_START {
            inside = true;
        } else if t == BLOCK_END && inside {
            inside = false;
        } else if !inside {
            out.push_str(line);
        }
    }
    out
}

// --- Quitting ------------------------------------------------------------------

/// Bundled profiles that are running now.
fn running_bundled_profiles() -> Vec<String> {
    if runtime::mode() != Some(Mode::Bundled) {
        return vec![];
    }
    colima::list_instances()
        .map(|list| {
            list.into_iter()
                .filter(|i| i.status.eq_ignore_ascii_case("running"))
                .map(|i| i.name)
                .collect()
        })
        .unwrap_or_default()
}

/// Called when the app quits: stop the app's own VMs unless the user chose
/// to keep them running. A user-installed Colima is never stopped.
/// Returns true if anything needed stopping.
pub fn stop_on_quit() -> bool {
    if settings::get().keep_running_on_quit {
        return false;
    }
    let running = running_bundled_profiles();
    for profile in &running {
        let _ = colima::run_streaming("stop", profile, |_| {});
    }
    !running.is_empty()
}

// --- Remove everything -----------------------------------------------------------

/// What `remove_everything` did, for the UI to report.
#[derive(Serialize, Default)]
pub struct RemovalReport {
    pub deleted_vms: Vec<String>,
    pub removed_contexts: Vec<String>,
    pub removed_shell_path: bool,
    pub removed_folders: Vec<String>,
}

/// Undo everything this app did to the Mac:
/// 1. delete the app's own Colima VMs (bundled mode only),
/// 2. remove the Docker contexts and PATH block we added,
/// 3. delete `~/.colima-desktop` and the app's macOS caches.
///
/// A Colima the user installed themselves, and its `~/.colima`, are never
/// touched. Afterwards the app quits and can be dragged to the Trash.
pub fn remove_everything(on_event: impl Fn(ColimaEvent) + Send + Sync + Clone + 'static) -> AppResult<RemovalReport> {
    let mut report = RemovalReport::default();
    let current = settings::get();
    let say = |s: &str| on_event(ColimaEvent::Line(s.to_string()));

    if current.mode == Some(Mode::Bundled) && runtime::bundled_dir().is_some() {
        for instance in colima::list_instances().unwrap_or_default() {
            say(&format!("Deleting Colima VM \"{}\"…", instance.name));
            colima::run_streaming_args(&["delete", "-p", &instance.name, "--force", "--data"], on_event.clone())?;
            report.deleted_vms.push(instance.name);
        }
    }
    for name in &current.docker_contexts {
        say(&format!("Removing Docker context \"{name}\"…"));
        remove_docker_context(name)?;
        report.removed_contexts.push(name.clone());
    }
    if current.shell_path {
        say("Removing the docker command from ~/.zprofile…");
        remove_from_shell_path()?;
        report.removed_shell_path = true;
    }
    // We start VMs with --ssh-config=false, but take out colima's Include
    // line for our folder in case one got there anyway.
    remove_ssh_include()?;

    // Our folder, plus the standard folders macOS creates for any app.
    let home = settings::home_dir();
    let id = "dev.colimadesktop.app";
    let folders: Vec<PathBuf> = vec![
        settings::data_dir(),
        home.join("Library/Caches").join(id),
        home.join("Library/WebKit").join(id),
        home.join("Library/Saved Application State").join(format!("{id}.savedState")),
    ];
    for dir in folders.iter().filter(|d| d.exists()) {
        say(&format!("Deleting {}…", tilde(dir)));
        remove_dir(dir)?;
        report.removed_folders.push(tilde(dir));
    }
    settings::reset();
    Ok(report)
}

/// Remove colima's `Include <our colima home>/ssh_config` line from
/// ~/.ssh/config, leaving everything else as it was.
fn remove_ssh_include() -> AppResult<()> {
    let file = settings::home_dir().join(".ssh/config");
    let Ok(text) = std::fs::read_to_string(&file) else { return Ok(()) };
    let ours = runtime::colima_home_bundled().join("ssh_config");
    let cleaned = strip_ssh_include(&text, &ours.display().to_string());
    if cleaned != text {
        std::fs::write(&file, cleaned).map_err(io_error)?;
    }
    Ok(())
}

fn strip_ssh_include(text: &str, ssh_config: &str) -> String {
    let line = format!("Include {ssh_config}");
    let mut out = String::new();
    let mut skip_blank = false;
    for l in text.split_inclusive('\n') {
        if l.trim() == line {
            // colima writes the line followed by a blank line.
            skip_blank = true;
            continue;
        }
        if skip_blank && l.trim().is_empty() {
            skip_blank = false;
            continue;
        }
        skip_blank = false;
        out.push_str(l);
    }
    out
}

fn remove_dir(dir: &Path) -> AppResult<()> {
    std::fs::remove_dir_all(dir).map_err(|e| {
        AppError::new(ErrorKind::Other, format!("Couldn't delete {}: {e}", dir.display()))
    })
}

fn tilde(path: &Path) -> String {
    let home = settings::home_dir();
    match path.strip_prefix(&home) {
        Ok(rest) => format!("~/{}", rest.display()),
        Err(_) => path.display().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_only_our_block() {
        let text = format!("export A=1\n{BLOCK_START}\nexport PATH=x\n{BLOCK_END}\nexport B=2\n");
        assert_eq!(strip_block(&text), "export A=1\nexport B=2\n");
        assert_eq!(strip_block("nothing here\n"), "nothing here\n");
    }

    #[test]
    fn strips_only_our_ssh_include() {
        let text = "Include /h/.colima-desktop/colima/ssh_config\n\nInclude /h/.colima/ssh_config\n\nHost x\n";
        assert_eq!(
            strip_ssh_include(text, "/h/.colima-desktop/colima/ssh_config"),
            "Include /h/.colima/ssh_config\n\nHost x\n"
        );
        assert_eq!(strip_ssh_include("Host x\n", "/h/.colima-desktop/colima/ssh_config"), "Host x\n");
    }

    #[test]
    fn prepare_mounts_creates_only_inside_home() {
        let tmp = std::env::temp_dir().join(format!("cd-mounts-test-{}", std::process::id()));
        let home = tmp.join("home");
        std::fs::create_dir_all(&home).unwrap();
        let projects = home.join("Projects").display().to_string();
        // Missing folder inside home: created.
        prepare_mounts(&[projects.clone()], &home).unwrap();
        assert!(home.join("Projects").is_dir());
        // Existing folder: fine, untouched.
        prepare_mounts(&[projects], &home).unwrap();
        // Missing folder outside home: error, not created.
        let outside = tmp.join("elsewhere").display().to_string();
        assert!(prepare_mounts(&[outside], &home).is_err());
        assert!(!tmp.join("elsewhere").exists());
        // Relative paths: error.
        assert!(prepare_mounts(&["Projects".into()], &home).is_err());
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn context_names() {
        assert_eq!(context_name("default"), "colima-desktop");
        assert_eq!(context_name("work"), "colima-desktop-work");
    }
}
