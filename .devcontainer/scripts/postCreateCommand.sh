#!/bin/bash
# Runs once when the container is created

# Install global packages
npm i -g @nestjs/cli@12 @angular/cli@22

# pnpm only hard-links from its store into node_modules within one mount. Both
# node_modules and the store therefore sit in the same Docker volume (see
# devcontainer.json). Set per machine (pnpm's global config), not in
# pnpm-workspace.yaml, so the Mac keeps its shared global store.
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
pnpm config set --global store-dir "$ROOT/node_modules/.pnpm-store"

# Install packages
pnpm install

echo -e "\n\033[01;32m ✅ Devcontainer created \033[0m\n"
