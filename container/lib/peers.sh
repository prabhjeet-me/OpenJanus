#!/bin/bash
# WireGuard: server keys, peers (WG_PEERS + admin UI), live sync.
# Sourced by the openjanus command.
#
# wg0.conf is rebuilt from the desired peers on every sync, so a peer removed
# from WG_PEERS or the admin UI is revoked. Peer keys are kept in
# peers/<name>.conf and reused while the peer exists.
# shellcheck disable=SC2154 # paths and settings come from common.sh

PEER_NAME_RE='^[A-Za-z0-9][A-Za-z0-9_.-]{0,31}$'

# 10.13.13.2 - 10.13.13.254 (.1 is the server)
valid_peer_ip() {
  [[ "$1" =~ ^10\.13\.13\.([0-9]{1,3})$ ]] && ((BASH_REMATCH[1] >= 2 && BASH_REMATCH[1] <= 254))
}

# Desired peers, one TSV line each: name ip enabled source
peers_desired() {
  local entry name ip
  local IFS=','
  for entry in $WG_PEERS; do
    entry="${entry//[[:space:]]/}"
    [[ -z "$entry" ]] && continue
    name="${entry%%:*}"
    ip="${entry#*:}"
    [[ "$entry" == *:* ]] || ip=""
    printf '%s\t%s\ttrue\tenv\n' "$name" "$ip"
  done
  if [[ -s "$OJ_STATE/peers.json" ]]; then
    jq -r '.[]? | [(.name // ""), (.ip // ""), ((.enabled != false) | tostring), "ui"] | @tsv' \
      "$OJ_STATE/peers.json" 2>/dev/null || log error WireGuard "state/peers.json is not valid JSON; admin UI peers skipped"
  fi
}

server_public_key() {
  cat "$WG_DIR/server_public.key"
}

# Creates the server key pair once
peers_server_keys() {
  if [[ ! -s "$WG_DIR/server_private.key" ]]; then
    log warning WireGuard "No server key yet; generating a new key pair"
    wg genkey | tee "$WG_DIR/server_private.key" | wg pubkey >"$WG_DIR/server_public.key"
  fi
  [[ -s "$WG_DIR/server_public.key" ]] || wg pubkey <"$WG_DIR/server_private.key" >"$WG_DIR/server_public.key"
}

# Client configuration for one peer (DNS through the VPN unless VPN_DNS=false)
peer_client_conf() {
  local priv="$1" ip="$2" dns allowed="10.13.13.0/24"
  if is_true "$VPN_DNS"; then dns="$VPN_SERVER_IP"; else dns="${VPN_CLIENT_DNS//,/, }"; fi
  # VPN_ROUTES: networks clients reach through the server (0.0.0.0/0 = all traffic)
  [[ -n "$VPN_ROUTES" ]] && allowed="$allowed, ${VPN_ROUTES//,/, }"
  # VPN_ROUTE_PUBLIC_IP: 1.x behaviour, the server's public IP goes through the tunnel
  if is_true "$VPN_ROUTE_PUBLIC_IP" && [[ -n "$SERVER_PUBLIC_IP" ]]; then
    allowed="$allowed, $SERVER_PUBLIC_IP/32"
  fi
  cat <<EOC
[Interface]
PrivateKey = $priv
Address = $ip/32
DNS = $dns

[Peer]
PublicKey = $(server_public_key)
Endpoint = $VPN_ENDPOINT:$VPN_PORT
AllowedIPs = $allowed
EOC
  if ((10#$VPN_KEEPALIVE > 0)); then echo "PersistentKeepalive = $VPN_KEEPALIVE"; fi
}

# VPN_ROUTES: VPN traffic to other networks leaves with the container's
# address (NAT). Needs IP forwarding (sysctls: net.ipv4.ip_forward=1).
peers_nat() {
  local rule=(POSTROUTING -s "$VPN_SUBNET" ! -o "$WG_IF" -j MASQUERADE)
  if [[ -n "$VPN_ROUTES" ]]; then
    iptables -t nat -C "${rule[@]}" 2>/dev/null || iptables -t nat -A "${rule[@]}"
    if [[ "$(cat /proc/sys/net/ipv4/ip_forward 2>/dev/null)" != 1 ]]; then
      log warning WireGuard "VPN_ROUTES needs IP forwarding: add 'sysctls: [net.ipv4.ip_forward=1]' to the container"
    fi
  else
    iptables -t nat -D "${rule[@]}" 2>/dev/null || true
  fi
}

# Takes the VPN down (VPN_ENDPOINT emptied in the admin UI); keys are kept
vpn_down() {
  if ip link show "$WG_IF" >/dev/null 2>&1; then
    wg-quick down "$WG_IF" >/dev/null 2>&1 || ip link delete "$WG_IF" 2>/dev/null || true
    log warning WireGuard "VPN stopped (no VPN_ENDPOINT)"
  fi
  dns_stop
}

# peers_rotate <name>: new keys for one peer; its old config stops working
peers_rotate() {
  local name="$1"
  [[ "$name" =~ $PEER_NAME_RE && -s "$WG_PEER_DIR/$name.conf" ]] || die "No peer named '$name'" WireGuard
  rm -f "$WG_PEER_DIR/$name.conf"
  log warning WireGuard "Keys of peer '$name' rotated: import its new config"
  peers_sync
}

# New server keys: every client must import its config again
peers_rotate_server() {
  rm -f "$WG_DIR/server_private.key" "$WG_DIR/server_public.key"
  log warning WireGuard "Server keys rotated: every client must import its config again"
  peers_sync
}

# 1.x clients route the server's public IP through the tunnel: send their
# HTTP(S) to the local nginx. Added once (iptables -C checks first).
peers_legacy_redirect() {
  [[ -n "$SERVER_PUBLIC_IP" ]] || return 0
  # shellcheck disable=SC2054 # 80,443 is one multiport argument
  local rule=(PREROUTING -i "$WG_IF" -d "$SERVER_PUBLIC_IP" -p tcp -m multiport --dports 80,443 -j REDIRECT)
  iptables -t nat -C "${rule[@]}" 2>/dev/null || iptables -t nat -A "${rule[@]}"
}

# Rebuilds wg0.conf and the peer files, then brings wg0 up or syncs it live
peers_sync() {
  umask 077
  mkdir -p "$WG_DIR" "$WG_PEER_DIR"
  peers_server_keys

  local -A seen_names=() seen_ips=() keep=()
  local errors="[]" name ip enabled source priv count=0
  local peers_block=""

  while IFS=$'\t' read -r name ip enabled source; do
    local problem=""
    if [[ ! "$name" =~ $PEER_NAME_RE ]]; then
      problem="invalid name (letters, digits, . _ - ; up to 32)"
    elif [[ -n "${seen_names[$name]:-}" ]]; then
      problem="name already used by another peer"
    elif ! valid_peer_ip "$ip"; then
      problem="IP must be 10.13.13.2 - 10.13.13.254"
    elif [[ -n "${seen_ips[$ip]:-}" ]]; then
      problem="IP $ip already used by ${seen_ips[$ip]}"
    fi
    if [[ -n "$problem" ]]; then
      log error WireGuard "Peer '$name' ($source) skipped: $problem"
      errors=$(jq --arg n "$name" --arg s "$source" --arg e "$problem" '. + [{name: $n, source: $s, error: $e}]' <<<"$errors")
      continue
    fi
    seen_names[$name]=1
    seen_ips[$ip]="$name"
    keep[$name]=1

    priv=""
    [[ -s "$WG_PEER_DIR/$name.conf" ]] && priv=$(awk -F' = ' '/^PrivateKey/ {print $2; exit}' "$WG_PEER_DIR/$name.conf")
    if [[ -z "$priv" ]]; then
      priv=$(wg genkey)
      log notice WireGuard "New peer '$name' ($ip). Show its config: openjanus peers show $name"
    fi
    peer_client_conf "$priv" "$ip" | write_file "$WG_PEER_DIR/$name.conf"

    if [[ "$enabled" == true ]]; then
      peers_block+=$'\n'"[Peer]"$'\n'"# $name"$'\n'"PublicKey = $(wg pubkey <<<"$priv")"$'\n'"AllowedIPs = $ip/32"$'\n'
      count=$((count + 1))
    fi
  done < <(peers_desired)

  # Peers no longer wanted lose their keys (revoked)
  local f
  for f in "$WG_PEER_DIR"/*.conf; do
    [[ -f "$f" ]] || continue
    name=$(basename "$f" .conf)
    if [[ -z "${keep[$name]:-}" ]]; then
      rm -f "$f"
      log warning WireGuard "Peer '$name' revoked (no longer in WG_PEERS or the admin UI)"
    fi
  done

  {
    printf '# Generated by OpenJanus on every start and peer change. Do not edit.\n'
    printf '[Interface]\nAddress = %s/24\nListenPort = 51820\nPrivateKey = %s\n' \
      "$VPN_SERVER_IP" "$(cat "$WG_DIR/server_private.key")"
    printf '%s' "$peers_block"
  } | write_file "$WG_CONF"

  if ip link show "$WG_IF" >/dev/null 2>&1; then
    wg syncconf "$WG_IF" <(wg-quick strip "$WG_IF") || die "wg syncconf failed" WireGuard
  else
    wg-quick up "$WG_IF" >/dev/null 2>&1 ||
      die "Could not start $WG_IF. The container needs cap_add NET_ADMIN and the host's WireGuard kernel module." WireGuard
  fi
  peers_legacy_redirect
  peers_nat

  jq -n --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --argjson e "$errors" '{synced_at: $at, errors: $e}' |
    write_file "$OJ_STATUS/peers.json"
  log success WireGuard "$count peer(s) active"
}

# peers_show <name> [--qr|--svg]: the client configuration, as text or QR code
peers_show() {
  local name="$1" format="${2:-}" file="$WG_PEER_DIR/$1.conf"
  [[ "$name" =~ $PEER_NAME_RE && -s "$file" ]] || die "No peer named '$name'" WireGuard
  case "$format" in
    --qr) qrencode -t ANSIUTF8 <"$file" ;;
    --svg) qrencode -t SVG -o - <"$file" ;;
    *) cat "$file" ;;
  esac
}

# JSON list: desired peers with their live state (handshake, traffic)
peers_list_json() {
  local dump="" name ip enabled source pub
  ip link show "$WG_IF" >/dev/null 2>&1 && dump=$(wg show "$WG_IF" dump | tail -n +2)
  {
    while IFS=$'\t' read -r name ip enabled source; do
      pub=""
      [[ "$name" =~ $PEER_NAME_RE && -s "$WG_PEER_DIR/$name.conf" ]] &&
        pub=$(awk -F' = ' '/^PrivateKey/ {print $2; exit}' "$WG_PEER_DIR/$name.conf" | wg pubkey 2>/dev/null || true)
      jq -n --arg n "$name" --arg ip "$ip" --arg en "$enabled" --arg s "$source" --arg pub "$pub" --arg dump "$dump" '
        ($dump | split("\n") | map(split("\t")) | map(select(.[0] == $pub and $pub != "")) | first) as $live
        | {name: $n, ip: $ip, enabled: ($en == "true"), source: $s, public_key: (if $pub == "" then null else $pub end),
           endpoint: ($live[2] // null | if . == "(none)" then null else . end),
           latest_handshake: ($live[4] // "0" | tonumber | if . == 0 then null else (todate) end),
           rx_bytes: ($live[5] // "0" | tonumber), tx_bytes: ($live[6] // "0" | tonumber)}'
    done < <(peers_desired)
  } | jq -s '.'
}
