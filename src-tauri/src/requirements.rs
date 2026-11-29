//! Checks run at launch, so the UI can explain what's missing instead of
//! failing in confusing ways (e.g. on an Intel Mac, or with no Colima).

use std::process::Command;

use serde::Serialize;

#[derive(Serialize)]
pub struct Requirements {
    /// CPU architecture this copy of the app is running as ("aarch64" / "x86_64").
    pub arch: String,
    /// True on M-series Macs, even if the app runs under Rosetta.
    pub apple_silicon: bool,
    /// Path to `colima`, if found.
    pub colima_path: Option<String>,
    /// Path to the `docker` CLI, if found (recommended, not required by this app).
    pub docker_path: Option<String>,
}

pub fn check() -> Requirements {
    Requirements {
        arch: std::env::consts::ARCH.to_string(),
        apple_silicon: is_apple_silicon(),
        colima_path: crate::colima::find_binary("colima").map(|p| p.display().to_string()),
        docker_path: crate::colima::find_binary("docker").map(|p| p.display().to_string()),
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
