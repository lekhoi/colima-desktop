# Colima Desktop

A small, native macOS app for [Colima](https://github.com/abiosoft/colima): a Docker
Desktop-style dashboard (live stats, containers, logs, images, volumes, networks) for people
who run Docker through Colima instead of Docker Desktop.

## Mission

**Docker on your Mac: free, open, and leaves no trace.**

Colima Desktop takes care of running and managing containers so developers can spend their
time innovating and solving real problems.

Principles:

1. **Free and open, for good:** MIT-licensed and built only on permissively licensed parts,
   so no team ever has to count seats.
2. **One download:** install the app and it sets up Docker. No Homebrew, no terminal steps,
   no admin password.
3. **Leave no trace:** everything lives inside the app and one folder, and
   "Remove everything" really means everything.
4. **Respect what's already there:** your Docker setup, your files and your other tools stay
   yours. Anything that reaches outside the app is opt-in and undoable.
5. **Targeted:** focused on, and built for, Apple Silicon Macs only.
6. **Nothing hidden:** it shows what it runs, explains what it changes, and asks before
   anything destructive.

<!-- Screenshot: add docs/screenshot.png and uncomment
![Colima Desktop](docs/screenshot.png)
-->

> Not affiliated with Colima or Docker, Inc. "Docker" is a trademark of Docker, Inc.

## Features

- **Dashboard:** Colima VM status, counts, live CPU/memory per running container.
- **Containers:** start, stop, restart, remove (optionally with anonymous volumes).
  Click a name for details (ports, mounts, networks, env, labels; pause/resume) and
  **live logs** (follow, last N lines, search, auto-scroll).
- **Images:** remove (with force), prune dangling or all unused images.
- **Volumes:** remove, prune unused volumes.
- **Networks:** list.
- **Colima:** each profile's resources; start, stop and restart with colima's output shown live.
- Actions are icon buttons with tooltips. Remove is red, last, and set apart by a divider.
- Every destructive action asks first and names exactly what will be affected
  (start/stop/restart don't ask: they're easy to undo). Results show
  as toasts, including disk space reclaimed.
- **Sets up Colima for you:** on first launch, use the Colima you already have, or let the
  app run its own built-in copy. Nothing is installed system-wide, and
  **Settings → Remove everything** leaves no trace. You choose when `docker` uses it:
  in your project folders (default), everywhere, or only with `--context colima-desktop`. See
  [docs/first-run-setup.md](docs/first-run-setup.md).

## Requirements

- A Mac with Apple Silicon (M1 or later) running macOS 13 Ventura or newer
  (Intel Macs aren't supported: macOS itself shows that the app isn't supported on that Mac)

That's all: Colima, Lima, the Docker CLI, Compose and Buildx are built into the app. If you already use
[Colima](https://github.com/abiosoft/colima) from Homebrew, the app can use that instead.

## Install

1. Download `Colima Desktop_<version>_aarch64.dmg` from the
   [Releases](../../releases) page.
2. Open it and drag **Colima Desktop** to Applications.

Releases are signed with an Apple Developer ID and notarised by Apple, so the app opens
normally with no security warnings.

## Build from source

### Prerequisites

- Xcode Command Line Tools: `xcode-select --install`
- Rust (via [rustup](https://rustup.rs))
- Node.js 22 LTS (e.g. via nvm: `nvm install 22`)
- Nothing else: `scripts/fetch-runtime.sh` downloads the bundled Colima, Lima and docker
  CLI (pinned versions, checked against SHA-256) the first time you run or build.

Install dependencies (once):

```bash
npm install
```

Run in development mode (opens the app window, hot-reloads UI changes):

```bash
npm run tauri dev
```

Build a debug `.app` (faster to compile):

```bash
npm run tauri build -- --debug
```

Output: `src-tauri/target/debug/bundle/macos/Colima Desktop.app`

Build a release `.app` and `.dmg` (Apple Silicon only; Intel Macs aren't supported):

```bash
npm run build:release
```

Output: `src-tauri/target/aarch64-apple-darwin/release/bundle/macos/Colima Desktop.app`
and `.../bundle/dmg/Colima Desktop_0.1.0_aarch64.dmg`.

### Signing a release

Release builds are signed with a Developer ID and notarised by Apple. With the one-time
setup described at the top of `scripts/release.sh` done (a Developer ID Application
certificate in your keychain and a saved `notarytool` profile):

```bash
scripts/release.sh
```

Release routine: update [CHANGELOG.md](CHANGELOG.md), bump the version in `package.json`,
`src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (for a release candidate like
`0.2.0-rc.1`, `tauri.conf.json` keeps the plain `0.2.0`, because macOS app versions are
numbers only), run `scripts/release.sh`, then create the GitHub release (tag `v<version>`;
tick "Set as a pre-release" for `-rc` versions) and paste that version's changelog section
as the notes.

## How it works

The app gets its data two ways:

```
 React UI (src/)                     Rust (src-tauri/src/)
 ───────────────                     ─────────────────────
 views/*View.tsx                     lib.rs   #[tauri::command] functions
   └─ api.ts  ── invoke("…") ──────►   ├─ colima.rs ──► runs `colima list/status --json`
                                       └─ docker.rs ──► bollard ──► ~/.colima/<profile>/docker.sock
                                                                        (Docker Engine inside the Colima VM)
```

- **Colima (CLI):** Colima has no API, so `colima.rs` runs the `colima` command and parses
  its JSON output. `runtime.rs` decides which `colima`: the one built into the app (data in
  `~/.colima-desktop`) or your own (data in `~/.colima`; apps opened from Finder don't get
  your shell's PATH, so it also looks in `/opt/homebrew/bin` and `/usr/local/bin`).
- **Docker (socket):** Colima runs a real Docker Engine in its VM and exposes it on a Unix
  socket on your Mac. `docker.rs` talks to that socket with the `bollard` crate, the same
  API the `docker` CLI uses. Socket choice: `DOCKER_HOST` if it's a `unix://` socket,
  otherwise `<colima home>/<profile>/docker.sock`.
- **Profiles:** each Colima profile is its own VM with its own Docker engine. The sidebar
  shows the active one (the first running profile, or pick one if you have several).
- **Refreshing:** each page polls its command: live stats every 3 s, lists every 5–10 s.
- **Errors:** every command fails with `{ kind, message }` (`error.rs`), so the UI can show
  a friendly message like "Colima is not running" instead of a raw error.
- **Streaming:** logs and `colima start/stop` output arrive line by line over a Tauri
  `Channel` (a one-way pipe from Rust to the page) rather than all at once.
- **Pruning** is two-step on purpose: the app first lists exactly which unused images or
  volumes would go (nothing deleted), you confirm, and then it removes exactly that list.
  Space reclaimed is measured from Docker's disk usage before and after.

### Tests

From `src-tauri/`:

```bash
cargo test                       # offline unit tests (prune selection, log line splitting)
cargo test reads_colima -- --ignored --nocapture        # read everything from your running Colima
cargo test actions_on_throwaway -- --ignored --nocapture
```

The last one exercises every action, but only on throwaway resources named `cd-test*`
plus a freshly pulled `hello-world` image. See the comment above it in `src-tauri/src/lib.rs`
for the commands that create them first. It never touches anything else.

## Stack, and why

| Layer | Choice | Why |
|---|---|---|
| App shell | [Tauri 2](https://tauri.app) | Native window using macOS's built-in WebKit, so the app is a few MB instead of a bundled Chromium (Electron). Small, fast, MIT/Apache licensed. |
| Backend | Rust (in `src-tauri/`) | Runs natively with full system access. The UI calls Rust functions ("commands") through Tauri's `invoke()`. |
| Frontend | React + TypeScript, built with Vite | Widely known, typed, quick hot-reload during development. |
| Icons | [`lucide-react`](https://lucide.dev) | Clean, consistent icon set; ISC licence; only the icons used end up in the app. |
| Docker access | [`bollard`](https://crates.io/crates/bollard) crate | Talks to the Docker Engine API over Colima's socket (`~/.colima/default/docker.sock`) — containers, images, volumes, networks, stats, logs. |
| Colima control | the `colima` CLI | Lists profiles (`colima list --json`, `colima status --json`) and runs `colima start/stop/restart`, streaming its output. |

All dependencies are permissively licensed (MIT / Apache-2.0 / BSD / ISC). The project itself is MIT.

## Folder layout

```
.
├── index.html            # HTML entry that loads the React app
├── src/                  # Frontend (React + TypeScript)
│   ├── main.tsx          # Mounts <App/> into the page
│   ├── App.tsx           # App shell: sidebar + active page; picks the Colima profile
│   ├── App.css           # Styles (follows macOS light/dark mode)
│   ├── api.ts            # Typed wrappers for the Rust commands
│   ├── format.ts         # Bytes / "3 days ago" / short ID helpers
│   ├── sections.ts       # List of sidebar sections
│   ├── hooks/
│   │   ├── usePolling.ts # Fetch now + every N seconds
│   │   └── useAction.ts  # Run an action: busy state, toast, refresh
│   ├── components/       # Reusable pieces: Sidebar, DataTable (sortable/searchable), Page,
│   │                     #   Modal, ConfirmDialog, Feedback (toasts), PruneDialog,
│   │                     #   ContainerActions, LogViewer, SetupWizard, ...
│   └── views/            # One file per sidebar section (Dashboard, Containers, ...)
├── src-tauri/            # Backend (Rust) + app config
│   ├── src/main.rs       # Program entry; calls lib.rs
│   ├── src/lib.rs        # Builds the Tauri app; the commands the UI can call
│   ├── src/colima.rs     # Runs the colima CLI
│   ├── src/docker.rs     # Reads Docker data over the socket (bollard)
│   ├── src/actions.rs    # Container actions, details, remove/prune images & volumes
│   ├── src/logs.rs       # Streams container logs
│   ├── src/runtime.rs    # Which colima to run (built-in or yours), and its environment
│   ├── src/setup.rs      # First-run setup, opt-ins, stop on quit, Remove everything
│   ├── src/settings.rs   # ~/.colima-desktop/settings.json
│   ├── src/error.rs      # Error type shared by all commands
│   ├── Cargo.toml        # Rust dependencies
│   ├── tauri.conf.json   # App name, window size, bundle settings
│   ├── capabilities/     # Which APIs the UI is allowed to call
│   ├── entitlements/     # limactl's virtualization entitlement (kept when re-signing)
│   ├── runtime/          # Bundled colima/limactl/docker (downloaded, not committed)
│   └── icons/            # App icons (Tauri defaults for now)
├── package.json          # npm scripts + frontend dependencies
└── vite.config.ts        # Frontend dev server/build config
```

## Contributing

Issues and pull requests are welcome. Please run `npx tsc --noEmit` and `cargo test`
(in `src-tauri/`) before opening a PR.

## License

[MIT](LICENSE) © Khoi
