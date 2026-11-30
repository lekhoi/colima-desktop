#!/usr/bin/env bash
# Download the Colima runtime that ships inside Colima Desktop:
#   colima, limactl (+ Lima's `lima` wrapper, Linux guest agent and templates)
#   and the docker CLI.
#
# Versions and SHA-256 hashes are pinned in scripts/runtime-versions.env.
# Files land in src-tauri/runtime/ (not committed), which Tauri copies to
#   Colima Desktop.app/Contents/Resources/runtime/
# keeping Lima's expected layout: bin/limactl next to share/lima/.
#
# Runs automatically before `tauri dev` / `tauri build`, and does nothing if
# the right versions are already there.
#
#   scripts/fetch-runtime.sh                 # fetch if needed
#   scripts/fetch-runtime.sh --force         # fetch again
#   scripts/fetch-runtime.sh --print-hashes  # show hashes of the pinned versions (for updating)
set -euo pipefail

cd "$(dirname "$0")/.."
VERSIONS_FILE=scripts/runtime-versions.env
OUT=src-tauri/runtime
# shellcheck source=runtime-versions.env
source "$VERSIONS_FILE"

COLIMA_URL="https://github.com/abiosoft/colima/releases/download/v${COLIMA_VERSION}/colima-Darwin-arm64"
LIMA_URL="https://github.com/lima-vm/lima/releases/download/v${LIMA_VERSION}/lima-${LIMA_VERSION}-Darwin-arm64.tar.gz"
DOCKER_URL="https://download.docker.com/mac/static/stable/aarch64/docker-${DOCKER_VERSION}.tgz"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

download() { # url dest
  curl -fsSL --retry 3 -o "$2" "$1"
}

sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

if [[ "${1:-}" == "--print-hashes" ]]; then
  download "$COLIMA_URL" "$TMP/colima" && echo "COLIMA_SHA256=$(sha "$TMP/colima")"
  download "$LIMA_URL" "$TMP/lima.tgz" && echo "LIMA_SHA256=$(sha "$TMP/lima.tgz")"
  download "$DOCKER_URL" "$TMP/docker.tgz" && echo "DOCKER_SHA256=$(sha "$TMP/docker.tgz")"
  exit 0
fi

# The stamp covers this script too, so changing what we bundle refetches.
STAMP="$(cat "$VERSIONS_FILE"; echo "FETCH_SCRIPT_SHA256=$(sha "$0")")"
if [[ "${1:-}" != "--force" && -f "$OUT/VERSIONS" && "$(cat "$OUT/VERSIONS")" == "$STAMP" ]]; then
  echo "Bundled runtime is up to date (colima $COLIMA_VERSION, lima $LIMA_VERSION, docker $DOCKER_VERSION)."
  exit 0
fi

check() { # file expected-hash name
  local got
  got="$(sha "$1")"
  if [[ "$got" != "$2" ]]; then
    echo "SHA-256 mismatch for $3: expected $2, got $got" >&2
    exit 1
  fi
}

echo "Fetching colima $COLIMA_VERSION, lima $LIMA_VERSION, docker CLI $DOCKER_VERSION..."
download "$COLIMA_URL" "$TMP/colima";    check "$TMP/colima" "$COLIMA_SHA256" colima
download "$LIMA_URL" "$TMP/lima.tgz";    check "$TMP/lima.tgz" "$LIMA_SHA256" lima
download "$DOCKER_URL" "$TMP/docker.tgz"; check "$TMP/docker.tgz" "$DOCKER_SHA256" docker

mkdir -p "$TMP/lima" "$TMP/docker"
tar -xzf "$TMP/lima.tgz" -C "$TMP/lima"
tar -xzf "$TMP/docker.tgz" -C "$TMP/docker"

# Assemble in a staging folder, then swap it in, so a failed run never
# leaves a half-built runtime behind.
STAGE="$TMP/runtime"
mkdir -p "$STAGE/bin" "$STAGE/share/lima" "$STAGE/licenses"
install -m 0755 "$TMP/colima" "$STAGE/bin/colima"
install -m 0755 "$TMP/lima/bin/limactl" "$STAGE/bin/limactl"
# colima refuses to start unless Lima's `lima` wrapper script is on PATH
# ("dependency check failed for VM: lima not found").
install -m 0755 "$TMP/lima/bin/lima" "$STAGE/bin/lima"
install -m 0755 "$TMP/docker/docker/docker" "$STAGE/bin/docker"
# Only the Linux guest agent for Apple Silicon VMs, plus Lima's templates:
# `limactl info` (which colima runs on every start to check Lima's version)
# fails with "template `default.yaml` not found" without them. We leave out
# Lima's other extras (krunkit driver, menu bar, MCP server, ...).
install -m 0644 "$TMP/lima/share/lima/lima-guestagent.Linux-aarch64.gz" "$STAGE/share/lima/"
cp -R "$TMP/lima/share/lima/templates" "$STAGE/share/lima/templates"

# Licence texts travel with the binaries (Apache-2.0 asks for LICENSE + NOTICE).
raw() { curl -fsSL --retry 3 "$1"; }
raw "https://raw.githubusercontent.com/abiosoft/colima/v${COLIMA_VERSION}/LICENSE" > "$STAGE/licenses/colima-LICENSE"
cp "$TMP/lima/share/doc/lima/LICENSE" "$STAGE/licenses/lima-LICENSE"
raw "https://raw.githubusercontent.com/lima-vm/lima/v${LIMA_VERSION}/NOTICE" > "$STAGE/licenses/lima-NOTICE"
raw "https://raw.githubusercontent.com/docker/cli/v${DOCKER_VERSION}/LICENSE" > "$STAGE/licenses/docker-cli-LICENSE"
raw "https://raw.githubusercontent.com/docker/cli/v${DOCKER_VERSION}/NOTICE" > "$STAGE/licenses/docker-cli-NOTICE"

echo "$STAMP" > "$STAGE/VERSIONS"
rm -rf "$OUT"
mv "$STAGE" "$OUT"
echo "Bundled runtime ready in $OUT ($(du -sh "$OUT" | cut -f1))."
