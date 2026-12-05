#!/bin/bash
# pnpm lab:up | lab:down | lab:reset  (see lab/docker-compose.yml)
set -euo pipefail
cd "$(dirname "$0")"

# The image is built with the release versions (dependencies.json)
for name in NODE_VERSION OPENRESTY_VERSION CERTBOT_VERSION WIREGUARD_VERSION; do
  export "$name=$(node -p "require('../dependencies.json').$name")"
done

case "${1:-up}" in
  up)
    mkdir -p volumes/letsencrypt volumes/ssl volumes/var volumes/wireguard/peers
    docker compose up -d --build
    echo "Lab starting. Follow it: docker logs -f openjanus-lab   Check it: pnpm lab:test"
    ;;
  down) docker compose down ;;
  reset)
    docker compose down -v
    # Root-owned files from the container: delete them from inside a container
    docker run --rm -v "$PWD/volumes:/v" alpine:3.22 sh -c 'rm -rf /v/letsencrypt /v/ssl /v/var /v/wireguard'
    echo "Lab data deleted"
    ;;
  *) echo "Usage: lab.sh up|down|reset" >&2 && exit 2 ;;
esac
