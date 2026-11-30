//! Rust side of Colima Desktop.
//!
//! Tauri runs this code natively; the React UI calls the functions marked
//! `#[tauri::command]` below with `invoke("command_name", { args })`.
//!
//! - `setup.rs` is the first-run setup: what's on this Mac, using the Colima
//!   built into the app, the opt-ins, and "Remove everything".
//! - `runtime.rs` decides which `colima` to run (built-in or Homebrew) and
//!   points the built-in one at `~/.colima-desktop`.
//! - `settings.rs` is the app's settings file.
//! - `colima.rs` runs the `colima` CLI (instances, start/stop).
//! - `docker.rs` reads containers/images/... from Colima's Docker socket.
//! - `actions.rs` changes things: container actions, removing/pruning.
//! - `logs.rs` streams container logs.
//! - `error.rs` is the shared error type the UI receives.
//!
//! Note on argument names: Tauri converts them to camelCase for JavaScript,
//! so `remove_volumes` here is `removeVolumes` in `invoke(...)`.

mod actions;
mod colima;
mod docker;
mod error;
mod logs;
mod runtime;
mod settings;
mod setup;

use std::sync::atomic::{AtomicBool, Ordering};

use error::{AppError, AppResult, ErrorKind};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{Emitter, Manager, RunEvent, State};

/// A Colima instance plus, when it's running, extra details from
/// `colima status`.
#[derive(Serialize)]
struct InstanceDetail {
    #[serde(flatten)]
    instance: colima::Instance,
    details: Option<colima::Status>,
}

/// Run blocking work (here: spawning `colima`) on a background thread so the
/// UI never freezes while waiting.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> AppResult<T> + Send + 'static,
) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| AppError::new(ErrorKind::Other, e.to_string()))?
}

// --- First-run setup and settings ---------------------------------------------

#[tauri::command]
async fn detect_setup() -> AppResult<setup::Detection> {
    blocking(|| Ok(setup::detect())).await
}

/// Keep using the Colima the user installed (e.g. with Homebrew).
#[tauri::command]
async fn use_system_colima() -> AppResult<settings::Settings> {
    blocking(setup::use_system).await
}

/// Create and start the Colima built into the app, streaming its output.
#[tauri::command]
async fn setup_bundled(options: setup::BundledOptions, on_event: Channel<colima::ColimaEvent>) -> AppResult<()> {
    blocking(move || setup::setup_bundled(options, move |e| { let _ = on_event.send(e); })).await
}

/// Stop a setup that is still starting Colima (the wizard's Cancel).
#[tauri::command]
async fn cancel_setup() -> AppResult<bool> {
    blocking(|| Ok(setup::cancel_setup())).await
}

/// Turn the opt-ins on or off. `what`: "shell_path" | "keep_running_on_quit".
#[tauri::command]
async fn set_option(what: String, enabled: bool) -> AppResult<settings::Settings> {
    blocking(move || match (what.as_str(), enabled) {
        ("shell_path", true) => setup::add_to_shell_path(),
        ("shell_path", false) => setup::remove_from_shell_path(),
        ("keep_running_on_quit", on) => settings::update(|s| s.keep_running_on_quit = on),
        _ => Err(AppError::new(ErrorKind::Other, format!("Unknown option: {what}"))),
    })
    .await
}

/// Choose when `docker` uses the built-in Colima.
#[tauri::command]
async fn set_docker_scope(scope: settings::DockerScope) -> AppResult<settings::Settings> {
    blocking(move || setup::set_docker_scope(scope)).await
}

/// Undo everything the app did on this Mac. The UI quits the app afterwards.
#[tauri::command]
async fn remove_everything(on_event: Channel<colima::ColimaEvent>) -> AppResult<setup::RemovalReport> {
    blocking(move || setup::remove_everything(move |e| { let _ = on_event.send(e); })).await
}

#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

// --- Colima ----------------------------------------------------------------

/// All Colima profiles with their resources and status.
#[tauri::command]
async fn colima_instances() -> AppResult<Vec<InstanceDetail>> {
    blocking(|| {
        let instances = colima::list_instances()?;
        Ok(instances
            .into_iter()
            .map(|instance| {
                let details = if instance.status.eq_ignore_ascii_case("running") {
                    colima::status(&instance.name).ok()
                } else {
                    None
                };
                InstanceDetail { instance, details }
            })
            .collect())
    })
    .await
}

/// Start, stop or restart a Colima profile, streaming its output to the UI.
/// Resolves when the command finishes.
#[tauri::command]
async fn colima_action(
    profile: String,
    action: String,
    on_event: Channel<colima::ColimaEvent>,
) -> AppResult<()> {
    blocking(move || {
        colima::run_streaming(&action, &profile, move |event| {
            let _ = on_event.send(event);
        })
    })
    .await
}

// --- Docker (all take the Colima profile to read from) ---------------------

#[tauri::command]
async fn engine_info(profile: String) -> AppResult<docker::EngineInfo> {
    docker::engine_info(&profile).await
}

#[tauri::command]
async fn list_containers(profile: String) -> AppResult<Vec<docker::Container>> {
    docker::list_containers(&profile).await
}

#[tauri::command]
async fn container_stats(profile: String) -> AppResult<Vec<docker::ContainerStats>> {
    docker::container_stats(&profile).await
}

#[tauri::command]
async fn list_images(profile: String) -> AppResult<Vec<docker::Image>> {
    docker::list_images(&profile).await
}

#[tauri::command]
async fn list_volumes(profile: String) -> AppResult<Vec<docker::Volume>> {
    docker::list_volumes(&profile).await
}

#[tauri::command]
async fn list_networks(profile: String) -> AppResult<Vec<docker::Network>> {
    docker::list_networks(&profile).await
}

// --- Docker actions ----------------------------------------------------------

/// `action`: start | stop | restart | pause | unpause
#[tauri::command]
async fn container_action(profile: String, id: String, action: String) -> AppResult<()> {
    actions::container_action(&profile, &id, &action).await
}

#[tauri::command]
async fn remove_container(profile: String, id: String, force: bool, remove_volumes: bool) -> AppResult<()> {
    actions::remove_container(&profile, &id, force, remove_volumes).await
}

#[tauri::command]
async fn container_details(profile: String, id: String) -> AppResult<actions::ContainerDetails> {
    actions::container_details(&profile, &id).await
}

#[tauri::command]
async fn unused_images(profile: String, dangling_only: bool) -> AppResult<Vec<actions::PruneCandidate>> {
    actions::unused_images(&profile, dangling_only).await
}

#[tauri::command]
async fn remove_images(profile: String, ids: Vec<String>, force: bool) -> AppResult<actions::RemoveResult> {
    actions::remove_images(&profile, ids, force).await
}

#[tauri::command]
async fn unused_volumes(profile: String) -> AppResult<Vec<String>> {
    actions::unused_volumes(&profile).await
}

#[tauri::command]
async fn remove_volumes(profile: String, names: Vec<String>) -> AppResult<actions::RemoveResult> {
    actions::remove_volumes(&profile, names).await
}

// --- Logs ------------------------------------------------------------------

/// Start streaming a container's logs into `on_event`. Returns a stream id
/// for `stop_logs`. `tail`: number of past lines, or "all".
#[tauri::command]
fn stream_logs(
    streams: State<'_, logs::LogStreams>,
    profile: String,
    id: String,
    tail: String,
    follow: bool,
    on_event: Channel<logs::LogEvent>,
) -> AppResult<u32> {
    logs::start(&streams, &profile, id, tail, follow, on_event)
}

#[tauri::command]
fn stop_logs(streams: State<'_, logs::LogStreams>, stream_id: u32) {
    streams.stop(stream_id);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Lets the UI open URLs/files with the system default app.
        .plugin(tauri_plugin_opener::init())
        // Shared state: open log streams, so they can be stopped.
        .manage(logs::LogStreams::default())
        // Register every command the UI is allowed to call.
        .invoke_handler(tauri::generate_handler![
            detect_setup,
            use_system_colima,
            setup_bundled,
            set_option,
            cancel_setup,
            set_docker_scope,
            remove_everything,
            quit_app,
            colima_instances,
            colima_action,
            engine_info,
            list_containers,
            container_stats,
            list_images,
            list_volumes,
            list_networks,
            container_action,
            remove_container,
            container_details,
            unused_images,
            remove_images,
            unused_volumes,
            remove_volumes,
            stream_logs,
            stop_logs,
        ])
        .setup(|app| {
            // Tell runtime.rs where the bundled colima/lima/docker are.
            if let Ok(dir) = app.path().resource_dir() {
                runtime::init(dir);
            }
            // Keep the Terminal `docker` pointing at this copy of the app,
            // in case it was moved since last time.
            let s = settings::get();
            if s.shell_path {
                let _ = setup::write_docker_shim();
            }
            if s.mode == Some(settings::Mode::Bundled) {
                // Plugins path in our docker config, and the folder list the
                // zsh hook reads, both kept current.
                let _ = runtime::ensure_dirs();
                let _ = setup::write_shared_folders_file(&s.shared_folders);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            // Quitting: stop the app's own Colima VMs first (unless the user
            // chose to keep them running), so nothing is left running in the
            // background. The UI shows "Stopping Colima…" meanwhile.
            static STOPPING: AtomicBool = AtomicBool::new(false);
            if let RunEvent::ExitRequested { api, code: None, .. } = event {
                let wants_stop = runtime::mode() == Some(settings::Mode::Bundled)
                    && !settings::get().keep_running_on_quit;
                if wants_stop && !STOPPING.swap(true, Ordering::SeqCst) {
                    api.prevent_exit();
                    let _ = app.emit("quitting", ());
                    let handle = app.clone();
                    std::thread::spawn(move || {
                        setup::stop_on_quit();
                        handle.exit(0);
                    });
                }
            }
        });
}

/// Live checks against a real Colima on this Mac. Skipped by default; run with
/// `cargo test -- --ignored --nocapture` (from `src-tauri/`) while Colima is running.
#[cfg(test)]
mod live_tests {
    use super::*;

    #[test]
    #[ignore]
    fn reads_colima_and_docker() {
        let instances = colima::list_instances().expect("colima list");
        println!("instances: {}", serde_json::to_string(&instances).unwrap());
        let profile = "default";
        println!("status: {}", serde_json::to_string(&colima::status(profile).unwrap()).unwrap());

        tauri::async_runtime::block_on(async {
            let info = docker::engine_info(profile).await.expect("info");
            println!("engine: {}", serde_json::to_string(&info).unwrap());
            let c = docker::list_containers(profile).await.expect("containers");
            println!("containers: {}", serde_json::to_string(&c).unwrap());
            let s = docker::container_stats(profile).await.expect("stats");
            println!("stats: {}", serde_json::to_string(&s).unwrap());
            let i = docker::list_images(profile).await.expect("images");
            println!("images: {}", serde_json::to_string(&i).unwrap());
            let v = docker::list_volumes(profile).await.expect("volumes");
            println!("volumes: {}", serde_json::to_string(&v).unwrap());
            let n = docker::list_networks(profile).await.expect("networks");
            println!("networks: {}", serde_json::to_string(&n).unwrap());
            // A profile that doesn't exist should give a friendly "not running" error.
            let err = docker::list_containers("no-such-profile").await.err().unwrap();
            println!("missing profile error: {}", serde_json::to_string(&err).unwrap());
        });
    }

    /// Exercises every action, but ONLY on throwaway resources named `cd-test*`
    /// plus a freshly pulled `hello-world` image. Create them first:
    ///   docker pull hello-world
    ///   docker volume create cd-test-vol
    ///   docker run -d --name cd-test -v cd-test-vol:/data alpine sh -c 'while true; do date; sleep 1; done'
    ///   docker run --name cd-test-hello hello-world
    ///   docker tag alpine cd-test-image:latest
    /// Then: `cargo test actions_on_throwaway -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn actions_on_throwaway_resources() {
        use std::sync::{Arc, Mutex};
        let p = "default";
        tauri::async_runtime::block_on(async {
            let state = |id: &'static str| async move {
                actions::container_details(p, id).await.unwrap().state
            };

            // Container lifecycle
            actions::container_action(p, "cd-test", "stop").await.unwrap();
            assert_eq!(state("cd-test").await, "exited");
            actions::container_action(p, "cd-test", "start").await.unwrap();
            assert_eq!(state("cd-test").await, "running");
            actions::container_action(p, "cd-test", "pause").await.unwrap();
            assert_eq!(state("cd-test").await, "paused");
            actions::container_action(p, "cd-test", "unpause").await.unwrap();
            actions::container_action(p, "cd-test", "restart").await.unwrap();
            assert_eq!(state("cd-test").await, "running");
            println!("lifecycle ok");

            let d = actions::container_details(p, "cd-test").await.unwrap();
            assert!(d.mounts.iter().any(|m| m.source == "cd-test-vol"));
            println!("details: cmd={:?} mounts={} networks={:?}", d.command, d.mounts.len(),
                d.networks.iter().map(|n| &n.name).collect::<Vec<_>>());

            // Logs: follow for ~2.5 s, then stop.
            let lines = Arc::new(Mutex::new(Vec::<String>::new()));
            let sink = lines.clone();
            let channel = Channel::new(move |body| {
                if let tauri::ipc::InvokeResponseBody::Json(json) = body {
                    sink.lock().unwrap().push(json);
                }
                Ok(())
            });
            let streams = logs::LogStreams::default();
            let id = logs::start(&streams, p, "cd-test".into(), "3".into(), true, channel).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(2500));
            streams.stop(id);
            let got = lines.lock().unwrap().len();
            std::thread::sleep(std::time::Duration::from_millis(1500));
            assert_eq!(lines.lock().unwrap().len(), got, "no more events after stop");
            let all = lines.lock().unwrap().join("\n");
            assert!(all.contains("stderr") && all.contains("stdout"), "{all}");
            println!("logs: {got} batches, e.g. {}", lines.lock().unwrap()[0]);

            // Image removal: hello-world becomes unused once its container is gone.
            let hello = docker::list_images(p).await.unwrap().into_iter()
                .find(|i| i.tags.iter().any(|t| t == "hello-world:latest")).unwrap();
            let before = actions::unused_images(p, false).await.unwrap();
            assert!(!before.iter().any(|c| c.id == hello.id), "in use by cd-test-hello");
            actions::remove_container(p, "cd-test-hello", false, false).await.unwrap();
            let after = actions::unused_images(p, false).await.unwrap();
            assert!(after.iter().any(|c| c.id == hello.id));
            println!("unused images (preview only, nothing removed): {:?}",
                after.iter().map(|c| &c.label).collect::<Vec<_>>());
            let r = actions::remove_images(p, vec![hello.id.clone()], false).await.unwrap();
            assert_eq!(r.removed, vec![hello.id]);
            println!("removed hello-world, reclaimed {} bytes", r.reclaimed);

            // Removing a tag only untags; the alpine image must still exist.
            let r = actions::remove_images(p, vec!["cd-test-image:latest".into()], false).await.unwrap();
            assert_eq!(r.removed.len(), 1);
            assert!(docker::list_images(p).await.unwrap().iter().any(|i| i.tags.iter().any(|t| t == "alpine:latest")));
            println!("untagged cd-test-image; alpine kept");

            // A volume in use can't be removed...
            let r = actions::remove_volumes(p, vec!["cd-test-vol".into()]).await.unwrap();
            assert!(r.removed.is_empty() && r.failed.len() == 1);
            println!("in-use volume refused: {}", r.failed[0].1);
            assert!(!actions::unused_volumes(p).await.unwrap().contains(&"cd-test-vol".to_string()));
            // ...until its container is removed (force: it's running).
            actions::remove_container(p, "cd-test", true, true).await.unwrap();
            assert!(actions::unused_volumes(p).await.unwrap().contains(&"cd-test-vol".to_string()));
            let r = actions::remove_volumes(p, vec!["cd-test-vol".into()]).await.unwrap();
            assert_eq!(r.removed, vec!["cd-test-vol".to_string()]);
            println!("removed cd-test container and cd-test-vol");
        });
    }
}
