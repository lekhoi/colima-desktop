# Colima Desktop

A small, native macOS dashboard for [Colima](https://github.com/abiosoft/colima) — the
Docker Desktop-style experience (dashboard, stats, containers, images, volumes, networks)
without Docker Desktop's licensing.

> Status: read-only dashboard. It shows live data from your running Colima: a dashboard
> with live CPU/memory per container, plus containers, images, volumes, networks and
> Colima instances. Actions (start/stop, remove, logs) come later.

## Stack, and why

| Layer | Choice | Why |
|---|---|---|
| App shell | [Tauri 2](https://tauri.app) | Native window using macOS's built-in WebKit, so the app is a few MB instead of a bundled Chromium (Electron). Small, fast, MIT/Apache licensed. |
| Backend | Rust (in `src-tauri/`) | Runs natively with full system access. The UI calls Rust functions ("commands") through Tauri's `invoke()`. |
| Frontend | React + TypeScript, built with Vite | Widely known, typed, quick hot-reload during development. |
| Docker access | [`bollard`](https://crates.io/crates/bollard) crate | Talks to the Docker Engine API over Colima's socket (`~/.colima/default/docker.sock`) — containers, images, volumes, networks, stats, logs. |
| Colima info | the `colima` CLI | Instances, status and VM settings by running `colima list --json` / `colima status --json`. |

All dependencies are permissively licensed (MIT / Apache-2.0 / BSD / ISC). The project itself is MIT.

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
  its JSON output. Apps opened from Finder don't get your shell's PATH, so it also looks in
  `/opt/homebrew/bin` and `/usr/local/bin`.
- **Docker (socket):** Colima runs a real Docker Engine in its VM and exposes it on a Unix
  socket on your Mac. `docker.rs` talks to that socket with the `bollard` crate, the same
  API the `docker` CLI uses. Socket choice: `DOCKER_HOST` if it's a `unix://` socket,
  otherwise `~/.colima/<profile>/docker.sock` (`$COLIMA_HOME` is respected).
- **Profiles:** each Colima profile is its own VM with its own Docker engine. The sidebar
  shows the active one (the first running profile, or pick one if you have several).
- **Refreshing:** each page polls its command: live stats every 3 s, lists every 5–10 s.
- **Errors:** every command fails with `{ kind, message }` (`error.rs`), so the UI can show
  a friendly message like "Colima is not running" instead of a raw error.

To check the backend against your own Colima without the UI (from `src-tauri/`):

```bash
cargo test -- --ignored --nocapture
```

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
│   │   └── usePolling.ts # Fetch now + every N seconds
│   ├── components/       # Reusable pieces: Sidebar, DataTable (sortable/searchable),
│   │                     #   Page, ErrorState, StateBadge
│   └── views/            # One file per sidebar section (Dashboard, Containers, ...)
├── src-tauri/            # Backend (Rust) + app config
│   ├── src/main.rs       # Program entry; calls lib.rs
│   ├── src/lib.rs        # Builds the Tauri app; the commands the UI can call
│   ├── src/colima.rs     # Runs the colima CLI
│   ├── src/docker.rs     # Reads Docker data over the socket (bollard)
│   ├── src/error.rs      # Error type shared by all commands
│   ├── Cargo.toml        # Rust dependencies
│   ├── tauri.conf.json   # App name, window size, bundle settings
│   ├── capabilities/     # Which APIs the UI is allowed to call
│   └── icons/            # App icons (Tauri defaults for now)
├── package.json          # npm scripts + frontend dependencies
└── vite.config.ts        # Frontend dev server/build config
```

## Prerequisites

- macOS on Apple Silicon (Intel should work too, but is untested)
- Xcode Command Line Tools: `xcode-select --install`
- Rust (via [rustup](https://rustup.rs))
- Node.js 22 LTS (e.g. via nvm: `nvm install 22`)
- Colima (`brew install colima docker`), started with `colima start`

## Run and build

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

Build a release `.app` and `.dmg`:

```bash
npm run tauri build
```

Output: `src-tauri/target/release/bundle/macos/` and `.../bundle/dmg/`

The build isn't code-signed, so the first time you open a copied `.app`, macOS may
warn you; right-click → Open to allow it.

## License

[MIT](LICENSE) © Khoi
