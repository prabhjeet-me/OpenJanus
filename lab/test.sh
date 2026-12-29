#!/bin/bash
# End-to-end checks against the running lab (pnpm lab:up first). Safe to run
# again: everything it creates is removed at the end.
#
#   pnpm lab:test
set -uo pipefail
cd "$(dirname "$0")" || exit 1

HTTP=8880
HTTPS=8843
# Where the lab's published ports are: this machine, or the Docker host when run
# from a dev container. LAB_HOST overrides it.
if [[ -z "${LAB_HOST:-}" && -f /.dockerenv ]]; then
  LAB_HOST=$(getent ahostsv4 host.docker.internal | awk 'NR == 1 { print $1 }')
fi
LAB_HOST="${LAB_HOST:-127.0.0.1}"

# The dev container's Docker proxy drops output that arrives more than 0.5 s after
# stdin closes: there, `docker exec` and `docker compose exec` get a stdin that
# stays open until the command ends. Nothing here sends input to them.
if [[ -f /.dockerenv ]]; then
  docker() {
    local -a args=("$@")
    case "$1 ${2:-}" in
      exec\ *) args=(exec -i "${@:2}") ;;
      "compose exec") ;;
      *)
        command docker "$@"
        return
        ;;
    esac
    local fd holder status=0
    exec {fd}< <(exec sleep 600 2>/dev/null)
    holder=$!
    command docker "${args[@]}" <&"$fd" || status=$?
    kill "$holder" 2>/dev/null
    exec {fd}<&-
    return "$status"
  }
fi
ADMIN_USER=lab
ADMIN_PASSWORD=lab-password-123
API=https://admin.example.test/api

passed=0
failed=0
section() { printf '\n\033[1m%s\033[0m\n' "$1"; }
ok() {
  printf '  \033[32m✓\033[0m %s\n' "$1"
  passed=$((passed + 1))
}
bad() {
  printf '  \033[31m✗\033[0m %s\n' "$1"
  [[ -n "${2:-}" ]] && printf '      %s\n' "$2"
  failed=$((failed + 1))
}
# expect <description> <expected> <actual>
expect() {
  if [[ "$3" == "$2" ]]; then ok "$1"; else bad "$1" "expected '$2', got '$3'"; fi
}
# expect_match <description> <regex> <actual>
expect_match() {
  if [[ "$3" =~ $2 ]]; then ok "$1"; else bad "$1" "expected /$2/, got '${3:0:300}'"; fi
}
# wait_until <seconds> <command...>: retries until the command succeeds
wait_until() {
  local seconds="$1"
  shift
  for ((i = 0; i < seconds; i++)); do
    "$@" >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

oj() { docker exec openjanus-lab openjanus "$@" 2>/dev/null; }
in_oj() { docker exec openjanus-lab sh -c "$1"; }
client() { docker compose exec -T vpn-client "$@"; }

# From the Mac (not on the VPN): host path [curl args]
pub() {
  local host="$1" path="$2"
  shift 2
  curl -sk --max-time 10 --resolve "$host:$HTTPS:$LAB_HOST" "$@" "https://$host:$HTTPS$path"
}
pub_code() { pub "$1" "$2" -o /dev/null -w '%{http_code}' "${@:3}"; }
pub_header() { pub "$1" "$2" -o /dev/null -D - | tr -d '\r' | grep -i "^$3:" | head -1 | cut -d' ' -f2-; }

# From the VPN client (its DNS is 10.13.13.1)
vpn_code() { client curl -sk --max-time 10 -o /dev/null -w '%{http_code}' "$@"; }
# Admin API through the VPN, with a cookie jar and the CSRF header
api() { client curl -sk --max-time 60 -b /tmp/jar -c /tmp/jar -H 'X-OpenJanus: 1' -H 'Content-Type: application/json' "$@"; }
api_code() { api -o /dev/null -w '%{http_code}' "$@"; }

section "Start-up"
if wait_until 180 docker exec openjanus-lab openjanus health; then ok "container healthy"; else bad "container healthy" "$(docker exec openjanus-lab openjanus health 2>&1)"; fi
# Pebble sometimes issues short-lived (6-day) certificates: "expiring" counts as issued
three_valid() { oj certs list | jq -e '[.domains[] | select(.status == "valid" or .status == "expiring")] | length >= 3' >/dev/null; }
if wait_until 120 three_valid; then ok "certificates issued"; else bad "certificates issued" "$(oj certs list | jq -c '.domains')"; fi
expect "one certificate per domain" \
  "admin.example.test=admin.example.test app.example.test=app.example.test private.example.test=private.example.test" \
  "$(oj certs list | jq -r '[.domains[] | select(.source != "ui") | "\(.domain)=\(.certificate)"] | sort | join(" ")')"
expect "renewal scheduled once" "1" "$(in_oj 'crontab -l | grep -c "certs renew"')"

section "Public site (hand-written config)"
expect "proxied request" "200" "$(pub_code app.example.test /get)"
expect "Server header without version" "OpenJanus" "$(pub_header app.example.test /get server)"
expect "baseline header: nosniff" "nosniff" "$(pub_header app.example.test /get x-content-type-options)"
expect "HSTS without includeSubDomains / preload" "max-age=31536000" "$(pub_header app.example.test /get strict-transport-security)"
expect "no forced CSP on proxied apps" "" "$(pub_header app.example.test /get content-security-policy)"
expect "app redirect keeps status" "302" "$(pub_code app.example.test '/redirect-to?url=https%3A%2F%2Fexample.org%2Fdone&status_code=302')"
expect "app redirect keeps Location" "https://example.org/done" \
  "$(pub_header app.example.test '/redirect-to?url=https%3A%2F%2Fexample.org%2Fdone&status_code=302' location)"
expect "app 404 passes through" "404" "$(pub_code app.example.test /status/404)"
body=$(pub app.example.test /status/404)
if [[ "$body" != *"Missing Page"* ]]; then ok "app 404 body not replaced"; else bad "app 404 body not replaced"; fi
expect "app down: 502" "502" "$(pub_code app.example.test /down)"
expect_match "app down: OpenJanus 50x page" "Case Closed" "$(pub app.example.test /down)"
expect "error page styles reachable" "200" "$(pub_code app.example.test /_openjanus/css/index.css)"
expect "TCP stream (port 5001)" "200" "$(curl -s --max-time 10 -o /dev/null -w '%{http_code}' http://$LAB_HOST:5001/get)"

section "Port 80 and unknown hosts"
expect "HTTP redirects to HTTPS on the same host" "301 https://app.example.test/x?y=1" \
  "$(curl -s --max-time 5 -o /dev/null -w '%{http_code} %{redirect_url}' -H 'Host: app.example.test' "http://$LAB_HOST:$HTTP/x?y=1")"
expect "HEAD allowed on port 80" "301" "$(curl -s --max-time 5 -I -o /dev/null -w '%{http_code}' -H 'Host: app.example.test' "http://$LAB_HOST:$HTTP/")"
expect "POST refused on port 80" "405" "$(curl -s --max-time 5 -X POST -o /dev/null -w '%{http_code}' -H 'Host: app.example.test' "http://$LAB_HOST:$HTTP/")"
expect "unknown host: TLS handshake refused" "000" "$(pub_code unknown.example.test /)"

section "VPN"
handshake() { oj peers list | jq -e '.[] | select(.name == "laptop") | .latest_handshake != null' >/dev/null; }
if wait_until 150 handshake; then ok "peer laptop connected"; else bad "peer laptop connected"; fi
expect "VPN DNS answers served domains with 10.13.13.1" "10.13.13.1" "$(client dig +short private.example.test @10.13.13.1)"
expect "VPN DNS gives no IPv6 for them" "" "$(client dig +short AAAA private.example.test @10.13.13.1)"
# domain-needed: single-label names (container names) are never forwarded
expect_match "VPN DNS forwards other names" '^[0-9.]+$' "$(client dig +short example.com @10.13.13.1 | head -1)"
expect "VPN-only site from the internet: 403" "403" "$(pub_code private.example.test /get)"
expect "VPN-only site through the VPN: 200" "200" "$(vpn_code https://private.example.test/get)"
expect_match "app sees the VPN address" '10\.13\.13\.2' "$(client curl -sk --max-time 10 https://private.example.test/headers)"

section "Admin UI"
expect "admin UI from the internet: 403" "403" "$(pub_code admin.example.test /)"
expect "admin UI through the VPN: 200" "200" "$(vpn_code https://admin.example.test/)"
expect_match "admin CSP allows only own scripts" "script-src 'self';" \
  "$(client curl -sk --max-time 10 -D - -o /dev/null https://admin.example.test/ | tr -d '\r' | grep -i '^content-security-policy')"
client rm -f /tmp/jar
expect "write without the CSRF header: 403" "403" \
  "$(client curl -sk -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -d '{}' "$API/auth/login")"
expect "API needs a session" "401" "$(api_code "$API/status")"
# JSON bodies built by jq: a literal {a,b} inside "$(...)" is brace-expanded by bash
login_body=$(jq -nc --arg u "$ADMIN_USER" --arg p "$ADMIN_PASSWORD" '{username: $u, password: $p}')
if api "$API/auth/config" | jq -e '.setup_required' >/dev/null; then
  token=$(oj admin setup-token)
  setup_body=$(jq -nc --arg t "$token" --arg u "$ADMIN_USER" --arg p "$ADMIN_PASSWORD" '{token: $t, username: $u, password: $p}')
  expect "first admin created with the setup token" "201" "$(api_code -X POST -d "$setup_body" "$API/auth/setup")"
  expect "setup token works once" "400" "$(api_code -X POST -d "$setup_body" "$API/auth/setup")"
else
  expect "sign in" "200" "$(api_code -X POST -d "$login_body" "$API/auth/login")"
fi
expect "signed in as $ADMIN_USER" "$ADMIN_USER" "$(api "$API/auth/me" | jq -r '.name')"
expect "status through the API" "lab" "$(api "$API/status" | jq -r '.version')"
for i in 1 2 3 4 5; do api -o /dev/null -X POST -d '{"username":"nobody","password":"wrong"}' "$API/auth/login"; done
expect "repeated wrong passwords: 429" "429" "$(api_code -X POST -d '{"username":"nobody","password":"wrong"}' "$API/auth/login")"
expect_match "engine logs through the API" '"lines":\[' "$(api "$API/logs/openjanus?lines=5")"

section "2-step sign-in"
# Current TOTP code for a base32 secret (same algorithm as the API)
totp() {
  node -e 'const c=require("crypto"),A="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";let b=0,v=0,o=[];
    for(const ch of process.argv[1]){v=(v<<5)|A.indexOf(ch);b+=5;if(b>=8){o.push((v>>>(b-8))&255);b-=8}}
    const m=Buffer.alloc(8);m.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
    const h=c.createHmac("sha1",Buffer.from(o)).update(m).digest(),f=h[h.length-1]&15;
    console.log(String((h.readUInt32BE(f)&0x7fffffff)%1e6).padStart(6,"0"))' "$1"
}
api2() { client curl -sk --max-time 60 -b /tmp/jar2 -c /tmp/jar2 -H 'X-OpenJanus: 1' -H 'Content-Type: application/json' "$@"; }
for id in $(api "$API/admins" | jq -r '.[] | select(.username == "lab2fa") | .id'); do api -o /dev/null -X DELETE "$API/admins/$id"; done
second=$(jq -nc '{username: "lab2fa", password: "second-password-123"}')
expect "second admin added" "201" "$(api_code -X POST -d "$second" "$API/admins")"
client rm -f /tmp/jar2
api2 -o /dev/null -X POST -d "$second" "$API/auth/login"
secret=$(api2 -X POST "$API/account/2fa/setup" | jq -r '.secret')
expect "authenticator confirmed with a code" "204" \
  "$(api2 -o /dev/null -w '%{http_code}' -X POST -d "$(jq -nc --arg c "$(totp "$secret")" '{code: $c}')" "$API/account/2fa/enable")"
client rm -f /tmp/jar2
expect "password alone asks for the code" "true" "$(api2 -X POST -d "$second" "$API/auth/login" | jq -r '.totp_required')"
expect "wrong code refused" "401" \
  "$(api2 -o /dev/null -w '%{http_code}' -X POST -d "$(jq -c '. + {code: "000000"}' <<<"$second")" "$API/auth/login")"
# A fresh time step: the code used to confirm the authenticator was accepted already
sleep $((31 - $(date +%s) % 30))
with_code=$(jq -c --arg c "$(totp "$secret")" '. + {code: $c}' <<<"$second")
expect "password + code signs in" "200" "$(api2 -o /dev/null -w '%{http_code}' -X POST -d "$with_code" "$API/auth/login")"
expect "the same code can't be replayed" "401" "$(api2 -o /dev/null -w '%{http_code}' -X POST -d "$with_code" "$API/auth/login")"
second_id=$(api "$API/admins" | jq -r '.[] | select(.username == "lab2fa") | .id')
expect "admin removed" "204" "$(api_code -X DELETE "$API/admins/$second_id")"
expect "removed admin's session ends" "" "$(api2 "$API/auth/me" | jq -r '.name? // empty')"

section "Single sign-on (lab Keycloak)"
# sso_login <user>: the browser flow with curl from the VPN client: OpenJanus ->
# Keycloak login form -> callback. Prints the callback's redirect ("/" = signed in).
sso_login() {
  local user="$1" auth html action callback
  client rm -f /tmp/jar3
  auth=$(client curl -sk -b /tmp/jar3 -c /tmp/jar3 -o /dev/null -w '%{redirect_url}' "$API/auth/oidc/start")
  html=$(client curl -s -b /tmp/jar3 -c /tmp/jar3 "$auth")
  action=$(grep -o 'id="kc-form-login"[^>]*action="[^"]*"' <<<"$html" | sed -E 's/.*action="([^"]*)".*/\1/; s/&amp;/\&/g')
  callback=$(client curl -s -b /tmp/jar3 -c /tmp/jar3 -o /dev/null -w '%{redirect_url}' \
    --data-urlencode "username=$user" --data-urlencode "password=$user" "$action")
  client curl -sk -b /tmp/jar3 -c /tmp/jar3 -o /dev/null -w '%{redirect_url}' "$callback"
}
sso_ready() { client curl -s -o /dev/null -f http://keycloak.lab.test:8080/realms/development/.well-known/openid-configuration; }
wait_until 120 sso_ready
expect "SSO offered on the sign-in page" "true Lab Keycloak" "$(api "$API/auth/config" | jq -r '"\(.oidc.enabled) \(.oidc.name)"')"
expect "user with ADMIN_OIDC_ROLE signs in" "https://admin.example.test/" "$(sso_login sso.admin)"
expect "SSO session works" "sso.admin@example.test oidc" \
  "$(client curl -sk -b /tmp/jar3 "$API/auth/me" | jq -r '"\(.name) \(.kind)"')"
expect_match "user without the role is refused" '/login\?error=.*not%20allowed' "$(sso_login sso.user)"
expect "refused user gets no session" "" "$(client curl -sk -b /tmp/jar3 "$API/auth/me" | jq -r '.name? // empty')"

section "Sites from the admin UI"
# Leftovers from an interrupted run
for id in $(api "$API/sites" | jq -r '.sites[] | select(.domain == "ui.example.test" or .domain == "go.example.test") | .id'); do
  api -o /dev/null -X DELETE "$API/sites/$id"
done
api -o /dev/null -X DELETE "$API/peers/phone"
expect "config injection refused by the API" "400" \
  "$(api_code -X POST -d '{"type":"proxy","domain":"evil.example.test","upstream":"http://x;return 200 hacked","access":"public"}' "$API/sites")"
expect "CB_DOMAINS domain refused" "409" \
  "$(api_code -X POST -d '{"type":"proxy","domain":"app.example.test","upstream":"http://httpbin:8080","access":"public"}' "$API/sites")"
site=$(api -X POST -d '{"type":"proxy","domain":"ui.example.test","upstream":"http://httpbin:8080","access":"public","websocket":true}' "$API/sites")
site_id=$(jq -r '.id' <<<"$site")
expect_match "proxy site created" '^(pending|applied)$' "$(jq -r '.state' <<<"$site")"
site_live() { api "$API/sites" | jq -e --arg id "$site_id" '.sites[] | select(.id == $id and .state == "applied")' >/dev/null; }
if wait_until 90 site_live; then ok "proxy site live after its certificate"; else bad "proxy site live after its certificate" "$(api "$API/sites" | jq -c '.sites')"; fi
expect "proxy site serves" "200" "$(pub_code ui.example.test /get)"
expect "its domain is in the VPN DNS" "10.13.13.1" "$(client dig +short ui.example.test @10.13.13.1)"
redirect=$(api -X POST -d '{"type":"redirect","domain":"go.example.test","redirect_to":"https://example.org","redirect_code":308,"access":"vpn"}' "$API/sites")
redirect_id=$(jq -r '.id' <<<"$redirect")
redirect_live() { api "$API/sites" | jq -e --arg id "$redirect_id" '.sites[] | select(.id == $id and .state == "applied")' >/dev/null; }
wait_until 90 redirect_live
expect "VPN-only redirect from the internet: 403" "403" "$(pub_code go.example.test /a)"
expect "VPN-only redirect through the VPN keeps the path" "308 https://example.org/a?b=1" \
  "$(client curl -sk --max-time 10 -o /dev/null -w '%{http_code} %{redirect_url}' 'https://go.example.test/a?b=1')"
# A public route on a VPN-only site: the route skips the VPN rule, the rest stays VPN-only
api -o /dev/null -X PUT -d '{"type":"proxy","domain":"ui.example.test","upstream":"http://httpbin:8080","access":"vpn","routes":[{"path":"/anything/","upstream":"http://httpbin:8080","public":true}]}' "$API/sites/$site_id"
site_vpn_only() { [ "$(pub_code ui.example.test /get)" = 403 ]; }
wait_until 60 site_vpn_only
expect "VPN-only proxy from the internet: 403" "403" "$(pub_code ui.example.test /get)"
expect "its public route from the internet: 200" "200" "$(pub_code ui.example.test /anything/x)"
expect "VPN-only proxy through the VPN: 200" "200" "$(vpn_code https://ui.example.test/get)"
expect "route public flag must be a boolean" "400" \
  "$(api_code -X POST -d '{"type":"proxy","domain":"bad.example.test","upstream":"http://httpbin:8080","access":"vpn","routes":[{"path":"/x/","upstream":"http://httpbin:8080","public":"yes"}]}' "$API/sites")"
# The engine validates again: a tampered sites.json can't inject nginx syntax
docker exec -u openjanus openjanus-lab sh -c 'f=/var/lib/openjanus/state/sites.json; jq ". + [{id:\"evil000\",type:\"proxy\",domain:\"evil.example.test\",upstream:\"http://x\\\"; } server { listen 9999\",access:\"public\"}]" $f > $f.t && mv $f.t $f'
oj reload >/dev/null
expect "engine rejects a tampered site" "evil000" "$(oj status | jq -r '.sites.errors[0].id')"
expect "tampered site not rendered" "0" "$(in_oj 'ls /etc/nginx/conf.d | grep -c evil000')"
docker exec -u openjanus openjanus-lab sh -c 'f=/var/lib/openjanus/state/sites.json; jq "map(select(.id != \"evil000\"))" $f > $f.t && mv $f.t $f'
expect "site deleted" "204" "$(api_code -X DELETE "$API/sites/$site_id")"
api -o /dev/null -X DELETE "$API/sites/$redirect_id"
expect "deleted site stops serving" "000" "$(pub_code ui.example.test /get)"

section "Peers from the admin UI"
peer=$(api -X POST -d '{"name":"phone"}' "$API/peers")
expect "peer gets the next free address" "10.13.13.3" "$(jq -r '.ip' <<<"$peer")"
expect_match "peer config has its key and the VPN DNS" 'PrivateKey = .*DNS = 10\.13\.13\.1' "$(api "$API/peers/phone/config" | jq -r '.conf' | tr '\n' ' ')"
expect "peer active in WireGuard" "2" "$(in_oj 'wg show wg0 peers | wc -l' | tr -d ' ')"
expect "WG_PEERS peer is read-only" "409" "$(api_code -X PATCH -d '{"enabled":false}' "$API/peers/laptop")"
expect "peer revoked" "204" "$(api_code -X DELETE "$API/peers/phone")"
expect "revoked peer removed from WireGuard" "1" "$(in_oj 'wg show wg0 peers | wc -l' | tr -d ' ')"
expect "revoked peer keys deleted" "0" "$(in_oj 'ls /etc/wireguard/peers | grep -c phone')"
expect_match "changes are audited" 'peer.revoked.*site.deleted|site.deleted.*peer.revoked' "$(api "$API/audit?limit=20" | jq -r '.[].action' | tr '\n' ' ')"


section "Site options"
for id in $(api "$API/sites" | jq -r '.sites[] | select(.domain == "opt.example.test" or .domain == "static.example.test") | .id'); do
  api -o /dev/null -X DELETE "$API/sites/$id"
done
opt=$(jq -nc '{type: "proxy", domain: "opt.example.test", aliases: ["www-opt.example.test"], upstream: "http://httpbin:8080", access: "public",
  deny: ["10.13.13.2"],
  headers: [{name: "X-Lab", value: "yes"}, {name: "Content-Security-Policy", value: "default-src '"'"'self'"'"'; img-src * data:"}],
  hide_headers: ["X-Debug-*"], request_headers: [{name: "X-Tenant", value: "acme"}],
  routes: [{path: "/api/", upstream: "http://httpbin:8080", strip_path: true}],
  rate_limit: 50, timeout: 30, basic_auth: {users: [{username: "lab", password: "lab-site-password"}]}}')
expect_match "preview shows the nginx config" 'more_set_headers "X-Lab: yes"' "$(api -X POST -d "$opt" "$API/sites/preview" | jq -r '.conf')"
expect "header value with a quote refused" "400" \
  "$(api_code -X POST -d "$(jq -c '.headers = [{name: "X-Evil", value: "a\"; lua_code"}]' <<<"$opt")" "$API/sites")"
expect "reserved header refused" "400" "$(api_code -X POST -d "$(jq -c '.headers = [{name: "Content-Length", value: "1"}]' <<<"$opt")" "$API/sites")"
opt_id=$(api -X POST -d "$opt" "$API/sites" | jq -r '.id')
expect "password hashes never returned" "null" "$(api "$API/sites" | jq -r --arg id "$opt_id" '.sites[] | select(.id == $id) | .basic_auth.users[0].hash')"
opt_live() { api "$API/sites" | jq -e --arg id "$opt_id" '.sites[] | select(.id == $id and .state == "applied")' >/dev/null; }
if wait_until 120 opt_live; then ok "site with options live (domain + alias certificates)"; else bad "site with options live" "$(api "$API/sites" | jq -c '.sites[] | {domain, state, error}')"; fi
basic() { pub opt.example.test "$1" -u lab:lab-site-password "${@:2}"; }
expect "basic auth: no password 401" "401" "$(pub_code opt.example.test /get)"
expect "basic auth: wrong password 401" "401" "$(pub_code opt.example.test /get -u lab:wrong-password)"
expect "basic auth: right password 200" "200" "$(basic /get -o /dev/null -w '%{http_code}')"
expect "response header added" "yes" "$(basic /get -o /dev/null -D - | tr -d '\r' | grep -i '^x-lab:' | cut -d' ' -f2)"
expect "app header removed" "0" "$(basic '/response-headers?X-Debug-Id=1' -o /dev/null -D - | grep -ci '^x-debug-id:')"
expect "request header sent to the app" "acme" "$(basic /headers | jq -r '.headers["X-Tenant"][0]')"
expect "route strips its path" "200" "$(basic /api/get -o /dev/null -w '%{http_code}')"
expect "alias redirects to the domain" "301 https://opt.example.test/x" "$(pub www-opt.example.test /x -o /dev/null -w '%{http_code} %{redirect_url}')"
expect "blocked IP (the VPN client) gets 403" "403" "$(vpn_code -u lab:lab-site-password https://opt.example.test/get)"
expect_match "site config viewable" 'auth_basic_user_file /var/lib/openjanus/htpasswd/' "$(api "$API/sites/$opt_id/config" | jq -r '.conf')"
expect_match "password file holds a SHA-512 hash" '^lab:\$6\$' "$(in_oj "cat /var/lib/openjanus/htpasswd/$opt_id")"
# Editing without a password keeps the hash
api -o /dev/null -X PUT -d "$(jq -c '.basic_auth.users[0] |= del(.password)' <<<"$opt")" "$API/sites/$opt_id"
expect "edit without a password keeps it" "200" "$(basic /get -o /dev/null -w '%{http_code}')"
static=$(api -X POST -d '{"type":"static","domain":"static.example.test","root":"demo","access":"public","spa":true}' "$API/sites")
static_id=$(jq -r '.id' <<<"$static")
static_live() { api "$API/sites" | jq -e --arg id "$static_id" '.sites[] | select(.id == $id and .state == "applied")' >/dev/null; }
wait_until 90 static_live
expect_match "static site serves its folder" 'OpenJanus lab static site' "$(pub static.example.test /)"
expect_match "single-page app fallback" 'OpenJanus lab static site' "$(pub static.example.test /some/route)"
api -o /dev/null -X DELETE "$API/sites/$opt_id"
api -o /dev/null -X DELETE "$API/sites/$static_id"
expect "password file removed with the site" "missing" "$(in_oj "test -e /var/lib/openjanus/htpasswd/$opt_id && echo present || echo missing")"

section "Settings"
expect "environment value is locked" "env true" "$(api "$API/settings" | jq -r '.settings[] | select(.name == "CB_EMAIL") | "\(.source) \(.locked)"')"
expect "locked value can't be changed" "400" "$(api_code -X PUT -d '{"values":{"CB_EMAIL":"other@example.test"}}' "$API/settings")"
expect "invalid cron pattern refused" "400" "$(api_code -X PUT -d "$(jq -nc '{values: {CB_CRON_PATTERN: "* * * * *\n* * * * * id"}}')" "$API/settings")"
settings=$(jq -nc '{values: {NGINX_RATE_LIMIT: "45", NGINX_GZIP: "false", CB_CRON_PATTERN: "15 2 * * *", VPN_ROUTES: "172.16.0.0/12", VPN_KEEPALIVE: "15"}}')
expect "settings saved" "200" "$(api_code -X PUT -d "$settings" "$API/settings")"
expect_match "nginx rate limit applied" 'rate=45r/s' "$(in_oj 'cat /etc/nginx/conf.d/_openjanus-http.conf')"
expect_match "gzip off applied" 'gzip off;' "$(in_oj 'cat /etc/nginx/conf.d/_openjanus-http.conf')"
expect "renewal schedule applied" "1" "$(in_oj 'crontab -l | grep -c "^15 2 \* \* \* /usr/local/bin/openjanus certs renew"')"
expect_match "VPN routes in client configs" 'AllowedIPs = 10.13.13.0/24, 172.16.0.0/12' "$(in_oj 'cat /etc/wireguard/peers/laptop.conf')"
expect_match "keepalive in client configs" 'PersistentKeepalive = 15' "$(in_oj 'cat /etc/wireguard/peers/laptop.conf')"
expect "VPN routes NAT rule" "1" "$(in_oj 'iptables -t nat -S POSTROUTING | grep -c "10.13.13.0/24 ! -o wg0 -j MASQUERADE"')"
# A tampered settings.json (written by the unprivileged API user) is checked by the engine
docker exec -u openjanus openjanus-lab sh -c 'jq -n "{CB_CRON_PATTERN: \"* * * * * id #\", NGINX_RATE_LIMIT: \"1r/s; lua\"}" > /var/lib/openjanus/state/settings.json'
oj apply >/dev/null 2>&1
expect "engine ignores tampered settings" "0 0" \
  "$(in_oj 'crontab -l | grep -c " id"; grep -c lua /etc/nginx/conf.d/_openjanus-http.conf' | tr '\n' ' ' | xargs)"
expect "settings reset" "200" "$(api_code -X PUT -d '{"values":{}}' "$API/settings")"
expect "defaults back" "30 0" "$(in_oj 'grep -o "rate=[0-9]*" /etc/nginx/conf.d/_openjanus-http.conf | cut -d= -f2; iptables -t nat -S POSTROUTING | grep -c MASQUERADE' | tr '\n' ' ' | xargs)"

section "Certificate actions"
expect_match "certificate details" 'Pebble' "$(api "$API/certificates/app.example.test" | jq -r '.issuer')"
expect "certificate key type" "id-ecPublicKey" "$(api "$API/certificates/app.example.test" | jq -r '.key.algorithm')"
api -o /dev/null -X DELETE "$API/certificates/domains/extra.example.test"
expect "extra domain added" "extra" "$(api -X POST -d '{"domain":"extra.example.test"}' "$API/certificates/domains" | jq -r '.domains[] | select(.domain == "extra.example.test") | .source')"
extra_issued() { oj certs list | jq -e '.certificates[] | select(.name == "extra.example.test")' >/dev/null; }
if wait_until 90 extra_issued; then ok "extra domain certificate issued"; else bad "extra domain certificate issued"; fi
expect "extra domain removed" "204" "$(api_code -X DELETE "$API/certificates/domains/extra.example.test")"
expect "certificate revoked at the CA" "204" "$(api_code -X POST "$API/certificates/extra.example.test/revoke")"
expect "revoked certificate deleted" "0" "$(oj certs list | jq '[.certificates[] | select(.name == "extra.example.test")] | length')"

section "Raw nginx files"
raw_ok=$(jq -nc '{content: "server {\n  listen 5002;\n  proxy_pass httpbin:8080;\n}\n"}')
expect "raw stream file live" "true" "$(api -X PUT -d "$raw_ok" "$API/raw/stream/lab-raw" | jq -r '.applied')"
expect "raw file serves" "200" "$(in_oj 'curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:5002/get')"
raw_bad=$(jq -nc '{content: "server {\n  not_a_directive on;\n}\n"}')
expect_match "broken raw file skipped with nginx's reason" 'unknown directive' "$(api -X PUT -d "$raw_bad" "$API/raw/conf/lab-bad" | jq -r '.error')"
expect "other sites keep working" "200" "$(pub_code app.example.test /get)"
expect "raw name checked" "400" "$(api_code -X PUT -d "$raw_ok" "$API/raw/conf/..%2Fetc")"
api -o /dev/null -X DELETE "$API/raw/conf/lab-bad"
expect "raw file deleted" "204" "$(api_code -X DELETE "$API/raw/stream/lab-raw")"

section "VPN keys and system"
api -o /dev/null -X DELETE "$API/peers/tablet"
old_key=$(api -X POST -d '{"name":"tablet","note":"lab tablet"}' "$API/peers" | jq -r '.public_key')
expect "peer note kept" "lab tablet" "$(api "$API/peers" | jq -r '.peers[] | select(.name == "tablet") | .note')"
expect_match "peer keys rotated" '^[A-Za-z0-9+/=]{44}$' "$(api -X POST "$API/peers/tablet/rotate" | jq -r --arg old "$old_key" 'select(.public_key != $old) | .public_key')"
api -o /dev/null -X DELETE "$API/peers/tablet"
expect_match "versions" '^1\.' "$(api "$API/system" | jq -r '.versions.openresty')"
expect "nginx test through the API" "true" "$(api -X POST "$API/system/nginx/test" | jq -r '.ok')"
expect_match "full nginx config through the API" '# configuration file' "$(api "$API/system/nginx/config" | jq -r '.config' | head -3)"
section "Certificate account recovery"
# Pebble forgets accounts when it restarts, like a CA that deactivated ours:
# the engine must register again instead of failing every request
in_oj 'f=$(ls -d /etc/letsencrypt/accounts/pebble:14000/dir/* 2>/dev/null | head -1); [ -n "$f" ] && sed -i "s#my-account/[^\"]*#my-account/gone#" "$f/regr.json"'
# reissue contacts the CA even though the certificate is valid (ensure would keep it)
expect "certificate reissued after the CA forgot the account" "0" "$(oj certs reissue app.example.test >/dev/null 2>&1; echo $?)"
expect "broken account replaced" "0" "$(in_oj 'grep -rl my-account/gone /etc/letsencrypt/accounts | wc -l' | tr -d ' ')"

section "Upgrade from 1.x"
# 1.x issued one certificate for all CB_DOMAINs; 2.0 keeps using it for every name it covers
in_oj 'certbot certonly --webroot -w /var/www/certbot --cert-name legacy -d legacy-a.example.test -d legacy-b.example.test \
  --email lab@example.test --agree-tos -n --no-eff-email --server https://pebble:14000/dir >/dev/null 2>&1'
oj apply >/dev/null
expect "shared certificate linked for its first domain" "/etc/letsencrypt/live/legacy" "$(in_oj 'readlink /var/lib/openjanus/certs/legacy-a.example.test')"
expect "shared certificate linked for its other domains" "/etc/letsencrypt/live/legacy" "$(in_oj 'readlink /var/lib/openjanus/certs/legacy-b.example.test')"
in_oj 'certbot delete --cert-name legacy -n >/dev/null 2>&1'
oj apply >/dev/null
expect "links removed with the certificate" "missing" "$(in_oj 'test -e /var/lib/openjanus/certs/legacy-b.example.test && echo present || echo missing')"

section "Hand-written config errors"
printf 'server {\n  listen 443 ssl;\n  server_name broken.example.test;\n  this_is_not_a_directive on;\n}\n' >configs/conf/zz-broken.conf
oj reload >/dev/null
expect "broken file skipped" "false" "$(oj status | jq -r '.nginx.files[] | select(.file == "conf/zz-broken.conf") | .applied')"
expect "other sites keep working" "200" "$(pub_code app.example.test /get)"
rm -f configs/conf/zz-broken.conf
oj reload >/dev/null
expect "removed file is gone from nginx" "0" "$(in_oj 'ls /etc/nginx/conf.d | grep -c zz-broken')"

section "Restart"
docker restart openjanus-lab >/dev/null
if wait_until 120 docker exec openjanus-lab openjanus health; then ok "healthy after restart"; else bad "healthy after restart"; fi
expect "renewal still scheduled once" "1" "$(in_oj 'crontab -l | grep -c "certs renew"')"
expect "sites still served" "200" "$(pub_code app.example.test /get)"
# WireGuard clients retry the handshake on their own (up to ~2 minutes)
vpn_back() { [[ "$(vpn_code https://admin.example.test/)" == 200 ]]; }
if wait_until 150 vpn_back; then ok "VPN reconnects after restart"; else bad "VPN reconnects after restart"; fi
client rm -f /tmp/jar
expect "admin account kept" "200" "$(api_code -X POST -d "$login_body" "$API/auth/login")"

printf '\n\033[1m%d passed, %d failed\033[0m\n' "$passed" "$failed"
((failed == 0))
