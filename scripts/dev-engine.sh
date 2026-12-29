#!/bin/bash
# The admin API's engine in dev mode: openjanus in the lab container.
# The devcontainer's Docker proxy drops output that arrives more than 0.5 s
# after stdin closes, so `docker exec -i` alone loses the answer of any slower
# command. Here stdin stays open, and the container reads exactly the input's
# length, so the command still sees it end.
set -euo pipefail
export LC_ALL=C # lengths in bytes

# The dot keeps the input's trailing newlines
input=$(cat && printf .)
input=${input%.}

exec 3< <(
  printf '%s' "$input"
  exec sleep 300 2>/dev/null
)
holder=$!
trap 'kill "$holder" 2>/dev/null || true' EXIT

# shellcheck disable=SC2016 # expands in the container
docker exec -i openjanus-lab sh -c 'n=$1; shift; head -c "$n" | openjanus "$@"' sh "${#input}" "$@" <&3
