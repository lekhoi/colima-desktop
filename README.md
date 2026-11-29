# Colima Desktop

A small, native macOS dashboard for [Colima](https://github.com/abiosoft/colima) — the
Docker Desktop-style experience (dashboard, stats, containers, images, volumes, networks)
without Docker Desktop's licensing.

> Status: early scaffold. The window and sidebar exist; the sections are placeholders.
> Live Docker/Colima data comes next.

## Stack, and why

| Layer | Choice | Why |
|---|---|---|
| App shell | [Tauri 2](https://tauri.app) | Native window using macOS's built-in WebKit, so the app is a few MB instead of a bundled Chromium (Electron). Small, fast, MIT/Apache licensed. |
| Backend | Rust (in `src-tauri/`) | Runs natively with full system access. The UI calls Rust functions ("commands") through Tauri's `invoke()`. |
| Frontend | React + TypeScript, built with Vite | Widely known, typed, quick hot-reload during development. |
| Docker access *(planned)* | [`bollard`](https://crates.io/crates/bollard) crate | Talks to the Docker Engine API over Colima's socket (`~/.colima/default/docker.sock`) — containers, images, volumes, networks, stats, logs. |
| Colima management *(planned)* | the `colima` CLI | Start/stop/status and VM settings by running `colima` commands (e.g. `colima status --json`). |

All dependencies are permissively licensed (MIT / Apache-2.0 / BSD / ISC). The project itself is MIT.

## Folder layout

```
.
├── index.html            # HTML entry that loads the React app
├── src/                  # Frontend (React + TypeScript)
│   ├── main.tsx          # Mounts <App/> into the page
│   ├── App.tsx           # App shell: sidebar + main area
│   ├── App.css           # Styles (follows macOS light/dark mode)
│   ├── sections.ts       # List of sidebar sections
│   └── components/
│       └── Sidebar.tsx   # Sidebar navigation
├── src-tauri/            # Backend (Rust) + app config
│   ├── src/main.rs       # Program entry; calls lib.rs
│   ├── src/lib.rs        # Builds the Tauri app; future commands live here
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
- Colima + the Docker CLI (`brew install colima docker`) — needed once live data is wired up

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
