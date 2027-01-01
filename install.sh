#!/usr/bin/env bash
# CondenseKit one-command installer for Ubuntu/Debian (Linux x86_64).
#
# Usage:
#   curl -fsSL https://github.com/playa77/condensekit/releases/download/v1.0.0-rc.10/install.sh -o condensekit-install.sh
#   bash condensekit-install.sh
#
# Environment overrides:
#   HERMES_HOME=~/.hermes              Hermes home to install into
#   CONDENSEKIT_VERSION=v1.0.0-rc.10    release tag to download
#   CONDENSEKIT_BASE_URL=https://...   release download base URL (mirrors/tests)
#   CONDENSEKIT_FORCE=1                replace an existing CondenseKit install
#   CONDENSEKIT_NO_ENABLE=1            install files but skip `hermes plugins enable`
#   CONDENSEKIT_YES=1                  pass --no-allow-tool-override to enable (no prompt)

set -Eeuo pipefail

REPO="playa77/condensekit"
VERSION="${CONDENSEKIT_VERSION:-v1.0.0-rc.10}"
HERMES_HOME="${HERMES_HOME:-$HOME/.hermes}"
FORCE="${CONDENSEKIT_FORCE:-0}"
NO_ENABLE="${CONDENSEKIT_NO_ENABLE:-0}"

log() { printf '[condensekit] %s\n' "$*"; }
warn() { printf '[condensekit] warning: %s\n' "$*" >&2; }
fail() { printf '[condensekit] error: %s\n' "$*" >&2; exit 1; }

cleanup() {
  if [ -n "${TMPDIR_WORK:-}" ] && [ -d "$TMPDIR_WORK" ]; then
    rm -rf -- "$TMPDIR_WORK"
  fi
}
trap cleanup EXIT

# --- Platform and prerequisite checks ---------------------------------------
[ "$(uname -s)" = "Linux" ] || fail "this installer supports Linux only (target: Ubuntu/Debian x86_64)."
[ "$(uname -m)" = "x86_64" ] || fail "no release executable for $(uname -m); this release supports Linux x86_64."

OS_ID=""; OS_LIKE=""
if [ -r /etc/os-release ]; then
  # Read only the fields needed in subshells. Sourcing os-release in this shell
  # would overwrite VERSION (Ubuntu sets it to the distro release name).
  OS_ID="$(unset ID ID_LIKE; . /etc/os-release 2>/dev/null; printf '%s' "${ID:-}")"
  OS_LIKE="$(unset ID ID_LIKE; . /etc/os-release 2>/dev/null; printf '%s' "${ID_LIKE:-}")"
fi
case " ${OS_ID} ${OS_LIKE} " in
  *" ubuntu "*|*" debian "*) ;;
  *) fail "unsupported distribution (${OS_ID:-unknown}). This release supports Ubuntu and Debian and compatible derivatives." ;;
esac

if command -v curl >/dev/null 2>&1; then
  DOWNLOADER="curl"
elif command -v wget >/dev/null 2>&1; then
  DOWNLOADER="wget"
else
  fail "curl or wget is required. Install one and run this script again."
fi
command -v sha256sum >/dev/null 2>&1 || fail "sha256sum is required (package coreutils)."
command -v mktemp >/dev/null 2>&1 || fail "mktemp is required (package coreutils)."

# --- Release asset names and download --------------------------------------
TAG_VERSION="${VERSION#v}"
if [[ "$TAG_VERSION" =~ ^([0-9]+\.[0-9]+\.[0-9]+)-rc\.([0-9]+)$ ]]; then
  PACKAGE_VERSION="${BASH_REMATCH[1]}rc${BASH_REMATCH[2]}"
elif [[ "$TAG_VERSION" =~ ^([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  PACKAGE_VERSION="${BASH_REMATCH[1]}"
else
  fail "cannot derive artifact names from version '$VERSION' (expected vX.Y.Z or vX.Y.Z-rc.N)."
fi

BASE_URL="${CONDENSEKIT_BASE_URL:-https://github.com/${REPO}/releases/download/${VERSION}}"
BASE_URL="${BASE_URL%/}"
EXE_NAME="condensekit-hermes-${PACKAGE_VERSION}-linux-x86_64"
SUMS_NAME="SHA256SUMS"
TMPDIR_WORK="$(mktemp -d)"

download() {
  local url="$1" target="$2"
  if [ "$DOWNLOADER" = "curl" ]; then
    curl --fail --silent --show-error --location \
      --connect-timeout 15 --max-time 300 --retry 2 --retry-delay 2 \
      --output "$target" "$url"
  else
    wget --quiet --timeout=30 --tries=3 --output-document="$target" "$url"
  fi
}

log "Downloading CondenseKit ${TAG_VERSION} installer assets..."
download "${BASE_URL}/${SUMS_NAME}" "${TMPDIR_WORK}/${SUMS_NAME}" \
  || fail "could not download ${BASE_URL}/${SUMS_NAME}"
download "${BASE_URL}/${EXE_NAME}" "${TMPDIR_WORK}/${EXE_NAME}" \
  || fail "could not download ${BASE_URL}/${EXE_NAME}"

# --- Checksum verification --------------------------------------------------
EXPECTED="$(awk -v name="$EXE_NAME" '$2 == name { print $1; exit }' "${TMPDIR_WORK}/${SUMS_NAME}")"
[ -n "$EXPECTED" ] || fail "SHA256SUMS does not contain an entry for ${EXE_NAME}."
ACTUAL="$(sha256sum "${TMPDIR_WORK}/${EXE_NAME}" | awk '{ print $1 }')"
[ "$ACTUAL" = "$EXPECTED" ] || fail "SHA-256 verification failed for ${EXE_NAME}; refusing to execute it."
log "Verified SHA-256: ${ACTUAL}"

chmod 700 "${TMPDIR_WORK}/${EXE_NAME}"

# --- Install plugin files ---------------------------------------------------
INSTALL_ARGS=(install --hermes-home "$HERMES_HOME")
if [ "$FORCE" = "1" ]; then
  INSTALL_ARGS+=(--force)
fi
"${TMPDIR_WORK}/${EXE_NAME}" "${INSTALL_ARGS[@]}"

# --- Enable the agent-side plugin through Hermes ----------------------------
if [ "$NO_ENABLE" = "1" ]; then
  log "Skipped automatic enable because CONDENSEKIT_NO_ENABLE=1."
  log "Next: run 'hermes plugins enable condensekit', then enable Condense under Capabilities → Plugins."
  exit 0
fi

HERMES_BIN="$(command -v hermes 2>/dev/null || true)"
if [ -z "$HERMES_BIN" ] && [ -x "$HOME/.local/bin/hermes" ]; then
  HERMES_BIN="$HOME/.local/bin/hermes"
fi
if [ -z "$HERMES_BIN" ]; then
  warn "the 'hermes' command was not found. Plugin files are installed, but the agent half was not enabled automatically."
  warn "Open Hermes, let it install plugin dependencies, and enable CondenseKit. Desktop half: enable Condense under Capabilities → Plugins."
  exit 0
fi

ENABLE_ARGS=(plugins enable condensekit)
if [ "${CONDENSEKIT_YES:-0}" = "1" ]; then
  ENABLE_ARGS+=(--no-allow-tool-override)
fi

log "Enabling CondenseKit through Hermes (dependency consent may prompt)..."
ENABLE_RC=0
if (exec </dev/tty >/dev/tty) 2>/dev/null; then
  # Use the terminal for Hermes's dependency/enable prompts when the script is
  # launched from a non-interactive shell.
  HERMES_HOME="$HERMES_HOME" "$HERMES_BIN" "${ENABLE_ARGS[@]}" </dev/tty || ENABLE_RC=$?
else
  HERMES_HOME="$HERMES_HOME" "$HERMES_BIN" "${ENABLE_ARGS[@]}" || ENABLE_RC=$?
fi

if [ "$ENABLE_RC" -ne 0 ]; then
  warn "plugin files were installed, but 'hermes plugins enable condensekit' did not complete (exit ${ENABLE_RC})."
  warn "Run that command yourself, approve dependency installation, then restart/reload Hermes."
  exit "$ENABLE_RC"
fi

log "Agent-side plugin enabled."
log "Final step: restart/reload Hermes, open Capabilities → Plugins, rescan if needed, and enable the Condense desktop half."
log "Then run ⌘K → 'Condense: open workbench'."
