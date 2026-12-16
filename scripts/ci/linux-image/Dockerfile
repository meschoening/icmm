# The build environments of CI's two Linux legs, which run as `container:` jobs on a Silkpool
# node (.github/workflows/ci.yml; docs/agents/ci.md):
#   ubuntu-22.04    desktop builds: Rust, Node, Tauri on WebKitGTK 4.1; xvfb gives the app's
#                   launch smoke a display
#   manylinux_2_28  engine builds: libicmm, the icmm wheel, the cluster bundle (glibc 2.28, the
#                   oldest any cluster may have); scripts/cluster_engine.sh builds in it too
# System packages only. The pinned toolchain (CMake, Ninja, uv and its Python, Node, Rust) comes
# from scripts/ci/toolchain.sh at the start of each job, into the node's cache. Jobs run as the
# image's root, which rootless Podman maps to Silkpool's service account, so the workspace and
# the cache it mounts are writable. Silkpool's Podman has only the classic builder, so nothing
# here may need BuildKit. The label links the image to the repository on GHCR, so the jobs'
# GITHUB_TOKEN can pull it.

FROM ubuntu:22.04@sha256:b8b6ee6aa931ecd9d0d952abc34dc0e5f7c6a30c6bb71b079fe399fde0329c02 AS ubuntu-22.04
LABEL org.opencontainers.image.source=https://github.com/meschoening/icmm-dev
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl file git jq pkg-config unzip xz-utils zstd \
      libayatana-appindicator3-dev libgtk-3-dev librsvg2-dev libssl-dev libwebkit2gtk-4.1-dev libxdo-dev \
      xauth xvfb \
    && rm -rf /var/lib/apt/lists/*

FROM quay.io/pypa/manylinux_2_28_x86_64:2026.09.23-1@sha256:ae21cd1c8220f773f9b5934f3b845d677494d4cd4b8981c1e416f654e8afa74e AS manylinux_2_28
LABEL org.opencontainers.image.source=https://github.com/meschoening/icmm-dev
# AlmaLinux's mirrors can lag its repo metadata long enough to fail a build
# (404s on repodata for over an hour, 2026-09-25); the primary repo doesn't.
RUN sed -i -e 's|^mirrorlist=|#mirrorlist=|' -e 's|^# *baseurl=https://repo.almalinux.org|baseurl=https://repo.almalinux.org|' \
      /etc/yum.repos.d/almalinux*.repo \
    && dnf install -y git jq unzip xz && dnf clean all
