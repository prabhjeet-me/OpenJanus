#!/bin/bash
# Shared by every OpenJanus engine command: paths, logging, environment and locks.
# Sourced, never executed.
# shellcheck disable=SC2034 # variables are used by the other lib files

# ---- Paths -------------------------------------------------------------------

# doas and cron start commands with a minimal PATH; nginx (openresty) lives here
export PATH="/usr/local/openresty/bin:/usr/local/openresty/nginx/sbin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

OJ_HOME=/usr/local/openjanus
OJ_LIB="$OJ_HOME/lib"
OJ_PRESETS="$OJ_HOME/presets"
OJ_TEMPLATES="$OJ_HOME/templates"
OJ_BUILTIN="$OJ_HOME/builtin"
OJ_ADMIN="$OJ_HOME/admin"

# Persistent data (volume): desired state from the admin UI, status, cert links
OJ_VAR=/var/lib/openjanus
OJ_STATE="$OJ_VAR/state"     # written by the admin UI (sites.json, peers.json)
OJ_STATUS="$OJ_VAR/status"   # written by the engine (nginx.json, certs/*.json)
OJ_CERTS="$OJ_VAR/certs"     # <domain>/{fullchain,privkey}.pem -> live certificate

# Runtime only (lost on restart)
OJ_RUN=/run/openjanus
OJ_ENV_FILE="$OJ_RUN/env"

# Hand-written configuration (mounted read only)
OJ_USER_CONF=/etc/openjanus/conf
OJ_USER_STREAM=/etc/openjanus/stream
OJ_DHPARAM=/etc/openjanus/ssl/dhparam.pem

NGINX_CONF_D=/etc/nginx/conf.d
NGINX_STREAM_D=/etc/nginx/stream.d
NGINX_MAIN_CONF=/usr/local/openresty/nginx/conf/nginx.conf
NGINX_PID=/usr/local/openresty/nginx/logs/nginx.pid
ACME_WEBROOT=/var/www/certbot

WG_IF=wg0
WG_DIR=/etc/wireguard
WG_CONF="$WG_DIR/$WG_IF.conf"
WG_PEER_DIR="$WG_DIR/peers"
VPN_SUBNET=10.13.13.0/24
VPN_SERVER_IP=10.13.13.1

LOG_FILE_PATH="${LOG_FILE_PATH:-/var/log/openjanus}"

# ---- Environment -------------------------------------------------------------

# Commands run through doas (admin UI) or cron get a clean environment. The
# entrypoint snapshots the container's settings once; every command loads them.
if [[ -r "$OJ_ENV_FILE" ]]; then
  # shellcheck source=/dev/null
  source "$OJ_ENV_FILE"
fi

# Environment-only settings (the admin UI can't change them)
# 1.x name (CB_DOMAINs) still works
CB_DOMAINS="${CB_DOMAINS:-${CB_DOMAINs:-}}"
WG_PEERS="${WG_PEERS:-}"
SERVER_PUBLIC_IP="${SERVER_PUBLIC_IP:-}"
VPN_ROUTE_PUBLIC_IP="${VPN_ROUTE_PUBLIC_IP:-false}"
SSL_DH_SIZE="${SSL_DH_SIZE:-2048}"
ADMIN_UI="${ADMIN_UI:-false}"
ADMIN_DOMAIN="${ADMIN_DOMAIN:-}"
ADMIN_PUBLIC="${ADMIN_PUBLIC:-false}"
ADMIN_RAW_CONFIG="${ADMIN_RAW_CONFIG:-false}"

# Settings the admin UI may change (state/settings.json, see settings_load):
# default and allowed pattern (matched in lower case). One set in the
# environment wins and is shown locked in the UI.
OJ_SETTINGS=(
  CB_EMAIL CB_TESTING CB_SERVER CB_KEY_TYPE CB_CRON_PATTERN
  VPN_ENDPOINT VPN_PORT VPN_DNS VPN_CLIENT_DNS VPN_KEEPALIVE VPN_ROUTES
  NGINX_MAX_BODY_SIZE NGINX_RATE_LIMIT NGINX_GZIP NGINX_TLS_MIN NGINX_ACCESS_LOG
  LOG_RETENTION_DAYS
)
OJ_BOOL_RE='^(true|false|1|0|yes|no|on|off)$'
declare -A OJ_SETTING_DEFAULT=(
  [CB_EMAIL]="" [CB_TESTING]="0" [CB_SERVER]="" [CB_KEY_TYPE]="ecdsa" [CB_CRON_PATTERN]="0 0 * * *"
  [VPN_ENDPOINT]="" [VPN_PORT]="51820" [VPN_DNS]="true" [VPN_CLIENT_DNS]="1.1.1.1" [VPN_KEEPALIVE]="25" [VPN_ROUTES]=""
  [NGINX_MAX_BODY_SIZE]="10m" [NGINX_RATE_LIMIT]="30" [NGINX_GZIP]="true" [NGINX_TLS_MIN]="1.2" [NGINX_ACCESS_LOG]="true"
  [LOG_RETENTION_DAYS]="14"
)
declare -A OJ_SETTING_RE=(
  [CB_EMAIL]='^[a-z0-9._%+-]{1,64}@([a-z0-9-]{1,63}\.)+[a-z]{2,63}$'
  [CB_TESTING]="$OJ_BOOL_RE"
  [CB_SERVER]='^https?://[a-z0-9]([a-z0-9.-]{0,252})(:[0-9]{1,5})?(/[a-z0-9._~/-]{0,200})?$'
  [CB_KEY_TYPE]='^(ecdsa|rsa-2048|rsa-3072|rsa-4096)$'
  # minute hour day month weekday: digits and * / , - only (it becomes a crontab line)
  [CB_CRON_PATTERN]='^[0-9*/,-]{1,40}( [0-9*/,-]{1,40}){4}$'
  [VPN_ENDPOINT]='^[a-z0-9]([a-z0-9.-]{0,252})$'
  [VPN_PORT]='^[0-9]{1,5}$'
  [VPN_DNS]="$OJ_BOOL_RE"
  [VPN_CLIENT_DNS]='^[0-9a-f.:]{2,39}(,[0-9a-f.:]{2,39}){0,3}$'
  [VPN_KEEPALIVE]='^[0-9]{1,4}$'
  [VPN_ROUTES]='^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}(,[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}){0,31}$'
  [NGINX_MAX_BODY_SIZE]='^[0-9]{1,5}[kmg]?$'
  [NGINX_RATE_LIMIT]='^[1-9][0-9]{0,5}$'
  [NGINX_GZIP]="$OJ_BOOL_RE"
  [NGINX_TLS_MIN]='^1\.[23]$'
  [NGINX_ACCESS_LOG]="$OJ_BOOL_RE"
  [LOG_RETENTION_DAYS]='^[1-9][0-9]{0,3}$'
)
OJ_SETTINGS_FILE="$OJ_STATE/settings.json"
declare -A OJ_LOCKED=()

# Settings the engine needs, saved by the entrypoint for doas / cron
OJ_ENV_VARS=(
  OPENJANUS_VERSION CB_DOMAINS WG_PEERS SERVER_PUBLIC_IP VPN_ROUTE_PUBLIC_IP SSL_DH_SIZE
  ADMIN_UI ADMIN_DOMAIN ADMIN_PUBLIC ADMIN_RAW_CONFIG LOG_FILE_PATH TZ "${OJ_SETTINGS[@]}"
)

# true / 1 / yes (any case) -> success
is_true() {
  [[ "${1,,}" =~ ^(1|true|yes|on)$ ]]
}

vpn_enabled() {
  [[ -n "$VPN_ENDPOINT" ]]
}

admin_enabled() {
  is_true "$ADMIN_UI"
}

# ---- Logging -----------------------------------------------------------------

# log <type> <module> <message...>
# Prints a coloured line and appends it to daily files in LOG_FILE_PATH
# (<type>-YYYY-MM-DD.log and all-YYYY-MM-DD.log). Never fails the caller.
log() {
  local type="$1" module="$2"
  shift 2
  local message="$*" color reset='\033[0m' level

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

  # Logs go to stderr so command output (JSON for the admin UI) stays clean;
  # docker logs shows both streams
  printf '%b%s%b\n' "$color" "$line" "$reset" >&2

  {
    mkdir -p "$LOG_FILE_PATH" &&
      printf '%s\n' "$line" >>"$LOG_FILE_PATH/$level-$day.log" &&
      printf '%s\n' "$line" >>"$LOG_FILE_PATH/all-$day.log"
  } 2>/dev/null || true
}

die() {
  log error "${2:-OpenJanus}" "$1"
  exit 1
}

# ---- Helpers -----------------------------------------------------------------

# Runs the rest of the command while holding an exclusive lock named $1, so the
# entrypoint, cron and the admin UI never change the same thing at once.
with_lock() {
  local name="$1"
  shift
  mkdir -p "$OJ_RUN"
  (
    # BusyBox flock has no -w; the lock belongs to the open file (fd 9), so it
    # stays held after flock exits
    timeout 300 flock 9 || die "Timed out waiting for the $name lock" Lock
    "$@"
  ) 9>"$OJ_RUN/$name.lock"
}

# Writes stdin to $1 atomically (temp file + rename), creating parent folders
write_file() {
  local target="$1" tmp
  mkdir -p "$(dirname "$target")"
  tmp=$(mktemp "$target.XXXXXX")
  cat >"$tmp"
  mv -f "$tmp" "$target"
}

# Lowercase, unique list of the words in the arguments (spaces or commas)
words() {
  printf '%s\n' "$*" | tr ',' ' ' | tr -s ' ' '\n' | sed '/^$/d' | tr '[:upper:]' '[:lower:]' | awk '!seen[$0]++'
}

# A hostname nginx and certbot both accept: letters, digits, dots and dashes,
# at least one dot, no wildcard
valid_domain() {
  [[ "$1" =~ ^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$ ]] && ((${#1} <= 253))
}

valid_ipv4() {
  local IFS=. octet
  [[ "$1" =~ ^[0-9]{1,3}(\.[0-9]{1,3}){3}$ ]] || return 1
  for octet in $1; do ((octet <= 255)) || return 1; done
}

# Saves the settings listed in OJ_ENV_VARS for later doas / cron runs (root
# only). UI settings only when the environment set them (they stay locked);
# the others are read from state/settings.json by every command.
save_env() {
  local name
  mkdir -p "$OJ_RUN"
  {
    for name in "${OJ_ENV_VARS[@]}"; do
      if [[ -n "${OJ_SETTING_DEFAULT[$name]+x}" && -z "${OJ_LOCKED[$name]:-}" ]]; then continue; fi
      if [[ -n "${!name+x}" ]]; then printf 'export %s=%q\n' "$name" "${!name}"; fi
    done
  } | (umask 077 && write_file "$OJ_ENV_FILE")
}

# Certificate renewals (CB_CRON_PATTERN) and log cleanup; rewritten only when
# the schedule changed (BusyBox crond notices the new crontab)
cron_sync() {
  local want current
  want=$(printf '%s /usr/local/bin/openjanus certs renew\n30 3 * * * /usr/local/bin/openjanus maintenance' "$CB_CRON_PATTERN")
  current=$(crontab -l 2>/dev/null || true)
  if [[ "$want" != "$current" ]]; then
    printf '%s\n' "$want" | crontab -
    log info Cron "Certificate renewal scheduled ($CB_CRON_PATTERN)"
  fi
}

# ---- Settings (environment + admin UI) ---------------------------------------

# setting_valid <name> <value>: the value matches the setting's pattern (and
# ports / sizes are in range). Empty means "use the default".
setting_valid() {
  local name="$1" value="${2,,}"
  [[ -z "$value" ]] && return 0
  [[ "$value" =~ ${OJ_SETTING_RE[$name]} ]] || return 1
  case "$name" in
    VPN_PORT) ((10#$value >= 1 && 10#$value <= 65535)) ;;
    VPN_KEEPALIVE) ((10#$value <= 3600)) ;;
    *) return 0 ;;
  esac
}

# settings_from_file <file>: TSV "name<TAB>value" of the file's valid, known
# settings. @tsv escapes tabs and newlines, which no pattern accepts.
settings_from_file() {
  [[ -s "$1" ]] || return 0
  jq -r 'if type == "object" then to_entries[] | select(.value | type == "string" or type == "number" or type == "boolean")
    | [.key, (.value | tostring | gsub("^\\s+|\\s+$"; ""))] | @tsv else empty end' "$1" 2>/dev/null || true
}

# Effective settings: environment (locked) > state/settings.json > default.
# The file is written by the unprivileged admin API, so each value is checked
# here again before it reaches nginx, certbot, WireGuard or cron.
settings_load() {
  local name value
  for name in "${OJ_SETTINGS[@]}"; do
    [[ -n "${!name:-}" ]] && OJ_LOCKED[$name]=1
  done
  while IFS=$'\t' read -r name value; do
    [[ -n "${OJ_SETTING_DEFAULT[$name]+x}" && -z "${OJ_LOCKED[$name]:-}" && -n "$value" ]] || continue
    [[ "$name" == VPN_CLIENT_DNS || "$name" == VPN_ROUTES ]] && value="${value//[[:space:]]/}"
    if setting_valid "$name" "$value"; then
      printf -v "$name" '%s' "$value"
    else
      log error Settings "state/settings.json: invalid $name ignored"
    fi
  done < <(settings_from_file "$OJ_SETTINGS_FILE")
  for name in "${OJ_SETTINGS[@]}"; do
    [[ -n "${!name:-}" ]] || printf -v "$name" '%s' "${OJ_SETTING_DEFAULT[$name]}"
  done
}

# Domains that need a certificate: CB_DOMAINS, ADMIN_DOMAIN, admin UI sites
# (and their aliases) and extra domains added on the certificates page.
# Prints "<domain> <source>" lines, first source wins; only valid names.
desired_domains() {
  {
    local d
    for d in $(words "$CB_DOMAINS"); do printf '%s env\n' "$d"; done
    if admin_enabled && [[ -n "$ADMIN_DOMAIN" ]]; then
      printf '%s admin\n' "${ADMIN_DOMAIN,,}"
    fi
    if [[ -s "$OJ_STATE/sites.json" ]]; then
      jq -r '.[]? | select(.enabled != false and .type != "stream") | (.domain, (.aliases // [])[]) | strings
        | "\(ascii_downcase) ui"' "$OJ_STATE/sites.json" 2>/dev/null || true
    fi
    if [[ -s "$OJ_STATE/certificates.json" ]]; then
      jq -r '.domains[]? | strings | "\(ascii_downcase) extra"' "$OJ_STATE/certificates.json" 2>/dev/null || true
    fi
  } | awk '!seen[$1]++' | while read -r d source; do
    if valid_domain "$d"; then printf '%s %s\n' "$d" "$source"; fi
  done
}

settings_load
