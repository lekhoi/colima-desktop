//! Rust side of Colima Desktop.
//!
//! Tauri runs this code natively; the React UI calls the functions marked
//! `#[tauri::command]` below with `invoke("command_name", { args })`.
//!
//! - `colima.rs` runs the `colima` CLI (instances, VM settings).
//! - `docker.rs` reads containers/images/... from Colima's Docker socket.
//! - `error.rs` is the shared error type the UI receives.
//!
//! Everything is read-only for now.

mod colima;
mod docker;
mod error;

use error::{AppError, AppResult, ErrorKind};
use serde::Serialize;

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Lets the UI open URLs/files with the system default app.
        .plugin(tauri_plugin_opener::init())
        // Register every command the UI is allowed to call.
        .invoke_handler(tauri::generate_handler![
            colima_instances,
            engine_info,
            list_containers,
            container_stats,
            list_images,
            list_volumes,
            list_networks,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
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
}
