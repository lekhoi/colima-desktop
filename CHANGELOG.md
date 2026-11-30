# Changelog

All notable changes to Colima Desktop are listed here, newest first.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions
follow [Semantic Versioning](https://semver.org/).

## [0.2.0-rc.1] - 2026-12-01

The first release candidate of 0.2.0. The app inside shows version 0.2.0, because macOS
app versions are numbers only.

### Added

- **First-run setup.** On first launch, choose your existing Colima (for example from
  Homebrew), or let the app set up its own. The built-in Colima needs no Homebrew, no
  terminal steps and no admin password.
- **Colima built in:** Colima, Lima, the docker CLI, Docker Compose and Docker Buildx ship
  inside the app, at pinned versions checked against their SHA-256 checksums. The app's
  own files live in `~/.colima-desktop`.
- **Shared folders.** Choose which folders containers can use for bind mounts. Your usual
  project folders are suggested, and the whole home folder is no longer shared by default,
  so macOS doesn't ask about Desktop, Documents or Downloads. If you have no project
  folder, the app offers to create `~/Projects`.
- **"When should docker use Colima Desktop?"** In your project folders (the default),
  everywhere, or only when you ask with `docker --context colima-desktop`. A
  `colima-desktop` Docker context is added so VS Code and other tools can reach it.
- **Optional `docker` command in Terminal** for Macs that don't have one, with
  `docker compose` and `docker build` working out of the box.
- **The VM stops when you quit the app**, unless you choose "Keep Docker running after I
  quit" in Settings.
- **Settings page:** which Colima the app uses, the shared folders, the options above,
  and **Remove everything**, which undoes everything the app did on your Mac.
- **Every setup step has a way out:** Quit, Back, and Cancel while Colima is starting.

### Changed

- **Apple Silicon only.** The app is now built for Apple Silicon Macs only. On an Intel
  Mac, macOS shows that the app isn't supported.
- The release script also signs the bundled tools, so the app passes Apple's notarisation.
- README: mission and principles. New guide: [docs/first-run-setup.md](docs/first-run-setup.md).

### Fixed

- The built-in Colima no longer adds a line to `~/.ssh/config`.
- A setup that was cancelled or failed no longer counts as done, so the setup shows again.

## [0.1.0] - 2026-11-29

The first release.

### Added

- Dashboard with Colima status and live CPU and memory for each running container.
- Containers: start, stop, restart, pause and remove, details, and live logs with search.
- Images and volumes: remove, and prune unused ones. Networks: list.
- Colima: each profile's resources, and start, stop and restart with live output.
- Signed with a Developer ID and notarised by Apple.

[0.2.0-rc.1]: https://github.com/lekhoi/colima-desktop/compare/v0.1.0...v0.2.0-rc.1
[0.1.0]: https://github.com/lekhoi/colima-desktop/releases/tag/v0.1.0
