#!/bin/bash
# Builds the image for this machine and saves it to output/ (docker load -i ...)
set -euo pipefail

# Load utility
source ./scripts/util.sh

version=$(node -p "require('./package.json').version")

log "info" "Export" "Exporting image v$version"

./scripts/build.sh

mkdir -p output
docker save "prabhjeetme/openjanus:$version-alpine" -o "output/prabhjeetme_openjanus-$version-alpine.tar"

log "success" "Export" "✅ Image v$version exported successfully!"
