# Renders one admin UI site (state/sites.json entry) into nginx configuration.
# Every value is checked against a strict pattern first: the admin UI is not
# trusted to write raw nginx syntax (the nginx master runs as root). Values
# that end up inside quotes can't contain quotes, backslashes or `$`.
#
# Input: one site object.
# Output: {id, kind: "conf"|"stream", conf, htpasswd} or {id, error}.

def presets: "/usr/local/openjanus/presets";
def certs: "/var/lib/openjanus/certs";
def htpasswd_dir: "/var/lib/openjanus/htpasswd";
def www: "/srv/www";

def check(cond; msg): if cond then . else error(msg) end;
def matches(re): type == "string" and test(re);
def list(f): (f // []) | if type == "array" then . else error("expected a list") end;
def bool(f): (f // false) == true;

def domain_re: "^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z][a-z0-9-]{0,62}$";
# scheme://host[:port], no path (the request path is passed through as is)
def upstream_re: "^https?://[A-Za-z0-9]([A-Za-z0-9.-]{0,252})(:[0-9]{1,5})?$";
def redirect_re: "^https?://[A-Za-z0-9]([A-Za-z0-9.-]{0,252})(:[0-9]{1,5})?(/[A-Za-z0-9._~/%&=+-]*)?$";
def hostport_re: "^[A-Za-z0-9]([A-Za-z0-9.-]{0,252}):[0-9]{1,5}$";
def cidr_re: "^([0-9]{1,3}(\\.[0-9]{1,3}){3}|[0-9a-fA-F:]{2,39})(/[0-9]{1,3})?$";
def size_re: "^[0-9]{1,5}[kmgKMG]?$";
def header_name_re: "^[A-Za-z0-9][A-Za-z0-9-]{0,63}$";
# Printable ASCII without " \ $ (the value is written inside double quotes)
def header_value_re: "^[ !#%-\\[\\]-~]{1,2048}$";
def path_re: "^/[A-Za-z0-9._~/-]{0,200}$";
def folder_re: "^[a-z0-9][a-z0-9._-]{0,63}$";
def user_re: "^[A-Za-z0-9._-]{1,64}$";
# SHA-512 crypt (openjanus passwd)
def hash_re: "^\\$6\\$(rounds=[0-9]{4,9}\\$)?[A-Za-z0-9./]{1,16}\\$[A-Za-z0-9./]{86}$";

# Headers nginx manages itself: setting them would break responses or allow
# request smuggling
def reserved_headers: ["content-length", "transfer-encoding", "connection", "upgrade", "keep-alive", "te", "trailer"];

def port_ok: (. | tonumber) as $p | $p >= 1 and $p <= 65535;

def header_list_ok(f; what):
  check(list(f) | length <= 50; "\(what): at most 50 headers")
  | check(list(f) | all(.name | matches(header_name_re)); "\(what): names are letters, digits and -")
  | check(list(f) | all(.name | ascii_downcase | IN(reserved_headers[]) | not); "\(what): \(reserved_headers | join(", ")) can't be set")
  | check(list(f) | all(.value | matches(header_value_re)); "\(what): values are printable text without \" \\ or $")
  | check(list(f) | map(.name | ascii_downcase) | length == (unique | length); "\(what): each name once");

def validate_web:
  check(.domain | matches(domain_re); "invalid domain")
  | check(list(.aliases) | length <= 20 and all(matches(domain_re)); "aliases must be domains (up to 20)")
  | .domain as $d | check(list(.aliases) | all(. != $d) and length == (unique | length); "aliases: each once, not the domain itself")
  | header_list_ok(.headers; "response headers")
  | check(list(.hide_headers) | length <= 50 and all(matches("^[A-Za-z0-9][A-Za-z0-9-]{0,63}\\*?$")); "hidden headers: names (a trailing * matches a prefix)")
  | check(.rate_limit == null or (.rate_limit | type == "number" and . >= 0 and . <= 100000 and floor == .); "rate_limit: 0 (off) to 100000 requests/s")
  | check(.basic_auth == null or (list(.basic_auth.users) | length >= 1 and length <= 50); "basic auth needs 1 to 50 users")
  | check(.basic_auth == null or (list(.basic_auth.users) | all((.username | matches(user_re)) and (.hash | matches(hash_re)))); "basic auth: invalid user or password hash")
  | check((bool(.intercept_errors) | not) or .error_pages != false; "intercepting app errors needs the error pages");

def validate:
  check(.id | matches("^[a-z0-9]{6,32}$"); "invalid id")
  | check(.type | IN("proxy", "redirect", "static", "stream"); "type must be proxy, redirect, static or stream")
  | check((.access // "public") | IN("public", "vpn", "allowlist"); "access must be public, vpn or allowlist")
  | check(list(.allow) | all(matches(cidr_re)); "allowlist entries must be IPs or CIDR ranges")
  | check((.access != "allowlist") or (list(.allow) | length > 0); "allowlist needs at least one IP or range")
  | check(list(.deny) | length <= 100 and all(matches(cidr_re)); "blocked entries must be IPs or CIDR ranges")
  | if .type == "stream" then
      check(.listen_port | tostring | test("^[0-9]{1,5}$") and port_ok; "listen_port must be 1-65535")
      | check(.listen_port | tonumber | IN(80, 443, 51820) | not; "ports 80, 443 and 51820 are used by OpenJanus")
      | check((.protocol // "tcp") | IN("tcp", "udp"); "protocol must be tcp or udp")
      | check(.upstream | matches(hostport_re); "upstream must be host:port")
    else
      validate_web
      | if .type == "proxy" then
          check(.upstream | matches(upstream_re); "upstream must be http(s)://host[:port] without a path")
          | check((.max_body_size // "10m") | matches(size_re); "max_body_size must look like 10m")
          | check(.timeout == null or (.timeout | type == "number" and . >= 1 and . <= 86400 and floor == .); "timeout: 1 to 86400 seconds")
          | header_list_ok(.request_headers; "request headers")
          | check(list(.routes) | length <= 50; "at most 50 routes")
          | check(list(.routes) | all((.path | matches(path_re)) and .path != "/" and (.upstream | matches(upstream_re)));
              "routes: a path like /api and an upstream http(s)://host[:port]")
          | check(list(.routes) | map(.path) | length == (unique | length); "routes: each path once")
          | check(list(.routes) | all(.public == null or (.public | type == "boolean")); "routes: public must be true or false")
        elif .type == "static" then
          check(.root | matches(folder_re); "folder must be a folder name under /srv/www")
        else
          check(.redirect_to | matches(redirect_re); "redirect_to must be an http(s) URL without $ or quotes")
          | check((.redirect_code // 301) | IN(301, 302, 307, 308); "redirect_code must be 301, 302, 307 or 308")
        end
    end;

def q: "\"" + . + "\"";

# Who may reach a location / stream server: blocked IPs, VPN / allowlist, password
def guard_lines(indent):
  (list(.deny) | map("deny \(.);"))
  + if .access == "vpn" then
      if .type == "stream" then ["allow 10.13.13.0/24;", "deny all;"]
      else ["include \(presets)/vpn_only.conf;"] end
    elif .access == "allowlist" then
      (list(.allow) | map("allow \(.);")) + ["deny all;"]
    else [] end
  + if .basic_auth != null and .type != "stream" then ["auth_basic \"Restricted\";", "auth_basic_user_file \(htpasswd_dir)/\(.id);"] else [] end
  | map(indent + .);

# Request headers to the app: the proxy.conf defaults, then the site's own
# (same name replaces the default; inline because nginx would send a header
# set twice)
def proxy_header_lines($site):
  [
    ["Host", (if bool($site.upstream_host) then "$proxy_host" else "$host" end)],
    ["X-Real-IP", "$remote_addr"],
    ["X-Forwarded-For", "$proxy_add_x_forwarded_for"],
    ["X-Forwarded-Proto", "$scheme"],
    ["X-Forwarded-Host", "$host"],
    ["X-Forwarded-Port", "$server_port"],
    ["Upgrade", "$http_upgrade"],
    ["Connection", "$connection_upgrade"]
  ] as $defaults
  | (list($site.request_headers) | map({key: (.name | ascii_downcase), value: [.name, (.value | q)]}) | from_entries) as $own
  | ["proxy_http_version 1.1;"]
    + ($defaults | map(select(.[0] | ascii_downcase | in($own) | not) | "proxy_set_header \(.[0]) \(.[1]);"))
    + ($own | to_entries | map("proxy_set_header \(.value[0]) \(.value[1]);"));

# One proxied location: `/` or a route ({path, upstream, strip_path, websocket,
# public}). A public route skips the site's VPN / allowlist rule only: blocked
# IPs and the password still apply.
def proxy_location($site; $path; $upstream; $strip; $ws; $public; $n):
  ["  location \(if $path == "/" then "/" else "^~ \($path)" end) {"]
  + ($site | if $public then .access = "public" else . end | guard_lines("    "))
  # A variable makes nginx resolve the upstream per request, so a stopped app
  # gives a 502 instead of stopping nginx from starting. Set before the rewrite:
  # "rewrite ... break" skips every rewrite-module directive after it (set too).
  + ["    set $oj_upstream\($n) \"\($upstream)\";"]
  + (if $strip then
       # Only letters, digits and . _ ~ / - are allowed in paths: escape the dot
       ["    rewrite ^\($path | rtrimstr("/") | gsub("\\."; "\\."))/?(.*)$ /$1 break;"]
     else [] end)
  + (proxy_header_lines($site) | map("    " + .))
  + ["    proxy_pass $oj_upstream\($n);"]
  + (if ($upstream | startswith("https://")) then ["    proxy_ssl_server_name on;"] else [] end)
  + (if $site.timeout != null then ["    proxy_read_timeout \($site.timeout)s;", "    proxy_send_timeout \($site.timeout)s;"]
     elif $ws then ["    proxy_read_timeout 1h;", "    proxy_send_timeout 1h;"]
     else [] end)
  + (if bool($site.intercept_errors) then ["    include \(presets)/intercept_5xx.conf;"] else [] end)
  + ["  }"];

# Per-site rate limit zone (http level, before the server block)
def zone_lines:
  if (.rate_limit // 0) > 0 then
    ["limit_req_zone $binary_remote_addr zone=oj_\(.id):10m rate=\(.rate_limit)r/s;", ""]
  else [] end;

def https_head($name):
  [
    "server {",
    "  listen 443 ssl;",
    "  http2 on;",
    "  server_name \($name);",
    "",
    "  ssl_certificate \(certs)/\($name)/fullchain.pem;",
    "  ssl_certificate_key \(certs)/\($name)/privkey.pem;",
    ""
  ];

def https_server(body):
  zone_lines
  + https_head(.domain)
  + (if .rate_limit == null then ["  include \(presets)/rate_limit.conf;"]
     elif .rate_limit > 0 then ["  limit_req zone=oj_\(.id) burst=\(.rate_limit * 2) nodelay;"]
     else [] end)
  + (if .error_pages != false then ["  include \(presets)/error_pages.conf;"] else [] end)
  + (if bool(.strict_headers) then ["  include \(presets)/security_headers.conf;"] else [] end)
  + (if bool(.hsts_preload) then ["  include \(presets)/hsts_preload.conf;"] else [] end)
  + (if bool(.no_cache) then ["  include \(presets)/no_cache.conf;"] else [] end)
  # After the presets, so the site's own values win
  + (list(.headers) | map("  more_set_headers \("\(.name): \(.value)" | q);"))
  + (list(.hide_headers) | map("  more_clear_headers \(q);"))
  + [""] + body + ["}"]
  # Aliases (www.example.com...) redirect to the domain
  + (.domain as $d | list(.aliases) | map([""] + https_head(.) + ["  include \(presets)/rate_limit.conf;", "  return 301 https://\($d)$request_uri;", "}"]) | add // []);

def render_proxy:
  . as $site
  | https_server(
      ["  client_max_body_size \(.max_body_size // "10m");", ""]
      + proxy_location($site; "/"; .upstream; false; bool(.websocket); false; "")
      + (list(.routes) | to_entries | map([""] + proxy_location($site; .value.path; .value.upstream; bool(.value.strip_path); bool(.value.websocket); bool(.value.public); "_\(.key)")) | add // [])
    );

def render_static:
  https_server(
    ["  root \(www)/\(.root);", "  index index.html;", "", "  location / {"]
    + guard_lines("    ")
    + (if bool(.autoindex) then ["    autoindex on;"] else [] end)
    # Single-page apps: unknown paths load index.html (the app routes them)
    + ["    try_files $uri $uri/ \(if bool(.spa) then "/index.html" else "=404" end);", "  }"]
  );

def render_redirect:
  (if .preserve_path != false then (.redirect_to | rtrimstr("/")) + "$request_uri" else .redirect_to end) as $target
  | https_server(["  location / {"] + guard_lines("    ") + ["    return \(.redirect_code // 301) \($target);", "  }"]);

def render_stream:
  [
    "server {",
    "  listen \(.listen_port)\(if (.protocol // "tcp") == "udp" then " udp" else "" end);"
  ]
  + guard_lines("  ")
  + [
      "  set $oj_upstream \"\(.upstream)\";",
      "  proxy_pass $oj_upstream;",
      "}"
    ];

.id as $id
| try (
    validate
    | {
        id: $id,
        kind: (if .type == "stream" then "stream" else "conf" end),
        conf: (
          [
            "# Managed by the OpenJanus admin UI (site \($id)). Edit it there: changes here are overwritten.",
            ""
          ]
          + (if .type == "proxy" then render_proxy
             elif .type == "redirect" then render_redirect
             elif .type == "static" then render_static
             else render_stream end)
          | join("\n") + "\n"
        ),
        htpasswd: (if .basic_auth != null then (.basic_auth.users | map("\(.username):\(.hash)") | join("\n") + "\n") else null end)
      }
  ) catch {id: $id, error: .}
