#!/bin/bash
# Admin UI sites: state/sites.json -> nginx candidates (validated by site.jq).
# Sourced by the openjanus command.
# shellcheck disable=SC2154 # paths and settings come from common.sh

# Password files of sites with basic auth (read by the nginx workers)
OJ_HTPASSWD="$OJ_VAR/htpasswd"

# sites_render <dir>
# Writes each enabled site to <dir>/conf/_ui-<id>.conf or <dir>/stream/_ui-<id>.conf
# (and its password file) and prints candidate lines like nginx_collect.
# Invalid sites are reported in status/sites.json and left out.
sites_render() {
  local dir="$1" file="$OJ_STATE/sites.json" errors="[]" row id kind
  local -A keep=()
  if [[ ! -s "$file" ]]; then
    echo '{"errors":[]}' | write_file "$OJ_STATUS/sites.json"
    rm -rf "$OJ_HTPASSWD"
    return 0
  fi
  if ! jq -e 'type == "array"' "$file" >/dev/null 2>&1; then
    log error Sites "$file is not a JSON array; admin UI sites skipped"
    echo '{"errors":[{"id":null,"error":"sites.json is not a JSON array"}]}' | write_file "$OJ_STATUS/sites.json"
    return 0
  fi

  mkdir -p "$OJ_HTPASSWD" && chmod 755 "$OJ_HTPASSWD"
  while IFS= read -r row; do
    id=$(jq -r '.id' <<<"$row")
    if jq -e 'has("error")' <<<"$row" >/dev/null; then
      log error Sites "Site $id skipped: $(jq -r '.error' <<<"$row")"
      errors=$(jq --argjson r "$row" '. + [$r]' <<<"$errors")
      continue
    fi
    kind=$(jq -r '.kind' <<<"$row")
    jq -r '.conf' <<<"$row" >"$dir/$kind/_ui-$id.conf"
    if jq -e '.htpasswd != null' <<<"$row" >/dev/null; then
      jq -j '.htpasswd' <<<"$row" | write_file "$OJ_HTPASSWD/$id"
      chmod 644 "$OJ_HTPASSWD/$id"
      keep[$id]=1
    fi
    echo "$kind _ui-$id.conf ui site:$id"
  done < <(jq -c '.[] | select(.enabled != false)' "$file" | jq -c -f "$OJ_LIB/site.jq")

  # Password files of deleted sites (ids are validated by site.jq)
  local f
  for f in "$OJ_HTPASSWD"/*; do
    if [[ -f "$f" && -z "${keep[$(basename "$f")]:-}" ]]; then rm -f "$f"; fi
  done

  jq -n --argjson e "$errors" '{errors: $e}' | write_file "$OJ_STATUS/sites.json"
}

# sites_preview: one site as JSON on stdin -> {conf} or {error}, nothing written
# (the admin UI shows what a site becomes before it is saved)
sites_preview() {
  jq -c '. + {id: (.id // "preview000")}' | jq -f "$OJ_LIB/site.jq" | jq '{conf, error} | with_entries(select(.value != null))'
}
