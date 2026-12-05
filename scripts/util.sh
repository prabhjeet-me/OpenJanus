#!/bin/bash
# Logging for the build scripts (the container has its own: container/lib/common.sh)
set -euo pipefail

LOG_FILE_PATH="${LOG_FILE_PATH:-./logs}"

# log <type> <module> <message...>: coloured line on screen, plain line in
# LOG_FILE_PATH/<type>-YYYY-MM-DD.log and all-YYYY-MM-DD.log
log() {
  local type="$1" module="$2"
  shift 2
  local message="$*" color level

  case "${type,,}" in
    error | err | fatal) color='\033[0;31m' level=error ;;
    warning | warn) color='\033[1;33m' level=warning ;;
    info | debug) color='\033[0;34m' level=info ;;
    success | ok) color='\033[0;32m' level=success ;;
    notice) color='\033[0;36m' level=notice ;;
    *) color='\033[0;35m' level=other ;;
  esac

  local day line
  day=$(date -u '+%Y-%m-%d')
  line="[$(date -u '+%Y-%m-%d %H:%M:%S') UTC] [${type^^}] <${module}> ${message}"
  printf '%b%s\033[0m\n' "$color" "$line"

  mkdir -p "$LOG_FILE_PATH"
  printf '%s\n' "$line" >>"$LOG_FILE_PATH/$level-$day.log"
  printf '%s\n' "$line" >>"$LOG_FILE_PATH/all-$day.log"
}
