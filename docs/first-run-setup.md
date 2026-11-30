# First-run setup: how Colima Desktop installs Colima

Colima Desktop can set up Colima by itself, so a new user only installs the app.
This page explains how, and why it's built this way.

## What the user sees

On first launch, a short setup appears:

1. **Choose.** If Colima is already installed (for example with Homebrew), the app offers
   to keep using it. Otherwise (or if the user prefers) it offers **Set up Colima for me**,
   which uses the copy of Colima built into the app. Other Docker apps it finds
   (Docker Desktop, Rancher Desktop, OrbStack, Podman Desktop) are mentioned. They can stay
   installed, because each one uses its own Docker socket.
2. **Configure** (built-in Colima only): CPUs, memory and disk, plus two opt-ins (below).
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

### The two opt-ins

Both are recorded in `settings.json`, can be switched off in Settings, and are undone by
"Remove everything".

- **A `colima-desktop` Docker context** (on by default). It's added to `~/.docker` so the
  docker CLI, VS Code and other tools can reach this engine with
  `docker --context colima-desktop …`. It is *not* switched on, so an existing setup
  keeps working.
- **The `docker` command in Terminal** (off by default). It adds a marked three-line block to
  `~/.zprofile` that puts `~/.colima-desktop/bin` at the *end* of PATH, so an existing
  docker keeps priority. That folder holds a tiny script which runs the docker inside the
  app and, if nothing else picks an engine, uses ours. The script is rewritten at every
  launch, so it keeps working if the app is moved.

### Remove everything

Settings → Remove everything:

1. deletes the built-in Colima VMs (with all containers, images and volumes in them),
2. removes the Docker contexts and the `~/.zprofile` block the app added,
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

Apple Silicon only, like the app itself (it is built for `aarch64-apple-darwin` only, so
Intel Macs can't open it).
It adds about 90 MB to the app. Licence texts are in `Contents/Resources/runtime/licenses`.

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
the app itself, so `scripts/release.sh` signs `colima`, `limactl` and `docker` first with
the same Developer ID and the hardened runtime. `limactl` keeps its
`com.apple.security.virtualization` entitlement (`src-tauri/entitlements/limactl.plist`).
Without it, VMs can't start. The script checks it's still there at the end.

## Ready for profiles

Each Colima profile is a folder under `~/.colima-desktop/colima/<profile>` with its own VM
and socket, and Docker contexts are named per profile (`colima-desktop`,
`colima-desktop-<profile>`). The profiles feature (CPU/RAM/disk presets) can build on this
without changing the layout.

## Where the code is

- `src-tauri/src/runtime.rs`: which `colima` to run and with which environment.
- `src-tauri/src/setup.rs`: detection, setup, opt-ins, stop on quit, Remove everything.
- `src-tauri/src/settings.rs`: `settings.json`.
- `src/components/SetupWizard.tsx` and `src/views/SettingsView.tsx`: the screens.
