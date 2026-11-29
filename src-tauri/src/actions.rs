//! Things that *change* Docker state: start/stop/remove containers, remove
//! and prune images and volumes, plus the container details view.
//!
//! Pruning is done in two steps so the UI can show exactly what will go:
//! 1. `unused_images` / `unused_volumes` list the candidates (nothing deleted);
//! 2. the user confirms, and `remove_images` / `remove_volumes` delete exactly
//!    those items, one by one.
//! That way the confirmation dialog and the actual deletion always match.

use std::collections::HashSet;

use bollard::models::ContainerSummary;
use bollard::query_parameters::{
    DataUsageOptions, InspectContainerOptions, ListContainersOptionsBuilder,
    ListImagesOptionsBuilder, ListVolumesOptions, RemoveContainerOptions, RemoveImageOptions,
    RemoveVolumeOptions, RestartContainerOptions, StartContainerOptions, StopContainerOptions,
};
use bollard::Docker;
use serde::Serialize;

use crate::docker::{connect, connect_with_timeout, ACTION_TIMEOUT_SECS};

/// Client for slow operations.
fn connect_for_action(profile: &str) -> AppResult<Docker> {
    connect_with_timeout(profile, ACTION_TIMEOUT_SECS)
}
use crate::error::{AppError, AppResult, ErrorKind};

// ---------------------------------------------------------------------------
// Container actions
// ---------------------------------------------------------------------------

/// Start, stop, restart, pause or unpause a container.
pub async fn container_action(profile: &str, id: &str, action: &str) -> AppResult<()> {
    let docker = connect_for_action(profile)?;
    match action {
        "start" => docker.start_container(id, None::<StartContainerOptions>).await?,
        // Docker waits up to 10 s for a clean shutdown, then kills the process.
        "stop" => docker.stop_container(id, None::<StopContainerOptions>).await?,
        "restart" => docker.restart_container(id, None::<RestartContainerOptions>).await?,
        "pause" => docker.pause_container(id).await?,
        "unpause" => docker.unpause_container(id).await?,
        other => return Err(AppError::new(ErrorKind::Other, format!("Unknown action: {other}"))),
    }
    Ok(())
}

/// Remove a container. `force` also stops it if running. `remove_volumes`
/// deletes its *anonymous* volumes (named volumes are always kept).
pub async fn remove_container(
    profile: &str,
    id: &str,
    force: bool,
    remove_volumes: bool,
) -> AppResult<()> {
    let docker = connect_for_action(profile)?;
    let options = RemoveContainerOptions { force, v: remove_volumes, ..Default::default() };
    docker.remove_container(id, Some(options)).await?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Container details (for the details page)
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct MountInfo {
    pub kind: String, // volume | bind | tmpfs
    pub source: String,
    pub destination: String,
    pub read_only: bool,
}

#[derive(Serialize)]
pub struct NetworkAttachment {
    pub name: String,
    pub ip_address: String,
}

#[derive(Serialize)]
pub struct ContainerDetails {
    pub id: String,
    pub name: String,
    pub image: String,
    pub created: String,
    pub state: String,
    pub started_at: String,
    pub finished_at: String,
    pub exit_code: i64,
    pub health: Option<String>,
    pub restart_policy: String,
    pub restart_count: i64,
    pub command: String,
    pub working_dir: String,
    pub env: Vec<String>,
    pub ports: Vec<String>,
    pub mounts: Vec<MountInfo>,
    pub networks: Vec<NetworkAttachment>,
    pub labels: Vec<(String, String)>,
}

pub async fn container_details(profile: &str, id: &str) -> AppResult<ContainerDetails> {
    let docker = connect(profile)?;
    let c = docker.inspect_container(id, None::<InspectContainerOptions>).await?;
    let state = c.state.unwrap_or_default();
    let config = c.config.unwrap_or_default();
    let host = c.host_config.unwrap_or_default();

    // Command = entrypoint + cmd, as you'd type it.
    let command = config
        .entrypoint
        .unwrap_or_default()
        .into_iter()
        .chain(config.cmd.unwrap_or_default())
        .collect::<Vec<_>>()
        .join(" ");

    // Port map: "80/tcp" -> [host bindings]
    let mut ports: Vec<String> = Vec::new();
    for (container_port, bindings) in c.network_settings.as_ref().and_then(|n| n.ports.clone()).unwrap_or_default() {
        match bindings {
            Some(list) if !list.is_empty() => {
                for b in list {
                    let ip = b.host_ip.unwrap_or_default();
                    let port = b.host_port.unwrap_or_default();
                    ports.push(format!("{}:{port} -> {container_port}", if ip.is_empty() { "0.0.0.0" } else { &ip }));
                }
            }
            _ => ports.push(format!("{container_port} (not published)")),
        }
    }
    ports.sort();
    ports.dedup();

    let mut labels: Vec<(String, String)> = config.labels.unwrap_or_default().into_iter().collect();
    labels.sort();

    Ok(ContainerDetails {
        id: c.id.unwrap_or_default(),
        name: c.name.unwrap_or_default().trim_start_matches('/').to_string(),
        image: config.image.unwrap_or_default(),
        created: c.created.unwrap_or_default(),
        state: state.status.map(|s| s.to_string()).unwrap_or_default(),
        started_at: state.started_at.unwrap_or_default(),
        finished_at: state.finished_at.unwrap_or_default(),
        exit_code: state.exit_code.unwrap_or_default(),
        health: state.health.and_then(|h| h.status).map(|s| s.to_string()),
        restart_policy: host
            .restart_policy
            .and_then(|p| p.name)
            .map(|n| n.to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "no".into()),
        restart_count: c.restart_count.unwrap_or_default(),
        command,
        working_dir: config.working_dir.unwrap_or_default(),
        env: config.env.unwrap_or_default(),
        ports,
        mounts: c
            .mounts
            .unwrap_or_default()
            .into_iter()
            .map(|m| MountInfo {
                kind: m.typ.map(|t| t.to_string()).unwrap_or_default(),
                // For volumes, show the volume name rather than its path in the VM.
                source: m.name.or(m.source).unwrap_or_default(),
                destination: m.destination.unwrap_or_default(),
                read_only: !m.rw.unwrap_or(true),
            })
            .collect(),
        networks: c
            .network_settings
            .and_then(|n| n.networks)
            .unwrap_or_default()
            .into_iter()
            .map(|(name, ep)| NetworkAttachment { name, ip_address: ep.ip_address.unwrap_or_default() })
            .collect(),
        labels,
    })
}

// ---------------------------------------------------------------------------
// Images: find unused, remove
// ---------------------------------------------------------------------------

/// An image that could be pruned.
#[derive(Serialize, Debug, PartialEq)]
pub struct PruneCandidate {
    pub id: String,
    pub label: String, // tag, or short ID for untagged images
    pub size: i64,
}

/// Images not used by any container (running or stopped).
/// `dangling_only` limits this to untagged images, like `docker image prune`;
/// otherwise it's every unused image, like `docker image prune -a`.
pub async fn unused_images(profile: &str, dangling_only: bool) -> AppResult<Vec<PruneCandidate>> {
    let docker = connect(profile)?;
    let images = docker
        .list_images(Some(ListImagesOptionsBuilder::new().all(false).build()))
        .await?;
    let containers = all_containers(&docker).await?;
    let in_use: HashSet<String> = containers.iter().filter_map(|c| c.image_id.clone()).collect();

    let rows = images.into_iter().map(|i| (i.id, i.repo_tags, i.size)).collect();
    Ok(select_unused_images(rows, &in_use, dangling_only))
}

/// The pure selection logic, split out so it can be unit-tested without Docker.
fn select_unused_images(
    images: Vec<(String, Vec<String>, i64)>,
    in_use: &HashSet<String>,
    dangling_only: bool,
) -> Vec<PruneCandidate> {
    images
        .into_iter()
        .filter(|(id, _, _)| !in_use.contains(id))
        .filter_map(|(id, tags, size)| {
            let tags: Vec<String> = tags.into_iter().filter(|t| t != "<none>:<none>").collect();
            if dangling_only && !tags.is_empty() {
                return None;
            }
            let label = tags.first().cloned().unwrap_or_else(|| {
                format!("<untagged> {}", id.trim_start_matches("sha256:").chars().take(12).collect::<String>())
            });
            Some(PruneCandidate { id, label, size })
        })
        .collect()
}

/// Result of a remove/prune: what went, what didn't, and disk space freed.
#[derive(Serialize)]
pub struct RemoveResult {
    pub removed: Vec<String>,
    /// (item, error message) for anything Docker refused to remove.
    pub failed: Vec<(String, String)>,
    /// Bytes freed, measured from Docker's disk usage before and after.
    pub reclaimed: i64,
}

/// Remove the given images. `force` removes images even if tagged in several
/// repositories or used by a stopped container.
pub async fn remove_images(profile: &str, ids: Vec<String>, force: bool) -> AppResult<RemoveResult> {
    let docker = connect_for_action(profile)?;
    let before = image_disk_usage(&docker).await;
    let mut removed = Vec::new();
    let mut failed = Vec::new();
    for id in ids {
        let options = RemoveImageOptions { force, ..Default::default() };
        match docker.remove_image(&id, Some(options), None).await {
            Ok(_) => removed.push(id),
            Err(e) => failed.push((id, AppError::from(e).message)),
        }
    }
    let after = image_disk_usage(&docker).await;
    Ok(RemoveResult { removed, failed, reclaimed: (before - after).max(0) })
}

async fn image_disk_usage(docker: &Docker) -> i64 {
    // Note: bollard can't encode the `type` filter, so we ask for everything.
    docker
        .df(Some(DataUsageOptions::default()))
        .await
        .ok()
        .and_then(|d| d.image_usage)
        .and_then(|u| u.total_size)
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Volumes: find unused, remove
// ---------------------------------------------------------------------------

/// Volumes not mounted by any container (running or stopped).
pub async fn unused_volumes(profile: &str) -> AppResult<Vec<String>> {
    let docker = connect(profile)?;
    let volumes = docker.list_volumes(None::<ListVolumesOptions>).await?;
    let containers = all_containers(&docker).await?;
    let names: Vec<String> = volumes.volumes.unwrap_or_default().into_iter().map(|v| v.name).collect();
    Ok(select_unused_volumes(names, &volumes_in_use(&containers)))
}

fn volumes_in_use(containers: &[ContainerSummary]) -> HashSet<String> {
    containers
        .iter()
        .flat_map(|c| c.mounts.iter().flatten())
        .filter_map(|m| m.name.clone())
        .collect()
}

fn select_unused_volumes(names: Vec<String>, in_use: &HashSet<String>) -> Vec<String> {
    names.into_iter().filter(|n| !in_use.contains(n)).collect()
}

/// Remove the given volumes. Docker refuses to remove a volume that's in use.
pub async fn remove_volumes(profile: &str, names: Vec<String>) -> AppResult<RemoveResult> {
    let docker = connect_for_action(profile)?;
    let before = volume_disk_usage(&docker).await;
    let mut removed = Vec::new();
    let mut failed = Vec::new();
    for name in names {
        match docker.remove_volume(&name, None::<RemoveVolumeOptions>).await {
            Ok(_) => removed.push(name),
            Err(e) => failed.push((name, AppError::from(e).message)),
        }
    }
    let after = volume_disk_usage(&docker).await;
    Ok(RemoveResult { removed, failed, reclaimed: (before - after).max(0) })
}

async fn volume_disk_usage(docker: &Docker) -> i64 {
    docker
        .df(Some(DataUsageOptions::default()))
        .await
        .ok()
        .and_then(|d| d.volume_usage)
        .and_then(|u| u.total_size)
        .unwrap_or(0)
}

async fn all_containers(docker: &Docker) -> AppResult<Vec<ContainerSummary>> {
    Ok(docker
        .list_containers(Some(ListContainersOptionsBuilder::new().all(true).build()))
        .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(items: &[&str]) -> HashSet<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn unused_images_skips_images_used_by_any_container() {
        let images = vec![
            ("sha256:aaa".into(), vec!["used:latest".into()], 10),
            ("sha256:bbb".into(), vec!["unused:latest".into()], 20),
            ("sha256:ccc".into(), vec!["<none>:<none>".into()], 30),
            ("sha256:ddd".into(), vec![], 40),
        ];
        let all = select_unused_images(images.clone(), &set(&["sha256:aaa"]), false);
        assert_eq!(all.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["sha256:bbb", "sha256:ccc", "sha256:ddd"]);
        assert_eq!(all[0].label, "unused:latest");
        assert_eq!(all[1].label, "<untagged> ccc");

        // Dangling only: untagged images that no container uses.
        let dangling = select_unused_images(images, &set(&["sha256:aaa", "sha256:ddd"]), true);
        assert_eq!(dangling.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), ["sha256:ccc"]);
    }

    #[test]
    fn unused_volumes_skips_mounted_volumes() {
        let names = vec!["db".into(), "cache".into(), "old".into()];
        assert_eq!(select_unused_volumes(names, &set(&["db"])), vec!["cache".to_string(), "old".to_string()]);
    }
}
