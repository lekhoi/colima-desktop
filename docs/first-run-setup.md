# First-run setup: how Colima Desktop installs Colima

Colima Desktop can set up Colima by itself, so a new user only installs the app.
This page explains how, and why it's built this way.

## What the user sees

On first launch, a short setup appears:

1. **Choose.** If Colima is already installed (for example with Homebrew), the app offers
   to keep using it. Otherwise (or if the user prefers) it offers **Set up Colima for me**,
   which uses the copy of Colima built into the app. Other Docker apps it finds
   (Docker Desktop, Rancher Desktop, OrbStack, Podman Desktop) are mentioned. They can stay
   installed, because each one uses its own Docker socket. **Quit** closes the app
   without setting anything up.
2. **Configure** (built-in Colima only): CPUs, memory and disk, the shared folders, when
   `docker` should use Colima Desktop, and whether to add a `docker` command (below).
3. **Start.** Colima's own output is shown live. The first start downloads a small Linux
   image (~300 MB), so it takes a few minutes.

The choice is saved, and the setup never appears again unless the user removes everything.

## The main rule: leave no trace

Moving from Docker Desktop to Rancher to Colima usually means hunting down leftovers:
sockets in `/var/run`, helper services, PATH entries and Docker contexts. The built-in
Colima avoids all of that:

| What | Where it goes |
|---|---|
| The programs (`colima`, `limactl`, `docker`) | Inside the app: `Colima Desktop.app/Contents/Resources/runtime/` |
| VMs, settings, sockets | `~/.colima-desktop/colima` (`COLIMA_HOME`; Lima's files are in its `_lima` folder) |
| Downloaded Linux images | `~/.colima-desktop/cache` (`COLIMA_CACHE_HOME`) |
| The Docker context Colima makes for itself | `~/.colima-desktop/docker` (`DOCKER_CONFIG`) |
| The app's settings | `~/.colima-desktop/settings.json` |

It **never** needs an admin password, writes to system folders, takes over
`/var/run/docker.sock`, switches the current Docker context, adds login items or
leaves background helpers. Quitting the app also stops the VM, unless the user ticks
"Keep Docker running after I quit" in Settings.

The built-in programs run with a PATH that contains only the app's own folder and the
system folders. That way a Homebrew `limactl` or `docker` can never get mixed in, and a
Homebrew Colima in `~/.colima` is never touched. Both can be installed side by side.

### Shared folders

Colima normally shares the whole home folder with the VM. Then macOS asks for
permission whenever something reaches Desktop, Documents or Downloads through it, which
is confusing and easy to trigger. So the built-in Colima shares **only the folders the
user picks** in the setup wizard (writable, for `docker run -v` and Compose bind
mounts). The wizard suggests the usual project folders that exist, such as `~/Projects`,
`~/Developer` or `~/code`, none of which macOS protects. Users can add others, or
choose the whole home folder knowing it brings the prompts. With nothing picked it
starts with `--mount none`; containers can still use volumes.

If none of the usual project folders exists, the wizard instead offers (ticked by
default) to create `~/Projects` and share it. Setup creates any missing shared folder
inside the home folder before starting Colima, and refuses a missing folder anywhere
else. "Remove everything" never deletes shared folders, including a `~/Projects` the app
created, because they hold the user's own files.

### Not touching `~/.ssh/config`

By default Colima adds `Include <COLIMA_HOME>/ssh_config` to the top of `~/.ssh/config`
and never removes it, even on `colima delete`. The built-in Colima starts with
`--ssh-config=false` (saved in the profile's `colima.yaml`), and "Remove everything"
also removes that one line if it got there anyway.

### Why `~/.colima-desktop` and not `~/Library/Application Support`

Colima and Lima put Unix sockets inside their data folder, and macOS limits a socket's
full path to 104 characters. `~/Library/Application Support/dev.colimadesktop.app/...`
is long and contains a space, which breaks for longer user or profile names. A short
dot-folder in the home folder is what Colima (`~/.colima`) and Lima (`~/.lima`) use too.

### Which engine `docker` uses

The docker CLI picks its engine from, in order: `DOCKER_HOST`, then `DOCKER_CONTEXT` (or
`--context`), then `currentContext` in `~/.docker/config.json`. The built-in Colima always
adds a **`colima-desktop` Docker context** to `~/.docker`, so VS Code and other tools can
reach it, and the user picks **when a plain `docker` uses it** (wizard and Settings,
saved as `docker_scope` in `settings.json`):

- **In my project folders** (default, recommended). Inside the shared folders, `docker`
  and `docker compose` use Colima Desktop; elsewhere, the user's usual Docker. A zsh
  `chpwd` hook in the `~/.zprofile` block sets `DOCKER_CONTEXT=colima-desktop` on every
  `cd` into a shared folder (and once when the shell starts), and unsets it on leaving.
  It never overrides a `DOCKER_HOST` or a `DOCKER_CONTEXT` the user set, and if the user
  changes `DOCKER_CONTEXT` while inside, theirs wins. The folder list comes from
  `~/.colima-desktop/shared-folders` (one path per line, kept by the app), so changing the
  shares never edits `~/.zprofile` again. Takes effect in new Terminal windows.
- **Everywhere.** `colima-desktop` becomes the current context (`docker context use`).
  The previous one (or none) is saved in `settings.json` and switched back when the user
  picks another option or removes everything, but only if `colima-desktop` is still the
  current context: if they switched since, their choice wins.
- **Only when I ask.** Nothing changes: `docker --context colima-desktop …`.

Switching options undoes the previous one first.

Limits of the project-folders option: it lives in the shell, so only zsh login shells
(Terminal, iTerm, VS Code's terminal) see it. GUI tools such as VS Code's Docker panel read
`~/.docker` directly and show the current context's engine; point them at
`colima-desktop` in their own settings, or use "Everywhere". Bash and fish users can set
`DOCKER_CONTEXT` themselves.

### The `docker` command in Terminal

For Macs without a docker command (ticked by default when the app finds none). It adds
a line to the same marked `~/.zprofile` block that puts `~/.colima-desktop/bin` at the
*end* of PATH, so an existing docker keeps priority. That folder holds a tiny script which
runs the docker inside the app and, if nothing else picks an engine, uses ours. The
script is rewritten at every launch, so it keeps working if the app is moved.

`docker compose` and `docker build` need the Compose and Buildx plugins. docker finds
plugins through its config folder, and the app doesn't edit the user's `~/.docker` for
this, so the script runs the bundled plugins directly ("standalone" mode) for
`docker compose …`, `docker buildx …` and `docker build …`. The trade-off: options
before the command (`docker --context x compose up`) aren't passed through that way; use
`DOCKER_CONTEXT=x docker compose up`. The app's own docker (with its private
`DOCKER_CONFIG`) finds the plugins normally, through `cliPluginsExtraDirs`.

All of this is recorded in `settings.json`, can be changed in Settings, and is undone by
"Remove everything". `~/.zprofile` only ever gets one marked block; if the app created
the file, it removes it again when the block goes.

### Remove everything

Settings → Remove everything:

1. deletes the built-in Colima VMs (with all containers, images and volumes in them),
2. switches the current Docker context back if the app switched it, then removes the
   Docker contexts and the `~/.zprofile` block the app added,
3. deletes `~/.colima-desktop` and the app's standard macOS folders
   (`~/Library/Caches`, `~/Library/WebKit`, `~/Library/Saved Application State`),
4. quits. The user then drags the app to the Trash.

A user's own Colima and `~/.colima` are never touched, even when they used it through the app.

## What's bundled

| Program | Licence | Why |
|---|---|---|
| colima | MIT | Manages the VM and Docker inside it |
| limactl + Lima's `lima` script, Linux guest agent and templates | Apache-2.0 | Runs the VM, using Apple's Virtualization framework (`vz`), so QEMU isn't needed |
| docker CLI (client only, no engine) | Apache-2.0 | Colima needs it to talk to Docker; also used for the opt-ins |
| docker-compose plugin | Apache-2.0 | `docker compose` |
| docker-buildx plugin | Apache-2.0 | `docker buildx`, and what `docker build` uses |

Apple Silicon only, like the app itself (it is built for `aarch64-apple-darwin` only, so
Intel Macs can't open it).
It adds about 180 MB to the app (Buildx alone is 65 MB, Compose 32 MB). Licence texts are in `Contents/Resources/runtime/licenses`.

## Updating the bundled programs

Versions and SHA-256 checksums are pinned in `scripts/runtime-versions.env`.
`scripts/fetch-runtime.sh` downloads them before every `tauri dev`/`tauri build` (only when
the versions change) and refuses any file whose checksum doesn't match.

To update: change a version, run `scripts/fetch-runtime.sh --print-hashes`, paste the new
hash, test, release. Users get the new Colima with the next app release, the same way
Docker Desktop ships its engine. Existing VMs keep working: Colima upgrades them on the
next start.

## Signing and notarising

Apple's notary service rejects an app that contains any unsigned program. Tauri only signs
the app itself, so `scripts/release.sh` signs `colima`, `limactl`, `docker` and the two
plugins first with
the same Developer ID and the hardened runtime. `limactl` keeps its
`com.apple.security.virtualization` entitlement (`src-tauri/entitlements/limactl.plist`).
Without it, VMs can't start. The script checks it's still there at the end.

## Ready for profiles

Each Colima profile is a folder under `~/.colima-desktop/colima/<profile>` with its own VM
and socket, and Docker contexts are named per profile (`colima-desktop`,
`colima-desktop-<profile>`). The profiles feature (CPU/RAM/disk presets) can build on this
without changing the layout.

## Where the code is

- `src-tauri/src/runtime.rs`: which `colima` to run and with which environment, and the
  plugin folder for the app's own docker.
- `src-tauri/src/setup.rs`: detection, setup, the Docker context and `docker_scope`, the
  `~/.zprofile` block (PATH line and zsh hook), the Terminal `docker` script, stop on quit,
  Remove everything.
- `src-tauri/src/settings.rs`: `settings.json`.
- `src/components/SetupWizard.tsx` and `src/views/SettingsView.tsx`: the screens.
- `src/components/DockerScopePicker.tsx`: "When should docker use Colima Desktop?", used by both.
- `scripts/fetch-runtime.sh` and `scripts/runtime-versions.env`: the bundled programs.
