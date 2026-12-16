#!/usr/bin/env bash
# Installs the pinned toolchain (scripts/ci/pins.env) into a folder that outlives jobs, each
# download checked by its sha256, and points the job at it. CI's Linux and macOS legs run it
# first, in the Silkpool node's cache; scripts/cluster_engine.sh runs it in the manylinux image.
# Windows has toolchain.ps1.
#   scripts/ci/toolchain.sh <cache root> [node] [rust]
# Always CMake, Ninja, uv and uv's Python; `node` and `rust` add those. Under <cache root> it
# keeps icmm-tools (the tools, one folder per version), icmm-uv (uv's cache), icmm-npm and
# icmm-cargo (npm's cache and Cargo's registry). Several jobs may run it at once: each unpacks
# into a stage of its own and the first to rename it into place wins, and uv, npm and Cargo
# lock what they share.
# It prints the job's environment as `export` lines; in a GitHub job it also appends it to
# $GITHUB_ENV and the tools' folders to $GITHUB_PATH.
set -euo pipefail
root="$1"
shift
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=pins.env
. "$here/pins.env"
want_node=false want_rust=false
for extra in "$@"; do
  case $extra in
    node) want_node=true ;;
    rust) want_rust=true ;;
    *) echo "toolchain.sh: unknown tool '$extra' (node or rust)" >&2; exit 2 ;;
  esac
done
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64) os=linux ;;
  Darwin-arm64) os=macos ;;
  *) echo "toolchain.sh: no pins for $(uname -s) $(uname -m)" >&2; exit 2 ;;
esac
mkdir -p "$root/icmm-tools"
# Without symbolic links: macOS's /var and /tmp are links, and a Tauri app whose path has one finds
# no resources (tauri-utils refuses such a current_exe), so the launch smoke would find no engine.
root="$(cd "$root" && pwd -P)"
tools="$root/icmm-tools"

sha256() {
  if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# A stage a killed job left behind is removed once it's a day old.
find "$tools" -maxdepth 1 -name '.stage.*' -mmin +1440 -exec rm -rf {} + 2>/dev/null || true

# install <folder> <url> <sha256> <unpack>: downloads url, checks it, and has <unpack> <archive>
# <dir> fill a stage that's then renamed to icmm-tools/<folder>. When another job renamed its own
# first, mv puts this one inside theirs, from where it's removed.
install() {
  local dest="$tools/$1" url=$2 want=$3 unpack=$4 stage unique file got
  if [[ -d $dest ]]; then return 0; fi
  echo "toolchain: installing $1" >&2
  stage="$(mktemp -d "$tools/.stage.XXXXXX")"
  unique="$stage/${stage##*/}"
  # Its own name: rustup-init acts on the name it's run as.
  file="$stage/${url##*/}"
  curl -fsSL --retry 3 -o "$file" "$url"
  got="$(sha256 "$file")"
  if [[ $got != "$want" ]]; then
    rm -rf "$stage"
    printf 'toolchain: sha256 mismatch for %s\n  want %s\n  got  %s\n' "$url" "$want" "$got" >&2
    exit 1
  fi
  mkdir "$unique"
  "$unpack" "$file" "$unique"
  mv "$unique" "$dest"
  rm -rf "${stage:?}" "${dest:?}/${stage##*/}"
}
untar() { tar -xf "$1" -C "$2" --strip-components=1; }
unzip_() { unzip -q "$1" -d "$2"; }
rustup_() {
  chmod +x "$1"
  RUSTUP_HOME="$2/rustup" CARGO_HOME="$2/cargo" "$1" -y --no-modify-path --profile minimal \
    --default-toolchain "$RUST_VERSION" -c clippy -c rustfmt >&2
  # Stay on the pinned rustup.
  RUSTUP_HOME="$2/rustup" "$2/cargo/bin/rustup" set auto-self-update disable >&2
}

paths=()
envs=()
if [[ $os == linux ]]; then
  install "cmake-$CMAKE_VERSION" \
    "https://github.com/Kitware/CMake/releases/download/v$CMAKE_VERSION/cmake-$CMAKE_VERSION-linux-x86_64.tar.gz" \
    "$CMAKE_SHA256_LINUX" untar
  paths+=("$tools/cmake-$CMAKE_VERSION/bin")
  install "ninja-$NINJA_VERSION" \
    "https://github.com/ninja-build/ninja/releases/download/v$NINJA_VERSION/ninja-linux.zip" \
    "$NINJA_SHA256_LINUX" unzip_
  install "uv-$UV_VERSION" \
    "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-x86_64-unknown-linux-gnu.tar.gz" \
    "$UV_SHA256_LINUX" untar
else
  install "cmake-$CMAKE_VERSION" \
    "https://github.com/Kitware/CMake/releases/download/v$CMAKE_VERSION/cmake-$CMAKE_VERSION-macos-universal.tar.gz" \
    "$CMAKE_SHA256_MACOS" untar
  paths+=("$tools/cmake-$CMAKE_VERSION/CMake.app/Contents/bin")
  install "ninja-$NINJA_VERSION" \
    "https://github.com/ninja-build/ninja/releases/download/v$NINJA_VERSION/ninja-mac.zip" \
    "$NINJA_SHA256_MACOS" unzip_
  install "uv-$UV_VERSION" \
    "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-aarch64-apple-darwin.tar.gz" \
    "$UV_SHA256_MACOS" untar
fi
paths+=("$tools/ninja-$NINJA_VERSION" "$tools/uv-$UV_VERSION")

# uv locks its Python folder and its cache itself.
envs+=(
  "UV_PYTHON_INSTALL_DIR=$tools/python"
  "UV_PYTHON_PREFERENCE=only-managed"
  "UV_CACHE_DIR=$root/icmm-uv"
)
(
  export UV_PYTHON_INSTALL_DIR="$tools/python" UV_PYTHON_PREFERENCE=only-managed UV_CACHE_DIR="$root/icmm-uv"
  "$tools/uv-$UV_VERSION/uv" python install --no-bin "$PYTHON_VERSION" >&2
)
python="$(UV_PYTHON_INSTALL_DIR="$tools/python" UV_PYTHON_PREFERENCE=only-managed \
  "$tools/uv-$UV_VERSION/uv" python find "$PYTHON_VERSION")"
envs+=("ICMM_CI_PYTHON=$python" "ICMM_CI_CACHE_ROOT=$root")

if $want_node; then
  if [[ $os == linux ]]; then
    install "node-$NODE_VERSION" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" \
      "$NODE_SHA256_LINUX" untar
  else
    install "node-$NODE_VERSION" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-arm64.tar.xz" \
      "$NODE_SHA256_MACOS" untar
  fi
  paths+=("$tools/node-$NODE_VERSION/bin")
  envs+=("npm_config_cache=$root/icmm-npm")
fi

if $want_rust; then
  triple=x86_64-unknown-linux-gnu sum=$RUSTUP_SHA256_LINUX
  if [[ $os == macos ]]; then triple=aarch64-apple-darwin sum=$RUSTUP_SHA256_MACOS; fi
  rust="rust-$RUST_VERSION-rustup-$RUSTUP_VERSION"
  install "$rust" "https://static.rust-lang.org/rustup/archive/$RUSTUP_VERSION/$triple/rustup-init" "$sum" rustup_
  # rustup's proxies stay with the toolchain; Cargo's registry, git checkouts and locks go in a
  # folder of their own.
  paths+=("$tools/$rust/cargo/bin")
  envs+=("RUSTUP_HOME=$tools/$rust/rustup" "CARGO_HOME=$root/icmm-cargo")
  # The desktop's SSH install tests unpack the engine with zstd, which the Linux image has. macOS
  # has none of its own: the Mac's Homebrew one is linked in alone, without the rest of Homebrew.
  if ! command -v zstd >/dev/null; then
    for zstd in /opt/homebrew/bin/zstd /usr/local/bin/zstd; do
      if [[ -x $zstd ]]; then
        mkdir -p "$tools/system-bin"
        ln -sf "$zstd" "$tools/system-bin/zstd"
        paths+=("$tools/system-bin")
        break
      fi
    done
    if [[ ! -e $tools/system-bin/zstd ]]; then
      echo "toolchain: no zstd, which the desktop's tests need: install it (brew install zstd)" >&2
      exit 1
    fi
  fi
fi

for kv in "${envs[@]}"; do
  printf 'export %s=%q\n' "${kv%%=*}" "${kv#*=}"
  if [[ -n ${GITHUB_ENV:-} ]]; then printf '%s\n' "$kv" >>"$GITHUB_ENV"; fi
done
joined="$(IFS=:; echo "${paths[*]}")"
# shellcheck disable=SC2016 # $PATH is for the eval
printf 'export PATH=%q:"$PATH"\n' "$joined"
if [[ -n ${GITHUB_PATH:-} ]]; then
  # GITHUB_PATH prepends each line, so the last one written comes first.
  for ((i = ${#paths[@]} - 1; i >= 0; i--)); do printf '%s\n' "${paths[i]}" >>"$GITHUB_PATH"; done
fi
