#!/bin/bash
# Container start: check settings, prepare VPN / DNS / nginx configuration,
# start cron, the admin UI and certificate requests in the background, then
# run nginx (CMD) in the foreground. tini is PID 1 and reaps background jobs.
set -euo pipefail

source /usr/local/openjanus/lib/common.sh

log info OpenJanus "v${OPENJANUS_VERSION:-dev}"

# ---- Settings ----------------------------------------------------------------

problems=()
domains=$(words "$CB_DOMAINS")
for d in $domains; do
  valid_domain "$d" || problems+=("CB_DOMAINS: '$d' is not a valid domain (no wildcards, no ports)")
done
if [[ -n "$domains" || -n "$ADMIN_DOMAIN" ]] && [[ -z "$CB_EMAIL" ]]; then
  problems+=("CB_EMAIL is required to request certificates")
fi
if admin_enabled; then
  [[ -n "$ADMIN_DOMAIN" ]] || problems+=("ADMIN_UI=true needs ADMIN_DOMAIN (e.g. admin.example.com)")
  [[ -z "$ADMIN_DOMAIN" ]] || valid_domain "${ADMIN_DOMAIN,,}" || problems+=("ADMIN_DOMAIN '$ADMIN_DOMAIN' is not a valid domain")
  if ! vpn_enabled && ! is_true "$ADMIN_PUBLIC"; then
    problems+=("The admin UI is VPN only by default: set VPN_ENDPOINT, or ADMIN_PUBLIC=true to expose it")
  fi
fi
if [[ -n "$WG_PEERS" ]] && ! vpn_enabled; then
  problems+=("WG_PEERS needs VPN_ENDPOINT (the address clients connect to)")
fi
[[ -z "$SERVER_PUBLIC_IP" ]] || valid_ipv4 "$SERVER_PUBLIC_IP" || problems+=("SERVER_PUBLIC_IP '$SERVER_PUBLIC_IP' is not an IPv4 address")
# Settings the admin UI may also change: same rules for the environment
for name in "${!OJ_LOCKED[@]}"; do
  setting_valid "$name" "${!name}" || problems+=("$name '${!name}' is invalid")
done
[[ "$SSL_DH_SIZE" =~ ^(2048|3072|4096)$ ]] || problems+=("SSL_DH_SIZE must be 2048, 3072 or 4096")
if ((${#problems[@]})); then
  for p in "${problems[@]}"; do log error Settings "$p"; done
  exit 1
fi
vpn_enabled || log notice Settings "VPN off (VPN_ENDPOINT not set)"
[[ -n "$domains" ]] || admin_enabled || log notice Settings "No CB_DOMAINS: no certificates will be requested"

# Settings for commands run by doas (admin UI) and cron
export CB_DOMAINS
save_env

# ---- Folders -----------------------------------------------------------------

mkdir -p "$OJ_STATUS/certs" "$OJ_CERTS" "$OJ_STATE" "$LOG_FILE_PATH" "$ACME_WEBROOT" \
  "$NGINX_CONF_D" "$NGINX_STREAM_D" "$(dirname "$OJ_DHPARAM")" /var/log/letsencrypt
# The admin UI (user openjanus) owns its state; the engine only reads it
chown -R openjanus:openjanus "$OJ_STATE"
mkdir -p "$OJ_VAR/admin" && chown openjanus:openjanus "$OJ_VAR/admin" && chmod 700 "$OJ_VAR/admin"

# 1.x marker: issuance is now automatic for every new domain
if [[ -e "$OJ_VAR/.first_run_done" ]]; then
  rm -f "$OJ_VAR/.first_run_done"
  log notice Upgrade "Removed .first_run_done: new domains in CB_DOMAINS now get certificates automatically"
fi

# ---- Diffie-Hellman parameters -----------------------------------------------

if [[ -s "$OJ_DHPARAM" ]]; then
  log info SSL "Reusing DH parameters"
else
  log warning SSL "Generating $SSL_DH_SIZE-bit DH parameters (first start only; takes a while)"
  openssl dhparam -out "$OJ_DHPARAM" "$SSL_DH_SIZE" 2>/dev/null
fi

# ---- VPN, DNS, nginx configuration -------------------------------------------

/usr/local/bin/openjanus apply --no-reload

# ---- Background services -----------------------------------------------------

# Renewals and log cleanup (crontab written by `apply`, see cron_sync); crond
# prints job output to the container log
crond -f -l 8 &

if admin_enabled; then
  (
    while true; do
      su-exec openjanus node "$OJ_ADMIN/backend/dist/main.js" || true
      log warning Admin "Admin UI stopped; restarting in 3 seconds"
      sleep 3
    done
  ) &
  log info Admin "Admin UI on https://${ADMIN_DOMAIN,,} ($(is_true "$ADMIN_PUBLIC" && echo public || echo VPN only))"
fi

# Certificates for domains that have none (waits for nginx on port 80)
(/usr/local/bin/openjanus certs ensure || true) &

exec "$@"
