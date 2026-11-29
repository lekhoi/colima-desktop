//! Reading Docker data (containers, images, ...) through Colima's Docker socket.
//!
//! Colima runs a real Docker Engine inside its VM and exposes it on a Unix
//! socket on your Mac. The `bollard` crate speaks the Docker Engine API over
//! that socket, the same way the `docker` CLI does. Everything here is
//! read-only.
//!
//! Each function returns small structs with just the fields the UI shows,
//! rather than bollard's large API types.

use std::collections::BTreeSet;

use bollard::query_parameters::{
    ListContainersOptionsBuilder, ListImagesOptionsBuilder, ListNetworksOptions,
    ListVolumesOptions, StatsOptionsBuilder,
};
use bollard::{Docker, API_DEFAULT_VERSION};
use futures_util::future::join_all;
use futures_util::StreamExt;
use serde::Serialize;

use crate::colima;
use crate::error::{AppError, AppResult, ErrorKind};

/// Seconds to wait for Docker before giving up on a read.
const TIMEOUT_SECS: u64 = 10;
/// Actions can be slow: stopping a container waits up to 10 s for it to exit
/// before killing it, and removing large images takes a while.
pub(crate) const ACTION_TIMEOUT_SECS: u64 = 120;

/// Pick the socket to use, in order:
/// 1. `DOCKER_HOST`, if it points at a Unix socket (lets power users override);
/// 2. the selected Colima profile's socket, `~/.colima/<profile>/docker.sock`.
fn socket_for(profile: &str) -> String {
    if let Ok(host) = std::env::var("DOCKER_HOST") {
        if host.starts_with("unix://") {
            return host;
        }
    }
    colima::docker_socket_path(profile).to_string_lossy().into_owned()
}

/// Open a client for the given Colima profile. This doesn't touch the
/// socket yet; the first request does.
pub(crate) fn connect(profile: &str) -> AppResult<Docker> {
    connect_with_timeout(profile, TIMEOUT_SECS)
}

pub(crate) fn connect_with_timeout(profile: &str, timeout_secs: u64) -> AppResult<Docker> {
    let socket = socket_for(profile);
    let path = socket.trim_start_matches("unix://");
    if !std::path::Path::new(path).exists() {
        return Err(AppError::new(
            ErrorKind::ColimaNotRunning,
            format!("Colima profile \"{profile}\" is not running (no Docker socket at {path})."),
        ));
    }
    Docker::connect_with_unix(&socket, timeout_secs, API_DEFAULT_VERSION).map_err(Into::into)
}

// ---------------------------------------------------------------------------
// Containers
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Container {
    pub id: String,
    pub name: String,
    pub image: String,
    /// Short machine-friendly state: running, exited, created, paused, ...
    pub state: String,
    /// Human text from Docker, e.g. "Up 3 hours (healthy)".
    pub status: String,
    /// e.g. ["0.0.0.0:8080->80/tcp"]
    pub ports: Vec<String>,
    /// Unix timestamp (seconds).
    pub created: i64,
    /// Compose project, if the container was started by docker compose.
    pub compose_project: Option<String>,
}

/// All containers, including stopped ones (like `docker ps -a`).
pub async fn list_containers(profile: &str) -> AppResult<Vec<Container>> {
    let docker = connect(profile)?;
    let options = ListContainersOptionsBuilder::new().all(true).build();
    let summaries = docker.list_containers(Some(options)).await?;

    Ok(summaries
        .into_iter()
        .map(|c| {
            // Docker returns names with a leading slash: "/my-app".
            let name = c
                .names
                .as_ref()
                .and_then(|n| n.first())
                .map(|n| n.trim_start_matches('/').to_string())
                .unwrap_or_default();

            // Published ports. Docker lists IPv4 and IPv6 bindings separately,
            // so we collect into a set to drop duplicates.
            let ports: BTreeSet<String> = c
                .ports
                .unwrap_or_default()
                .into_iter()
                .map(|p| {
                    let proto = p.typ.map(|t| t.to_string()).unwrap_or_else(|| "tcp".into());
                    match p.public_port {
                        Some(public) => format!("{public}->{}/{proto}", p.private_port),
                        None => format!("{}/{proto}", p.private_port),
                    }
                })
                .collect();

            Container {
                id: c.id.unwrap_or_default(),
                name,
                image: c.image.unwrap_or_default(),
                state: c.state.map(|s| s.to_string()).unwrap_or_default(),
                status: c.status.unwrap_or_default(),
                ports: ports.into_iter().collect(),
                created: c.created.unwrap_or_default(),
                compose_project: c
                    .labels
                    .and_then(|l| l.get("com.docker.compose.project").cloned()),
            }
        })
        .collect())
}

// ---------------------------------------------------------------------------
// Stats (CPU / memory) for running containers
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct ContainerStats {
    pub id: String,
    pub name: String,
    /// Percent of one CPU core; can exceed 100 on multi-core (same as `docker stats`).
    pub cpu_percent: f64,
    pub memory_used: u64,
    pub memory_limit: u64,
}

/// One snapshot of CPU/memory for every running container (like one frame
/// of `docker stats`). Containers are queried in parallel.
pub async fn container_stats(profile: &str) -> AppResult<Vec<ContainerStats>> {
    let docker = connect(profile)?;
    let options = ListContainersOptionsBuilder::new().all(false).build();
    let running = docker.list_containers(Some(options)).await?;

    let futures = running.into_iter().filter_map(|c| c.id).map(|id| {
        let docker = docker.clone();
        async move { stats_for(&docker, &id).await }
    });

    // A container that stops mid-query just drops out of the list.
    Ok(join_all(futures).await.into_iter().flatten().collect())
}

async fn stats_for(docker: &Docker, id: &str) -> Option<ContainerStats> {
    // stream=false: Docker samples twice ~1s apart and returns one result
    // containing both the current ("cpu_stats") and previous ("precpu_stats")
    // readings, which we need to compute a CPU percentage.
    let options = StatsOptionsBuilder::new().stream(false).build();
    let s = docker.stats(id, Some(options)).next().await?.ok()?;

    // CPU %: how much CPU time the container used, as a share of the whole
    // machine's CPU time over the same interval, times the number of cores.
    // This is the same formula `docker stats` uses.
    let cpu = s.cpu_stats.as_ref();
    let pre = s.precpu_stats.as_ref();
    let total = |c: Option<&bollard::models::ContainerCpuStats>| {
        c.and_then(|c| c.cpu_usage.as_ref()).and_then(|u| u.total_usage).unwrap_or(0)
    };
    let system = |c: Option<&bollard::models::ContainerCpuStats>| {
        c.and_then(|c| c.system_cpu_usage).unwrap_or(0)
    };
    let cpu_delta = total(cpu).saturating_sub(total(pre)) as f64;
    let system_delta = system(cpu).saturating_sub(system(pre)) as f64;
    let cores = cpu.and_then(|c| c.online_cpus).unwrap_or(1) as f64;
    let cpu_percent = if system_delta > 0.0 { cpu_delta / system_delta * cores * 100.0 } else { 0.0 };

    // Memory: Docker's raw "usage" includes reclaimable file cache, so like
    // `docker stats` we subtract `inactive_file` (cgroup v2).
    let mem = s.memory_stats.as_ref();
    let usage = mem.and_then(|m| m.usage).unwrap_or(0);
    let cache = mem
        .and_then(|m| m.stats.as_ref())
        .and_then(|st| st.get("inactive_file").copied())
        .unwrap_or(0);

    Some(ContainerStats {
        id: id.to_string(),
        name: s.name.unwrap_or_default().trim_start_matches('/').to_string(),
        cpu_percent,
        memory_used: usage.saturating_sub(cache),
        memory_limit: mem.and_then(|m| m.limit).unwrap_or(0),
    })
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Image {
    /// Full ID ("sha256:...").
    pub id: String,
    /// e.g. ["caddy:latest"]; empty for dangling (untagged) images.
    pub tags: Vec<String>,
    /// Bytes.
    pub size: i64,
    /// Unix timestamp (seconds).
    pub created: i64,
    /// Number of containers using it (-1 if Docker didn't compute it).
    pub containers: i64,
}

pub async fn list_images(profile: &str) -> AppResult<Vec<Image>> {
    let docker = connect(profile)?;
    let options = ListImagesOptionsBuilder::new().all(false).build();
    let images = docker.list_images(Some(options)).await?;

    // Docker reports "<none>:<none>" for untagged images; hide that noise.
    Ok(images
        .into_iter()
        .map(|i| Image {
            id: i.id,
            tags: i.repo_tags.into_iter().filter(|t| t != "<none>:<none>").collect(),
            size: i.size,
            created: i.created,
            containers: i.containers,
        })
        .collect())
}

// ---------------------------------------------------------------------------
// Volumes
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Volume {
    pub name: String,
    pub driver: String,
    /// Path inside the Colima VM (not on your Mac).
    pub mountpoint: String,
    /// RFC 3339 date string, if Docker knows it.
    pub created: Option<String>,
}

pub async fn list_volumes(profile: &str) -> AppResult<Vec<Volume>> {
    let docker = connect(profile)?;
    let response = docker.list_volumes(None::<ListVolumesOptions>).await?;
    Ok(response
        .volumes
        .unwrap_or_default()
        .into_iter()
        .map(|v| Volume {
            name: v.name,
            driver: v.driver,
            mountpoint: v.mountpoint,
            created: v.created_at,
        })
        .collect())
}

// ---------------------------------------------------------------------------
// Networks
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Network {
    pub id: String,
    pub name: String,
    pub driver: String,
    pub scope: String,
    /// e.g. "172.18.0.0/16"
    pub subnet: Option<String>,
    pub internal: bool,
}

pub async fn list_networks(profile: &str) -> AppResult<Vec<Network>> {
    let docker = connect(profile)?;
    let networks = docker.list_networks(None::<ListNetworksOptions>).await?;
    Ok(networks
        .into_iter()
        .map(|n| Network {
            id: n.id.unwrap_or_default(),
            name: n.name.unwrap_or_default(),
            driver: n.driver.unwrap_or_default(),
            scope: n.scope.unwrap_or_default(),
            subnet: n
                .ipam
                .and_then(|ipam| ipam.config)
                .and_then(|cfg| cfg.into_iter().find_map(|c| c.subnet)),
            internal: n.internal.unwrap_or(false),
        })
        .collect())
}

// ---------------------------------------------------------------------------
// Engine summary (for the dashboard)
// ---------------------------------------------------------------------------

#[derive(Serialize)]
pub struct EngineInfo {
    pub server_version: String,
    pub os: String,
    pub cpus: i64,
    pub memory: i64,
    pub containers_running: i64,
    pub containers_paused: i64,
    pub containers_stopped: i64,
    pub images: i64,
}

pub async fn engine_info(profile: &str) -> AppResult<EngineInfo> {
    let docker = connect(profile)?;
    let info = docker.info().await?;
    Ok(EngineInfo {
        server_version: info.server_version.unwrap_or_default(),
        os: info.operating_system.unwrap_or_default(),
        cpus: info.ncpu.unwrap_or_default(),
        memory: info.mem_total.unwrap_or_default(),
        containers_running: info.containers_running.unwrap_or_default(),
        containers_paused: info.containers_paused.unwrap_or_default(),
        containers_stopped: info.containers_stopped.unwrap_or_default(),
        images: info.images.unwrap_or_default(),
    })
}
