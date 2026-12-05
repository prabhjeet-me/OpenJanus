#!/bin/bash
# Checks the versions in dependencies.json (what the image is built with)
# against the newest available, before building a new image.
#   ./scripts/deps.sh           show current and latest versions
#   ./scripts/deps.sh --write   update dependencies.json to the latest
#
# OpenResty: newest x.y.z.w-alpine tag on Docker Hub. Certbot and WireGuard
# tools: the Alpine packages inside that OpenResty image (the Dockerfile pins
# exactly these, so they must exist there). Node: the newest LTS major (the
# builder stage only; the runtime uses Alpine's nodejs package).
set -euo pipefail
cd "$(dirname "$0")/.."
source ./scripts/util.sh

dep() { node -p "require('./dependencies.json').$1"; }

# Newest OpenResty Alpine tag (x.y.z.w-alpine), by version number
latest_openresty() {
  curl -fsS 'https://hub.docker.com/v2/repositories/openresty/openresty/tags?page_size=100&name=-alpine' |
    node -e '
      let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
        const tags = JSON.parse(s).results.map((t) => t.name).filter((n) => /^\d+(\.\d+){3}-alpine$/.test(n));
        const num = (t) => t.replace("-alpine", "").split(".").map(Number);
        tags.sort((a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; });
        console.log(tags[0] ?? "");
      });'
}

# Newest Node.js LTS major, as <major>-slim
latest_node() {
  curl -fsS https://nodejs.org/dist/index.json |
    node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const lts = JSON.parse(s).find((r) => r.lts); console.log(lts ? `${lts.version.slice(1).split(".")[0]}-slim` : ""); });'
}

# "<certbot version> <wireguard-tools version>" available in an OpenResty image.
# stdin stays open (-i, sleep): the dev container's Docker socket proxy (socat)
# drops output that arrives after stdin closes.
alpine_packages() {
  docker run --rm -i --entrypoint sh "openresty/openresty:$1" -c \
    'apk update -q >/dev/null 2>&1; apk list certbot wireguard-tools' < <(sleep 300 2>/dev/null) |
    grep -oE '(certbot|wireguard-tools)-[0-9][^ ]*' | sort -u |
    sed -E 's/^(certbot|wireguard-tools)-//' | paste -sd' ' -
}

log info Deps "Checking the latest versions (Docker Hub, nodejs.org, Alpine packages)"
openresty=$(latest_openresty)
[[ -n "$openresty" ]] || { log error Deps "No OpenResty Alpine tag found on Docker Hub"; exit 1; }
node_version=$(latest_node)
read -r certbot wireguard <<<"$(alpine_packages "$openresty")"
[[ -n "${certbot:-}" && -n "${wireguard:-}" ]] || { log error Deps "certbot / wireguard-tools not found in openresty:$openresty"; exit 1; }

printf '\n%-20s %-22s %s\n' "Dependency" "dependencies.json" "Latest"
changed=0
for row in "NODE_VERSION $node_version" "OPENRESTY_VERSION $openresty" "CERTBOT_VERSION $certbot" "WIREGUARD_VERSION $wireguard"; do
  read -r name latest <<<"$row"
  current=$(dep "$name")
  mark=""
  if [[ "$current" != "$latest" ]]; then mark=" ← update" && changed=$((changed + 1)); fi
  printf '%-20s %-22s %s%s\n' "$name" "$current" "$latest" "$mark"
done
echo

if [[ "${1:-}" == "--write" ]]; then
  NODE_VERSION="$node_version" OPENRESTY_VERSION="$openresty" CERTBOT_VERSION="$certbot" WIREGUARD_VERSION="$wireguard" node -e '
    const fs = require("fs");
    const deps = JSON.parse(fs.readFileSync("dependencies.json", "utf8"));
    for (const k of Object.keys(deps)) if (process.env[k]) deps[k] = process.env[k];
    fs.writeFileSync("dependencies.json", JSON.stringify(deps, null, 2) + "\n");'
  log success Deps "dependencies.json updated ($changed change(s)). Build and test: pnpm build && pnpm lab:up && pnpm lab:test"
elif ((changed)); then
  log notice Deps "$changed update(s) available. Apply them: ./scripts/deps.sh --write"
else
  log success Deps "Everything is up to date"
fi
