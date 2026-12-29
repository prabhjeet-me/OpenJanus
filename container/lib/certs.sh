#!/bin/bash
# Certificates: one Let's Encrypt certificate per domain, issued over HTTP-01
# (webroot), renewed by cron. Sourced by the openjanus command.
#
# Every domain gets a stable path, $OJ_CERTS/<domain>/{fullchain,privkey}.pem,
# pointing at whichever certificate covers it. Certificates from 1.x (one
# certificate for all CB_DOMAINs) keep working: a covered domain is not
# issued again.
# shellcheck disable=SC2154 # paths and settings come from common.sh

CERT_RETRY_SECONDS=3600 # after a failure, wait before asking the CA again (rate limits)

# One line per live certificate: "<lineage> <not_after_epoch> <not_after_iso> <dns,names>"
# One openssl call per certificate and one jq for all: status runs this on
# every dashboard load.
certs_scan() {
  local dir out end names
  for dir in /etc/letsencrypt/live/*/; do
    dir="${dir%/}"
    [[ -r "$dir/cert.pem" ]] || continue
    out=$(openssl x509 -in "$dir/cert.pem" -noout -enddate -ext subjectAltName -dateopt iso_8601 2>/dev/null) || continue
    [[ "$out" =~ notAfter=([0-9-]+)\ ([0-9:]+) ]] || continue
    end="${BASH_REMATCH[1]}T${BASH_REMATCH[2]}Z"
    names=""
    while [[ "$out" =~ DNS:([^,[:space:]]+) ]]; do
      names+="${names:+,}${BASH_REMATCH[1],,}"
      out="${out#*"${BASH_REMATCH[0]}"}"
    done
    printf '%s %s %s\n' "${dir##*/}" "$end" "$names"
  done | jq -rR 'split(" ") | "\(.[0]) \(.[1] | fromdateiso8601) \(.[1]) \(.[2])"'
}

# certs_find <domain> [scan output] -> "<lineage> <epoch> <iso>" of the best
# certificate covering the domain (its own lineage first, then the latest expiry)
certs_find() {
  local domain="$1" scan="${2:-$(certs_scan)}"
  awk -v d="$domain" '
    { n = split($4, names, ","); for (i = 1; i <= n; i++) if (names[i] == d) {
        score = ($1 == d ? 1e12 : 0) + $2
        if (score > best) { best = score; line = $1 " " $2 " " $3 } } }
    END { if (line) print line }' <<<"$scan"
}

# Points $OJ_CERTS/<name> at the certificate for every name any certificate
# covers, and removes links whose certificate is gone
certs_link() {
  local scan name lineage
  scan=$(certs_scan)
  mkdir -p "$OJ_CERTS"
  for name in $(awk '{print $4}' <<<"$scan" | tr ',' '\n' | sort -u); do
    lineage=$(certs_find "$name" "$scan" | cut -d' ' -f1)
    [[ -n "$lineage" ]] && ln -sfn "/etc/letsencrypt/live/$lineage" "$OJ_CERTS/$name"
  done
  for name in "$OJ_CERTS"/*; do
    [[ -L "$name" && ! -e "$name/fullchain.pem" ]] && rm -f "$name"
  done
  return 0
}

# certbot arguments for the configured CA
certbot_ca_args() {
  if [[ -n "$CB_SERVER" ]]; then
    printf -- '--server\n%s\n' "$CB_SERVER"
  elif is_true "$CB_TESTING"; then
    printf -- '--staging\n'
  fi
}

# Waits until nginx answers on port 80 (certbot needs it for the challenge)
wait_for_nginx() {
  for _ in $(seq 1 60); do
    curl -s -o /dev/null --max-time 2 "http://127.0.0.1/" && return 0
    sleep 1
  done
  return 1
}

# Deletes certbot's saved account for the configured CA (accounts/<host>/<path>)
certs_forget_account() {
  local server="${CB_SERVER:-https://acme-v02.api.letsencrypt.org/directory}"
  is_true "$CB_TESTING" && [[ -z "$CB_SERVER" ]] && server=https://acme-staging-v02.api.letsencrypt.org/directory
  rm -rf "/etc/letsencrypt/accounts/${server#*://}"
}

# certbot arguments for the key type of new certificates (CB_KEY_TYPE)
certbot_key_args() {
  case "$CB_KEY_TYPE" in
    rsa-*) printf -- '--key-type\nrsa\n--rsa-key-size\n%s\n' "${CB_KEY_TYPE#rsa-}" ;;
    *) printf -- '--key-type\necdsa\n' ;;
  esac
}

# certs_issue <domain> [--force-renewal]: asks the CA for a certificate (its
# own lineage); --force-renewal replaces a valid one (new key type, new key)
certs_issue() {
  local domain="$1" out status_file="$OJ_STATUS/certs/$1.json"
  local -a ca_args key_args extra=()
  mapfile -t ca_args < <(certbot_ca_args)
  mapfile -t key_args < <(certbot_key_args)
  [[ "${2:-}" == "--force-renewal" ]] && extra=(--force-renewal)
  log info SSL "Requesting a certificate for $domain"
  local -a cmd=(certbot certonly --webroot -w "$ACME_WEBROOT" --cert-name "$domain" -d "$domain"
    --email "$CB_EMAIL" --non-interactive --agree-tos --no-eff-email "${ca_args[@]}" "${key_args[@]}" "${extra[@]}")
  out=$("${cmd[@]}" 2>&1) && {
    rm -f "$status_file"
    log success SSL "Certificate issued for $domain"
    return 0
  }
  # The CA no longer knows our account (deactivated, or a test CA restarted):
  # drop the saved account and try once more; certbot registers a new one
  if grep -qiE 'accountDoesNotExist|Account .* not found' <<<"$out"; then
    log warning SSL "The CA no longer knows the saved account; registering a new one"
    certs_forget_account
    out=$("${cmd[@]}" 2>&1) && {
      rm -f "$status_file"
      log success SSL "Certificate issued for $domain"
      return 0
    }
  fi
  local reason
  reason=$(grep -E 'Detail:|Error|error' <<<"$out" | tail -n 3 | sed 's/^ *//' | paste -sd' ' -)
  [[ -z "$reason" ]] && reason=$(tail -n 3 <<<"$out" | paste -sd' ' -)
  jq -n --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson epoch "$(date -u +%s)" --arg e "$reason" \
    '{last_failure_at: $at, last_failure_epoch: $epoch, error: $e}' | write_file "$status_file"
  log error SSL "Certificate for $domain failed: $reason"
  return 1
}

# certs_ensure [--force <domain>]
# Issues a certificate for every desired domain that no valid certificate
# covers yet, then reloads nginx so sites waiting for it go live. Domains that
# failed recently are retried after CERT_RETRY_SECONDS unless forced.
certs_ensure() {
  local force=""
  [[ "${1:-}" == "--force" ]] && force="${2:-}"

  local -a wanted=()
  local domain
  while read -r domain _; do
    [[ -n "$domain" ]] && wanted+=("$domain")
  done < <(desired_domains)
  ((${#wanted[@]})) || { certs_link; return 0; }

  if [[ -z "$CB_EMAIL" ]]; then
    log error SSL "CB_EMAIL is not set: no certificates can be requested"
    return 1
  fi
  if ! wait_for_nginx; then
    log error SSL "nginx is not answering on port 80; certificates not requested"
    return 1
  fi

  local scan now issued=0 found expiry status_file last
  scan=$(certs_scan)
  now=$(date -u +%s)
  for domain in "${wanted[@]}"; do
    if ! valid_domain "$domain"; then
      log error SSL "Skipping invalid domain '$domain'"
      continue
    fi
    found=$(certs_find "$domain" "$scan")
    expiry=$(cut -d' ' -f2 <<<"$found")
    if [[ -n "$found" && "${expiry:-0}" -gt "$now" && "$domain" != "$force" ]]; then
      continue
    fi
    status_file="$OJ_STATUS/certs/$domain.json"
    if [[ -s "$status_file" && "$domain" != "$force" ]]; then
      last=$(jq -r '.last_failure_epoch // 0' "$status_file" 2>/dev/null || echo 0)
      if ((now - last < CERT_RETRY_SECONDS)); then
        log notice SSL "Not retrying $domain yet (failed $(((now - last) / 60)) min ago)"
        continue
      fi
    fi
    certs_issue "$domain" && issued=$((issued + 1))
  done

  certs_link
  if ((issued)); then
    with_lock nginx nginx_apply
  fi
}

# Renews due certificates (certbot decides), then retries missing ones
certs_renew() {
  local -a args=(renew --webroot -w "$ACME_WEBROOT" --non-interactive --deploy-hook "/usr/local/bin/openjanus reload")
  local -a ca_args
  mapfile -t ca_args < <(certbot_ca_args)
  if is_true "$CB_TESTING"; then
    log warning "SSL RENEW" "Test mode: dry run, nothing is renewed"
    args+=(--dry-run)
  fi
  [[ -n "$CB_SERVER" ]] && args+=("${ca_args[@]}")
  log info "SSL RENEW" "Renewing certificates that are due"
  if certbot "${args[@]}"; then
    log success "SSL RENEW" "Renewal check completed"
  else
    log error "SSL RENEW" "certbot renew reported errors (see /var/log/letsencrypt/letsencrypt.log)"
  fi
  certs_ensure
}

# JSON for `openjanus status`: desired domains and every certificate present.
# All domains in one jq run (a process per domain made status take seconds).
certs_status_json() {
  local -a failures=("$OJ_STATUS"/certs/*.json)
  [[ -e "${failures[0]}" ]] || failures=()
  jq -n --rawfile scan <(certs_scan) --rawfile wanted <(desired_domains) \
    --slurpfile failures <(jq -n '[inputs | {(input_filename | split("/") | last | rtrimstr(".json")): .}] | add // {}' \
      /dev/null "${failures[@]}") '
    def lines: split("\n")[] | select(length > 0) | split(" ");
    [$scan | lines | {name: .[0], epoch: (.[1] | tonumber), not_after: .[2], domains: (.[3] // "" | split(","))}] as $certs
    # The certificate for each name, as certs_find picks it: its own lineage, then the latest expiry
    | (reduce $certs[] as $c ({};
        reduce $c.domains[] as $d (.;
          [($c.name == $d), $c.epoch] as $score
          | if .[$d] == null or $score > .[$d].score then .[$d] = ($c + {score: $score}) else . end))) as $best
    | (now | floor) as $now
    | {
        domains: [$wanted | lines | . as [$d, $source] | $best[$d] as $c | $failures[0][$d] as $err | {
          domain: $d,
          source: $source,
          status: (if $c == null then (if $err == null then "pending" else "failed" end)
            elif $c.epoch <= $now then "expired"
            elif $c.epoch - $now < 14 * 86400 then "expiring"
            else "valid" end),
          certificate: $c.name,
          not_after: $c.not_after,
          days_left: (if $c == null then null else (($c.epoch - $now) / 86400 | floor) end),
          last_error: $err
        }],
        certificates: [$certs[] | {name, not_after, domains}]
      }'
}

# Lineage names: a domain, maybe with certbot's -0001 suffix
CERT_NAME_RE='^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}(-[0-9]{4})?$'

# certs_check_name <name>: the lineage exists
certs_check_name() {
  [[ "$1" =~ $CERT_NAME_RE && -r "/etc/letsencrypt/live/$1/cert.pem" ]] || die "No certificate named '$1'" SSL
}

# certs_show <name>: one certificate's details as JSON
certs_show() {
  local name="$1" cert
  certs_check_name "$name"
  cert="/etc/letsencrypt/live/$name/cert.pem"
  local text fields
  text=$(openssl x509 -in "$cert" -noout -text 2>/dev/null)
  fields=$(openssl x509 -in "$cert" -noout -subject -issuer -serial -startdate -enddate -fingerprint -sha256 \
    -nameopt RFC2253 -dateopt iso_8601 2>/dev/null)
  jq -n --arg name "$name" --arg fields "$fields" \
    --arg algo "$(grep -m1 'Public Key Algorithm:' <<<"$text" | sed 's/.*: //')" \
    --arg bits "$(grep -m1 -oE '\(([0-9]+) bit\)' <<<"$text" | tr -dc '0-9')" \
    --arg sans "$(openssl x509 -in "$cert" -noout -ext subjectAltName 2>/dev/null | grep -o 'DNS:[^, ]*' | cut -d: -f2 | paste -sd, -)" \
    --arg renewal "$(sed -n 's/^key_type = //p' "/etc/letsencrypt/renewal/$name.conf" 2>/dev/null)" '
    ($fields | split("\n") | map(capture("^(?<k>[^=]+)=(?<v>.*)$")) | map({(.k | ascii_downcase): .v}) | add // {}) as $f
    | {name: $name, subject: $f.subject, issuer: $f.issuer, serial: $f.serial,
       not_before: $f.notbefore, not_after: $f.notafter, sha256: $f["sha256 fingerprint"],
       domains: ($sans | split(",") | map(select(length > 0))),
       key: {algorithm: $algo, bits: (if $bits == "" then null else ($bits | tonumber) end)},
       renewal_key_type: (if $renewal == "" then null else $renewal end)}'
}

# certs_reissue <domain>: a new certificate now, even if the current one is
# valid (applies CB_KEY_TYPE), then reload
certs_reissue() {
  local domain="$1"
  valid_domain "$domain" || die "Invalid domain '$domain'" SSL
  wait_for_nginx || die "nginx is not answering on port 80" SSL
  certs_issue "$domain" --force-renewal || return 1
  certs_link
  with_lock nginx nginx_apply
}

# certs_delete <name>: removes a certificate (sites using it stop until a new
# one is issued; a domain still in use is requested again by `certs ensure`)
certs_delete() {
  local name="$1"
  certs_check_name "$name"
  certbot delete --cert-name "$name" --non-interactive >/dev/null 2>&1 || die "certbot could not delete $name" SSL
  rm -f "$OJ_STATUS/certs/$name.json"
  log warning SSL "Certificate $name deleted"
  certs_link
  with_lock nginx nginx_apply
}

# certs_revoke <name>: tells the CA the certificate must no longer be trusted
# (key compromised, domain given up), then deletes it
certs_revoke() {
  local name="$1"
  local -a ca_args
  certs_check_name "$name"
  mapfile -t ca_args < <(certbot_ca_args)
  certbot revoke --cert-name "$name" --reason superseded --delete-after-revoke --non-interactive "${ca_args[@]}" >/dev/null 2>&1 ||
    die "The CA refused to revoke $name (see the certbot log)" SSL
  rm -f "$OJ_STATUS/certs/$name.json"
  log warning SSL "Certificate $name revoked and deleted"
  certs_link
  with_lock nginx nginx_apply
}
