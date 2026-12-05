#!/bin/bash
# Builds the OpenJanus image.
#   ./scripts/build.sh        this machine's platform, loaded into Docker (openjanus:dev and :<version>-alpine)
#   ./scripts/build.sh push   linux/amd64 + linux/arm64, pushed to Docker Hub
set -euo pipefail

# Load utility
source ./scripts/util.sh

# Version from the tag in CI, else package.json
if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ -n "${TAG_VERSION:-}" ]; then
  version="$TAG_VERSION"
else
  version=$(node -p "require('./package.json').version")
fi

dep() { node -p "require('./dependencies.json').$1"; }
node_version=$(dep NODE_VERSION)
openresty_version=$(dep OPENRESTY_VERSION)
certbot_version=$(dep CERTBOT_VERSION)
wireguard_version=$(dep WIREGUARD_VERSION)

log "info" "Build" "Building image v$version"
log "info" "Build" "Using Node: $node_version, OpenResty: $openresty_version, Certbot: $certbot_version, WireGuard: $wireguard_version"

args=(
  --build-arg "OPENJANUS_VERSION=$version"
  --build-arg "NODE_VERSION=$node_version"
  --build-arg "OPENRESTY_VERSION=$openresty_version"
  --build-arg "CERTBOT_VERSION=$certbot_version"
  --build-arg "WIREGUARD_VERSION=$wireguard_version"
  -t "prabhjeetme/openjanus:$version-alpine"
)

if [ "${1:-}" = "push" ]; then
  # Pre-releases (1.2.0-rc.1) never move `latest`
  [[ "$version" == *-* ]] || args+=(-t prabhjeetme/openjanus:latest)
  docker buildx build "${args[@]}" --platform linux/amd64,linux/arm64 --push .
else
  docker buildx build "${args[@]}" -t openjanus:dev --load .
fi

log "success" "Build" "✅ Image v$version built successfully!"
