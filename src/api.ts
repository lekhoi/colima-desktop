// Typed wrappers around the Rust commands in src-tauri/src/lib.rs.
// Each function calls `invoke("<command>")`, which runs the Rust function of
// the same name and returns its result as JSON. The types below mirror the
// Rust structs (Rust snake_case field names are kept as-is).

import { Channel, invoke } from "@tauri-apps/api/core";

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
  return { kind: "other", message: e instanceof Error ? e.message : String(e) };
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

// --- First-run setup and settings (src-tauri/src/setup.rs) -----------------------

/** "bundled": the Colima built into the app. "system": one the user installed. */
export type Mode = "bundled" | "system";

export interface Settings {
  mode: Mode | null;
  keep_running_on_quit: boolean;
  docker_contexts: string[];
  shell_path: boolean;
  created_zprofile: boolean;
  docker_scope: DockerScope | null; // null before setup / when using your own Colima
  previous_context: string | null;
  shared_folders: string[];
}

/** When a plain `docker` command uses Colima Desktop: with --context only, inside the shared folders, or always. */
export type DockerScope = "on_request" | "project_folders" | "everywhere";

export interface Detection {
  mode: Mode | null; // null on first run
  bundled: [string, string][]; // e.g. [["colima", "0.10.3"], ["lima", "2.3.0"], ["docker", "29.10.1"]]
  system_colima: string | null;
  system_colima_has_data: boolean;
  other_engines: { name: string; path: string }[];
  settings: Settings;
  data_dir: string;
  home: string; // e.g. "/Users/khoi"
  folder_suggestions: string[]; // usual project folders that exist, e.g. ["/Users/khoi/Projects"]
  docker_command: string | null; // a docker the user installed, e.g. "/opt/homebrew/bin/docker"
}

export interface BundledOptions {
  cpus: number;
  memory: number; // GiB
  disk: number; // GiB
  /** When docker uses this engine. Every choice adds the colima-desktop context. */
  docker_scope: DockerScope;
  add_to_shell_path: boolean;
  /** Folders containers can use (docker run -v, Compose bind mounts), shared writable. Empty shares nothing. */
  mounts: string[];
}

export type SettingOption = "shell_path" | "keep_running_on_quit";

export interface RemovalReport {
  deleted_vms: string[];
  removed_contexts: string[];
  removed_shell_path: boolean;
  removed_folders: string[];
}

export const detectSetup = () => invoke<Detection>("detect_setup");
export const chooseSystemColima = () => invoke<Settings>("use_system_colima");
export const setOption = (what: SettingOption, enabled: boolean) => invoke<Settings>("set_option", { what, enabled });
export const quitApp = () => invoke<void>("quit_app");
/** Stop a setup that is still starting Colima; `setupBundled` then rejects. */
export const cancelSetup = () => invoke<boolean>("cancel_setup");
export const setDockerScope = (scope: DockerScope) => invoke<Settings>("set_docker_scope", { scope });

/** Create and start the built-in Colima; `onLine` gets colima's output. */
export function setupBundled(options: BundledOptions, onLine: (line: string) => void) {
  const channel = new Channel<ColimaEvent>();
  channel.onmessage = (e) => e.event === "line" && onLine(e.data);
  return invoke<void>("setup_bundled", { options, onEvent: channel });
}

/** Undo everything the app did on this Mac; `onLine` gets progress. */
export function removeEverything(onLine: (line: string) => void) {
  const channel = new Channel<ColimaEvent>();
  channel.onmessage = (e) => e.event === "line" && onLine(e.data);
  return invoke<RemovalReport>("remove_everything", { onEvent: channel });
}

// --- Actions --------------------------------------------------------------------
// Tauri converts Rust's snake_case argument names to camelCase here.

export type ContainerAction = "start" | "stop" | "restart" | "pause" | "unpause";

export const containerAction = (profile: string, id: string, action: ContainerAction) =>
  invoke<void>("container_action", { profile, id, action });

export const removeContainer = (profile: string, id: string, force: boolean, removeVolumes: boolean) =>
  invoke<void>("remove_container", { profile, id, force, removeVolumes });

export interface ContainerDetails {
  id: string;
  name: string;
  image: string;
  created: string;
  state: string;
  started_at: string;
  finished_at: string;
  exit_code: number;
  health: string | null;
  restart_policy: string;
  restart_count: number;
  command: string;
  working_dir: string;
  env: string[];
  ports: string[];
  mounts: { kind: string; source: string; destination: string; read_only: boolean }[];
  networks: { name: string; ip_address: string }[];
  labels: [string, string][];
}

export const containerDetails = (profile: string, id: string) =>
  invoke<ContainerDetails>("container_details", { profile, id });

export interface PruneCandidate {
  id: string;
  label: string;
  size: number;
}

/** Result of removing images/volumes. `reclaimed` is bytes freed. */
export interface RemoveResult {
  removed: string[];
  failed: [string, string][];
  reclaimed: number;
}

export const unusedImages = (profile: string, danglingOnly: boolean) =>
  invoke<PruneCandidate[]>("unused_images", { profile, danglingOnly });
export const removeImages = (profile: string, ids: string[], force: boolean) =>
  invoke<RemoveResult>("remove_images", { profile, ids, force });
export const unusedVolumes = (profile: string) => invoke<string[]>("unused_volumes", { profile });
export const removeVolumes = (profile: string, names: string[]) =>
  invoke<RemoveResult>("remove_volumes", { profile, names });

// --- Streaming: logs and Colima start/stop ----------------------------------------
// A Channel is a one-way pipe from Rust to this page: Rust calls `send`, and
// `onmessage` runs here for every message.

export interface LogLine {
  stream: "stdout" | "stderr";
  text: string;
}
export type LogEvent = { event: "lines"; data: LogLine[] } | { event: "end"; data: { error: string | null } };

/** Start streaming logs. Returns a function that stops the stream. */
export async function streamLogs(
  profile: string,
  id: string,
  tail: string,
  follow: boolean,
  onEvent: (e: LogEvent) => void,
): Promise<() => void> {
  const channel = new Channel<LogEvent>();
  channel.onmessage = onEvent;
  const streamId = await invoke<number>("stream_logs", { profile, id, tail, follow, onEvent: channel });
  return () => void invoke("stop_logs", { streamId });
}

export type ColimaEvent = { event: "line"; data: string } | { event: "done"; data: { success: boolean } };

/** Run `colima start|stop|restart`; resolves when it finishes. */
export function colimaAction(profile: string, action: "start" | "stop" | "restart", onEvent: (e: ColimaEvent) => void) {
  const channel = new Channel<ColimaEvent>();
  channel.onmessage = onEvent;
  return invoke<void>("colima_action", { profile, action, onEvent: channel });
}
