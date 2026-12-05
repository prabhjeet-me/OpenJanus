#!/bin/bash
# ShellCheck for every shell script (runs the official image, nothing to install)
set -euo pipefail
cd "$(dirname "$0")/.."
files=(container/entrypoint.sh container/bin/openjanus container/lib/*.sh scripts/*.sh lab/*.sh .devcontainer/scripts/*.sh)
docker run --rm -v "$PWD:/mnt:ro" -w /mnt koalaman/shellcheck:stable -x -S warning "${files[@]}"
echo "ShellCheck passed (${#files[@]} files)"
