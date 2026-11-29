// Typed wrappers around the Rust commands in src-tauri/src/lib.rs.
// Each function calls `invoke("<command>")`, which runs the Rust function of
// the same name and returns its result as JSON. The types below mirror the
// Rust structs (Rust snake_case field names are kept as-is).

import { invoke } from "@tauri-apps/api/core";

// --- Errors -----------------------------------------------------------------

export type ErrorKind =
  | "colima_not_found"
  | "colima_not_running"
  | "docker_unreachable"
  | "other";

/** What every failing command rejects with (see src-tauri/src/error.rs). */
export interface AppError {
  kind: ErrorKind;
  message: string;
}

/** Turn anything thrown into an AppError, so the UI only handles one shape. */
export function toAppError(e: unknown): AppError {
  if (e && typeof e === "object" && "kind" in e && "message" in e) {
    return e as AppError;
  }
  return { kind: "other", message: String(e) };
}

// --- Colima -----------------------------------------------------------------

export interface ColimaInstance {
  name: string;
  status: string; // "Running" | "Stopped" | ...
  arch: string;
  cpus: number;
  memory: number; // bytes
  disk: number; // bytes
  runtime: string;
  address: string;
  /** Only present while the instance is running. */
  details: {
    driver: string;
    mount_type: string;
    docker_socket: string;
    kubernetes: boolean;
  } | null;
}

export const colimaInstances = () => invoke<ColimaInstance[]>("colima_instances");

// --- Docker -----------------------------------------------------------------

export interface EngineInfo {
  server_version: string;
  os: string;
  cpus: number;
  memory: number;
  containers_running: number;
  containers_paused: number;
  containers_stopped: number;
  images: number;
}

export interface Container {
  id: string;
  name: string;
  image: string;
  state: string; // running | exited | created | paused | restarting | dead
  status: string; // e.g. "Up 3 hours (healthy)"
  ports: string[];
  created: number; // unix seconds
  compose_project: string | null;
}

export interface ContainerStats {
  id: string;
  name: string;
  cpu_percent: number;
  memory_used: number;
  memory_limit: number;
}

export interface Image {
  id: string;
  tags: string[];
  size: number;
  created: number; // unix seconds
  containers: number;
}

export interface Volume {
  name: string;
  driver: string;
  mountpoint: string;
  created: string | null; // ISO date
}

export interface Network {
  id: string;
  name: string;
  driver: string;
  scope: string;
  subnet: string | null;
  internal: boolean;
}

// All Docker calls take the Colima profile whose socket to read from.
export const engineInfo = (profile: string) => invoke<EngineInfo>("engine_info", { profile });
export const listContainers = (profile: string) => invoke<Container[]>("list_containers", { profile });
export const containerStats = (profile: string) => invoke<ContainerStats[]>("container_stats", { profile });
export const listImages = (profile: string) => invoke<Image[]>("list_images", { profile });
export const listVolumes = (profile: string) => invoke<Volume[]>("list_volumes", { profile });
export const listNetworks = (profile: string) => invoke<Network[]>("list_networks", { profile });
