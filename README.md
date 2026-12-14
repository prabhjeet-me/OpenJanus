# OpenJanus - All in One Nginx Server

An open-source, containerized infrastructure stack combining OpenResty, automatic SSL (registration & renewal), and a built-in WireGuard VPN to securely expose public and private endpoints with minimal configuration and operational overhead.

![developed by](https://img.shields.io/badge/developed_by-Prabhjeet_Singh-blue)
[![license](https://img.shields.io/github/license/prabhjeet-me/OpenJanus)](https://github.com/prabhjeet-me/OpenJanus/blob/main/LICENSE)
![GitHub issues](https://img.shields.io/github/issues/prabhjeet-me/OpenJanus)
![release](https://github.com/prabhjeet-me/OpenJanus/actions/workflows/docker.yml/badge.svg?event=push)
![Repo Size](https://img.shields.io/github/repo-size/prabhjeet-me/OpenJanus)
![GitHub stars](https://img.shields.io/github/stars/prabhjeet-me/OpenJanus)
![GitHub forks](https://img.shields.io/github/forks/prabhjeet-me/OpenJanus)

![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker)
![Docker Pulls](https://img.shields.io/docker/pulls/prabhjeetme/openjanus)
![Docker Image Version](https://img.shields.io/docker/v/prabhjeetme/openjanus)
![Docker Image Size](https://img.shields.io/docker/image-size/prabhjeetme/openjanus/latest)

[![Docker Hub](https://img.shields.io/badge/Docker%20Hub-View%20Image-2496ED?style=for-the-badge&logo=docker&logoColor=white)](https://hub.docker.com/r/prabhjeetme/openjanus)

## Support This Project

If you find this project helpful, consider supporting my work.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-support-yellow?style=for-the-badge&logo=buy-me-a-coffee)](https://buymeacoffee.com/prabhjeet.me)

## Key Capabilities

- **Automatic SSL**: one Let's Encrypt certificate per domain, requested over HTTP-01 and renewed by cron. A domain whose DNS isn't ready yet doesn't block the others.
- **Automatic VPN**: WireGuard with peers from an environment variable or the admin UI. Removing a peer revokes it at once. VPN clients resolve your domains to the VPN through a built-in DNS, so VPN-only sites work by name.
- **Safe reloads**: every configuration change is tested with `nginx -t` first. A broken file is skipped and reported; the other sites keep running.
- **Admin UI** (optional): sites (reverse proxy, redirect, static files, TCP/UDP) with headers, routes, password protection and rate limits; certificates (issue, renew, revoke); VPN peers with QR codes and key rotation; nginx, VPN and certificate settings; versions and update check; logs and an audit trail. VPN-only by default, with local accounts (2-step sign-in) or single sign-on.
- **OpenResty**: everything nginx does, plus Lua.

## Version Compatibility

| OpenJanus        | OpenResty       | WireGuard    | Certbot | Node.js (admin UI) |
| :--------------- | :-------------- | :----------- | :------ | :----------------- |
| 1.0.(0,1)-alpine | 1.27.1.2-alpine | 1.0.20250521 | 4.0.0   | -                  |
| 1.1.0-alpine     | 1.29.2.1-alpine | 1.0.20250521 | 4.0.0   | -                  |
| 2.0.0-alpine     | 1.31.9.1-alpine | 1.0.20260223 | 5.10.0  | 24                 |

2.0 changes some defaults; read [Upgrading from 1.x](#upgrading-from-1x) first.

## Quick Start

```yml
services:
  openjanus:
    image: prabhjeetme/openjanus:latest
    container_name: openjanus
    restart: always
    cap_add:
      - NET_ADMIN
    devices:
      - /dev/net/tun:/dev/net/tun
    environment:
      - CB_EMAIL=dev@example.com
      - CB_DOMAINS=example.com app1.example.com
      - VPN_ENDPOINT=vpn.example.com
      - WG_PEERS=phone:10.13.13.2,tablet:10.13.13.3
      # Admin UI (optional): VPN only, on its own domain
      # - ADMIN_UI=true
      # - ADMIN_DOMAIN=admin.example.com
    ports:
      - "80:80"
      - "443:443"
      - "51820:51820/udp"
    volumes:
      - ./configs/conf:/etc/openjanus/conf:ro # Nginx configs (server blocks)
      - ./configs/stream:/etc/openjanus/stream:ro # Nginx stream configs (TCP/UDP)
      - ./volumes/letsencrypt:/etc/letsencrypt # SSL certificates
      - ./volumes/openjanus/ssl:/etc/openjanus/ssl # DH parameters
      - ./volumes/openjanus/var:/var/lib/openjanus # State, certificate links, admin UI data
      - ./volumes/wireguard:/etc/wireguard # VPN keys and peer configs
```

1. Create DNS records for every domain in `CB_DOMAINS`, `ADMIN_DOMAIN` and `VPN_ENDPOINT`, pointing to the server, and wait until they resolve.
2. Allow TCP 80 and 443, and UDP 51820 (VPN), in the server's firewall.
3. Put your server blocks in `configs/conf` (see [Writing configs](#writing-configs)).
4. `docker compose up -d`, then follow `docker logs -f openjanus`.
5. Connect a phone to the VPN: `docker exec openjanus openjanus peers show phone --qr`, then scan the code with the WireGuard app.

Keep `./volumes` out of git: it holds private keys.

## Environment Variables

| Variable                                        |     Required      | Default          | Description                                                                                                                                                 |
| :---------------------------------------------- | :---------------: | :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CB_EMAIL                                        |   With domains    |                  | Email for the Let's Encrypt account and expiry notices.                                                                                                     |
| CB_DOMAINS                                      |       False       |                  | Domains to get certificates for, separated by spaces or commas (no wildcards). The 1.x name `CB_DOMAINs` still works.                                       |
| CB_CRON_PATTERN                                 |       False       | `0 0 * * *`      | When to check for renewals (cron syntax). Certificates are renewed 30 days before they expire.                                                              |
| CB_TESTING                                      |       False       | `0`              | `1` = Let's Encrypt staging CA (untrusted test certificates) and dry-run renewals.                                                                          |
| CB_SERVER                                       |       False       |                  | Another ACME directory URL, e.g. a private CA or [Pebble](#local-test-lab). Overrides `CB_TESTING`.                                                         |
| CB_KEY_TYPE                                     |       False       | `ecdsa`          | Key of new certificates: `ecdsa`, `rsa-2048`, `rsa-3072` or `rsa-4096`. Existing ones change at their next renewal.                                         |
| VPN_ENDPOINT                                    |    For the VPN    |                  | Host name or IP that clients connect to (e.g. `vpn.example.com`). Leave empty to turn the VPN off.                                                          |
| VPN_PORT                                        |       False       | `51820`          | Port clients connect to. Change it when the host maps another port to the container's 51820.                                                                |
| WG_PEERS                                        |       False       |                  | Peers as `name:ip` pairs, comma separated (`phone:10.13.13.2,laptop:10.13.13.3`). IPs from 10.13.13.2 to .254. Removing a peer revokes it.                  |
| VPN_DNS                                         |       False       | `true`           | Clients use the VPN's DNS (10.13.13.1): your domains resolve to the VPN, everything else is forwarded. `false` = clients use `VPN_CLIENT_DNS`.              |
| VPN_CLIENT_DNS                                  |       False       | `1.1.1.1`        | DNS servers in client configs when `VPN_DNS=false` (up to 4, comma separated).                                                                              |
| VPN_KEEPALIVE                                   |       False       | `25`             | Seconds between client keepalives (keeps NAT mappings open); `0` = off.                                                                                     |
| VPN_ROUTES                                      |       False       |                  | More networks clients reach through the VPN (e.g. `172.20.0.0/16`, comma separated). Needs `--sysctl net.ipv4.ip_forward=1`.                                |
| NGINX_MAX_BODY_SIZE                             |       False       | `10m`            | Largest request body (uploads), e.g. `100m`. Sites can override it.                                                                                         |
| NGINX_RATE_LIMIT                                |       False       | `30`             | Requests per second per client IP in `rate_limit.conf` (bursts of 60).                                                                                      |
| NGINX_GZIP                                      |       False       | `true`           | Compress text responses.                                                                                                                                    |
| NGINX_TLS_MIN                                   |       False       | `1.2`            | Oldest TLS version: `1.2` or `1.3`.                                                                                                                         |
| NGINX_ACCESS_LOG                                |       False       | `true`           | Write the JSON access log.                                                                                                                                  |
| SERVER_PUBLIC_IP                                |       False       |                  | 1.x clients only: their configs route this IP through the tunnel, so OpenJanus forwards it to nginx. Not needed for new clients.                            |
| VPN_ROUTE_PUBLIC_IP                             |       False       | `false`          | Generate client configs the 1.x way (server's public IP through the tunnel). Needs `SERVER_PUBLIC_IP`.                                                      |
| SSL_DH_SIZE                                     |       False       | `2048`           | DH parameter size (2048, 3072 or 4096). Generated on first start.                                                                                           |
| ADMIN_UI                                        |       False       | `false`          | `true` to run the [admin UI](#admin-ui).                                                                                                                    |
| ADMIN_DOMAIN                                    | With the admin UI |                  | Domain the admin UI is served on (it gets its own certificate).                                                                                             |
| ADMIN_PUBLIC                                    |       False       | `false`          | `true` makes the admin UI reachable from anywhere. By default it is VPN only.                                                                               |
| ADMIN_SESSION_HOURS                             |       False       | `12`             | How long an admin stays signed in.                                                                                                                          |
| ADMIN_OIDC_ISSUER                               |       False       |                  | Single sign-on: OpenID Connect issuer URL (Keycloak realm, Google, Authentik...).                                                                           |
| ADMIN_OIDC_CLIENT_ID / ADMIN_OIDC_CLIENT_SECRET |     With SSO      |                  | Client registered at the provider. Redirect URI: `https://<ADMIN_DOMAIN>/api/auth/oidc/callback`.                                                           |
| ADMIN_OIDC_ALLOWED                              |     With SSO      |                  | Emails or usernames allowed in, comma separated.                                                                                                            |
| ADMIN_OIDC_ROLE                                 |     With SSO      |                  | A role or group that grants access (realm / client roles, `groups` or `roles` claims). Single sign-on stays off unless this or `ADMIN_OIDC_ALLOWED` is set. |
| ADMIN_OIDC_NAME                                 |       False       | `Single sign-on` | Label of the sign-in button.                                                                                                                                |
| ADMIN_RAW_CONFIG                                |       False       | `false`          | `true` lets admins write raw nginx files in the UI. nginx runs them as root (Lua included): only for admins you would give a shell. Env only.               |
| ADMIN_UPDATE_CHECK                              |       False       | `true`           | The UI asks Docker Hub for newer OpenJanus versions (every 6 hours).                                                                                        |
| LOG_RETENTION_DAYS                              |       False       | `14`             | Days to keep OpenJanus log files.                                                                                                                           |

**Environment or admin UI.** The `CB_*` (except `CB_DOMAINS`), `VPN_*` (except `WG_PEERS`), `NGINX_*` and `LOG_RETENTION_DAYS` settings can also be changed in the admin UI (_Configuration_). A variable you set in the environment wins and is shown locked there; unset ones use the UI's value, then the default. Every value is validated by the engine before it is used.

`OPENJANUS_VERSION` is set by the image (read only).

## Volumes

| Container Path        | Type | Description                                                                          |
| :-------------------- | :--: | :----------------------------------------------------------------------------------- |
| /etc/openjanus/conf   |  ro  | Your nginx `server` blocks (http). `*.main` files are included at nginx's top level. |
| /etc/openjanus/stream |  ro  | Your nginx `server` blocks for TCP/UDP forwarding.                                   |
| /etc/letsencrypt      |  rw  | Certificates and the Let's Encrypt account.                                          |
| /etc/openjanus/ssl    |  rw  | DH parameters.                                                                       |
| /var/lib/openjanus    |  rw  | State: admin UI sites, peers and accounts, certificate links, status.                |
| /etc/wireguard        |  rw  | Server keys and one client config per peer (`peers/<name>.conf`).                    |
| /srv/www              |  ro  | Optional: one folder per static site of the admin UI (site type _Static files_).     |

## Ports

| Host  | Container | Description                                                          |
| :---- | :-------: | :------------------------------------------------------------------- |
| 80    |    80     | HTTP: certificate challenges, everything else is redirected to HTTPS |
| 443   |    443    | HTTPS                                                                |
| 51820 | 51820/udp | WireGuard VPN                                                        |

Ports used by stream configs (TCP/UDP forwarding) must be published too.

## Writing Configs

Put `server` blocks in `/etc/openjanus/conf` (one or more `.conf` files) and list their domains in `CB_DOMAINS`. Each domain's certificate is always at:

```
/var/lib/openjanus/certs/<domain>/fullchain.pem
/var/lib/openjanus/certs/<domain>/privkey.pem
```

On every start and reload, OpenJanus tests each file with `nginx -t`. A file that fails, for example because its certificate isn't issued yet, is skipped and logged; it goes live as soon as it passes. After editing files, run `docker exec openjanus openjanus reload` (or use **Reload configuration** in the admin UI).

### Presets

Include them from `/usr/local/openjanus/presets/` (1.x configs using `/etc/openjanus/presets/` keep working).

| Preset                  |       Level       | What it does                                                                                                              |
| :---------------------- | :---------------: | :------------------------------------------------------------------------------------------------------------------------ |
| `common.conf`           |      server       | `rate_limit.conf` + `error_pages.conf`                                                                                    |
| `error_pages.conf`      |      server       | OpenJanus pages for errors nginx produces (400, 401, 403, 404, 40x, 50x). Responses from your app pass through unchanged. |
| `intercept_5xx.conf`    |     location      | Also replace your app's own 5xx responses with the 50x page                                                               |
| `proxy.conf`            |     location      | `Host`, `X-Real-IP`, `X-Forwarded-*` headers, keep-alive and WebSocket upgrade                                            |
| `vpn_only.conf`         |     location      | 403 for everyone outside the VPN (10.13.13.0/24)                                                                          |
| `get_only.conf`         |     location      | Only GET and HEAD                                                                                                         |
| `rate_limit.conf`       | server / location | `NGINX_RATE_LIMIT` requests/s per client IP (default 30), bursts of 60                                                    |
| `security_headers.conf` |      server       | Strict headers (CSP `default-src 'none'`, COEP, CORP...). Fits static sites; most apps need a looser CSP.                 |
| `hsts_preload.conf`     |      server       | HSTS with `includeSubDomains; preload`                                                                                    |
| `no_cache.conf`         | server / location | `Cache-Control: no-store`                                                                                                 |
| `acme.conf`             |      server       | Certificate challenges, for your own `listen 80` servers                                                                  |

### Built-in defaults

- Every response gets `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN` (when there is no CSP) and HSTS (`max-age=31536000`, HTTPS only), **unless your app already sends them**. The `Server` header is `OpenJanus` without a version.
- Port 80 answers certificate challenges and redirects everything else to HTTPS (GET and HEAD; other methods get 405).
- HTTPS requests for a host name no server block serves are refused during the TLS handshake. No other site's certificate is shown.
- TLS 1.2 and 1.3 only, forward-secret ciphers, OCSP-free (Let's Encrypt no longer runs OCSP), gzip for text responses.

### Examples

1. [Reverse proxy](./examples/reverse_proxy.example.conf): the usual setup, an app container behind HTTPS.
2. [VPN-only site](./examples/403.example.conf): VPN clients get the site, everyone else the 403 page.
3. [Error pages for app errors](./examples/50x.example.conf): the 50x page for your app's own 5xx responses.
4. [All error pages](./examples/common_conf.example.conf): `common.conf` in one line.
5. [Strict headers with a custom CSP](./examples/overwrite_headers.example.conf).
6. [Static site](./examples/ssl.example.conf).
7. [Your own HTTP server](./examples/http.example.conf): plain HTTP for one domain, with certificate renewals kept working.
8. [TCP / UDP forwarding](./examples/stream.example.conf): goes in `/etc/openjanus/stream`; publish its port.

### Don'ts

1. Don't use `default_server` on port 80 or 443: the built-in servers are the defaults (certificate challenges depend on it). Such a file is skipped with an error.
2. Don't name a file `_openjanus.conf` or `_openjanus-admin.conf` (built-in names).
3. Prefer `set $upstream http://app:3000; proxy_pass $upstream;` over a literal `proxy_pass http://app:3000;`. With a variable, a container that is down gives a 502 instead of keeping nginx from starting, and a restarted container's new IP is picked up.

## Admin UI

Set `ADMIN_UI=true` and `ADMIN_DOMAIN=admin.example.com` (with a DNS record), then restart. The UI manages:

- **Sites**: reverse proxies, redirects, static files (from `/srv/www/<folder>`, optional SPA fallback) and TCP/UDP streams, each public, VPN only or limited to IP ranges. Certificates are requested automatically, and changes go live when you save. Your hand-written files are listed read-only with their status.
  - Extra names that redirect to the main domain, blocked IPs.
  - Response headers to add (e.g. a CSP) or hide, request headers for the app.
  - Routes: other upstreams under a path (`/api/` → another app), optionally without the path prefix. On a VPN-only or allowlisted site a route can be made **public** (e.g. a webhook path): it skips the VPN / allowlist rule; blocked IPs and the password still apply.
  - Password protection (passwords are hashed by the engine, never shown again), a rate limit, timeouts, upload size, upstream Host, error pages, HSTS preload, no-cache.
  - A preview of the nginx config before saving, and the live config of each site.
- **Certificates**: every domain's status, expiry and last error; request now, renew now (reissue), certificate details, revoke and delete; extra domains that only need a certificate.
- **VPN**: peers with live status, traffic, notes and QR codes. Add, disable, revoke or rotate a device's keys; rotate the server key (every client needs its new config). Peers from `WG_PEERS` are read-only here.
- **Configuration**: the [settings](#environment-variables) not locked by the environment.
- **Raw nginx** (with `ADMIN_RAW_CONFIG=true`): your own http and stream files, tested like hand-written ones.
- **System**: OpenResty, certbot, WireGuard, Alpine and Node.js versions, newer OpenJanus releases, `nginx -t` and the full `nginx -T` configuration.
- **Logs & activity**: engine, nginx error and certbot logs, and an audit trail of who changed what.
- **Settings**: your password, 2-step sign-in (authenticator app), and other admins.

**First sign-in.** The UI is reachable only from the VPN, so connect a device first. Open `https://admin.example.com` and paste the one-time setup token printed in `docker logs openjanus` (valid 24 hours). A new token: `docker exec openjanus openjanus admin setup-token`.

**Security.**

- The UI is VPN only unless `ADMIN_PUBLIC=true`.
- Sessions use HttpOnly, SameSite=Strict, Secure cookies, and every change needs a custom header (CSRF protection).
- Passwords are hashed with scrypt; repeated wrong passwords are locked out for 15 minutes.
- 2-step codes work once.
- The UI's API runs as an unprivileged user and may only run the `openjanus` command as root. Every site setting and every configuration value is validated again by the engine before it reaches nginx, WireGuard or cron.
- Raw nginx files are off unless `ADMIN_RAW_CONFIG=true` (environment only, so the UI can't turn it on).

**Single sign-on.** Set `ADMIN_OIDC_ISSUER`, `ADMIN_OIDC_CLIENT_ID`, `ADMIN_OIDC_CLIENT_SECRET` and `ADMIN_OIDC_ALLOWED` and/or `ADMIN_OIDC_ROLE`. Register `https://<ADMIN_DOMAIN>/api/auth/oidc/callback` as the redirect URI. Local accounts keep working.

**Locked out?**

```bash
docker exec openjanus openjanus admin reset-password <username>   # prints a new password
docker exec openjanus openjanus admin disable-2fa <username>
```

## VPN

- Clients get `10.13.13.x` addresses; the server is `10.13.13.1`. Only VPN traffic goes through the tunnel (`AllowedIPs = 10.13.13.0/24`, plus `VPN_ROUTES`).
- `VPN_ROUTES` lets clients reach other networks (e.g. the Docker network of your apps) through the VPN; traffic is masqueraded, and the container needs `--sysctl net.ipv4.ip_forward=1`. Clients need their new config after a change.
- With `VPN_DNS=true`, clients ask `10.13.13.1` for names. Your domains (`CB_DOMAINS`, admin UI sites) resolve to `10.13.13.1`; everything else is forwarded. That is how `vpn_only.conf` sites are reached by name.
- Show a client's config: `docker exec openjanus openjanus peers show <name>`. Add `--qr` for a QR code in the terminal. Configs are not printed in the logs.
- Remove a peer from `WG_PEERS` (and restart) or revoke it in the admin UI: its keys are deleted, and adding it again creates new ones.

## Commands

Run inside the container: `docker exec openjanus openjanus <command>`.

| Command                                                    | Description                                                                                                         |
| :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| `reload`                                                   | Re-read configs, test them and reload nginx                                                                         |
| `apply`                                                    | VPN peers, VPN DNS, certificate links and nginx (after any change)                                                  |
| `status`                                                   | Everything as JSON: services, configs, certificates, peers                                                          |
| `health`                                                   | Exit 0 when every service runs (used by the image's `HEALTHCHECK`)                                                  |
| `certs ensure [--force DOMAIN]`                            | Request certificates for domains that have none (after a failure OpenJanus waits an hour; `--force` skips the wait) |
| `certs renew` / `certs list`                               | Renew due certificates / list them as JSON                                                                          |
| `certs show NAME` / `certs reissue DOMAIN`                 | Certificate details / renew one now, even if not due                                                                |
| `certs revoke NAME` / `certs delete NAME`                  | Revoke at the CA and delete / delete only (a domain still in use is requested again)                                |
| `peers list` / `peers show NAME [--qr]` / `peers sync`     | VPN peers                                                                                                           |
| `peers rotate NAME` / `vpn rotate-key`                     | New keys for a peer / for the server (every client needs its new config)                                            |
| `settings` / `settings check`                              | Settings with their value and origin (env, UI, default) / validate settings JSON from stdin                         |
| `nginx test` / `nginx dump` / `nginx show ORIGIN`          | `nginx -t` as JSON / `nginx -T` / one config file by origin                                                         |
| `versions`                                                 | Versions of OpenJanus, OpenResty, certbot, WireGuard, Alpine and Node.js as JSON                                    |
| `logs openjanus\|nginx\|certbot [LINES]`                   | Recent log lines                                                                                                    |
| `admin setup-token\|reset-password USER\|disable-2fa USER` | Admin UI account recovery                                                                                           |

## Upgrading from 1.x

2.0 fixes several 1.x defaults that broke proxied apps or were unsafe. Before upgrading:

1. **Error pages no longer replace your app's responses.** 1.x intercepted every upstream redirect (losing its `Location` header) and every 4xx/5xx body. Now only errors nginx itself produces get OpenJanus pages. For the old 5xx behaviour, add `intercept_5xx.conf` ([example](./examples/50x.example.conf)).
2. **Strict security headers are opt-in.** The 1.x headers (CSP `default-src 'none'`, COEP, CORP, `Cache-Control: no-store`, HSTS preload) replaced whatever apps sent. Only safe baseline headers remain, and only when the app doesn't send its own. For the old ones, include `security_headers.conf`, `hsts_preload.conf` and `no_cache.conf`.
3. **Certificates are per domain.** Your existing shared certificate keeps working for every name it covers; only new domains get their own certificates. `.first_run_done` is gone: new domains in `CB_DOMAINS` get certificates on the next start. Pointing configs at `/var/lib/openjanus/certs/<domain>/` is recommended.
4. **WireGuard config is rebuilt on every start.** Peers missing from `WG_PEERS` are revoked. New client configs route only the VPN (`AllowedIPs = 10.13.13.0/24`) and use the VPN DNS. Existing devices keep working as long as `SERVER_PUBLIC_IP` stays set; re-import their config (`openjanus peers show <name> --qr`) to switch them over.
5. **Peer QR codes are no longer printed in the logs.** Use `openjanus peers show <name> --qr`.
6. **`default_server` belongs to OpenJanus.** Remove it from your configs (a file using it is skipped), and include `acme.conf` in your own `listen 80` servers.
7. **Code moved to `/usr/local/openjanus`, and `/etc/openjanus` is no longer a volume.** If you never mounted `/etc/openjanus` as a whole, nothing changes. With Docker Compose, recreate once with `docker compose up -d --renew-anon-volumes`, so an old anonymous volume doesn't hide the new files.
8. **The error page assets moved** from `/_assets/` to `/_openjanus/`.

## Local Test Lab

Test everything on your machine with no server, domain or real certificates. The lab runs OpenJanus built from this repo, Pebble (a local Let's Encrypt), a sample app, a VPN client and Keycloak (single sign-on for the admin UI, realm from `lab/docker/keycloak/realm.json`):

```bash
pnpm lab:up      # build and start (first start generates DH parameters)
pnpm lab:test    # end-to-end checks: certificates, proxying, VPN, DNS, admin UI, single sign-on, upgrades
pnpm lab:down    # stop; pnpm lab:reset deletes all lab data
```

The lab's domains (`*.example.test`) only exist there; it publishes ports 8880 (HTTP) and 8843 (HTTPS). Try one from your machine:

```bash
curl -k --resolve app.example.test:8843:127.0.0.1 https://app.example.test:8843/get
```

The lab's admin UI accepts the local admin account and single sign-on: `sso.admin` / `sso.admin` has the role `openjanus-admin` (`ADMIN_OIDC_ROLE`) and gets in; `sso.user` / `sso.user` is refused. Keycloak's console: http://localhost:8380 (admin / admin).

The engine scripts are mounted from your working copy: edit them, then `docker restart openjanus-lab`. To test with a phone, set `VPN_ENDPOINT` in `lab/docker-compose.yml` to your machine's IP and scan `docker exec openjanus-lab openjanus peers show laptop --qr`.

## Development

### Prerequisites

Install required softwares ([Docker](https://www.docker.com/get-started/) & [Visual Studio Code](https://code.visualstudio.com/)), then open this project in the dev container. It brings Node 24, pnpm and the Nest / Angular CLIs, keeps `node_modules` in Docker volumes (the host keeps its own) and shares Claude Code sessions with the host. Without it: Node 24 and pnpm (`corepack enable`).

### Project Structure

| Directory                               | Description                                                                                                                      |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| [/container](/container)                | The image's engine: `entrypoint.sh`, the `openjanus` command (`bin/`), its modules (`lib/`), nginx config, presets and templates |
| [/apps/backend](/apps/backend)          | Admin UI API (NestJS)                                                                                                            |
| [/apps/frontend](/apps/frontend)        | Admin UI (Angular + Spartan UI)                                                                                                  |
| [/apps/pages](/apps/pages)              | Welcome and error pages (Angular, prerendered to static HTML in `container/html`)                                                |
| [/lab](/lab)                            | Local test lab (Docker Compose + end-to-end checks)                                                                              |
| [/scripts](/scripts)                    | Build, publish and lint scripts                                                                                                  |
| [/examples](/examples)                  | Configuration examples                                                                                                           |
| [/docs](/docs)                          | Documents (architecture)                                                                                                         |
| [dependencies.json](/dependencies.json) | Versions of the image's dependencies                                                                                             |

### Commands

| Command                         | Description                                                                                                                                                         |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm install`                  | Install everything (root, backend, frontend)                                                                                                                        |
| `pnpm build`                    | Build the image for this machine (`openjanus:dev`)                                                                                                                  |
| `pnpm lab:up` / `pnpm lab:test` | Local test lab (see above)                                                                                                                                          |
| `pnpm dev`                      | Admin UI with live reload: API on :8090 driving the lab's engine, UI on http://localhost:4300 (copy `apps/backend/.env.example` to `.env`, run `pnpm lab:up` first) |
| `pnpm test`                     | Backend unit tests                                                                                                                                                  |
| `pnpm lint`                     | Backend, frontend and shell (ShellCheck) linters                                                                                                                    |
| `pnpm serve`                    | Error pages with live reload (http://localhost:8961)                                                                                                                |
| `pnpm build:pages`              | Build the error pages                                                                                                                                               |

### Scripts

1. `./scripts/build.sh` builds the image for this machine (`openjanus:dev`); `./scripts/build.sh push` builds linux/amd64 + linux/arm64 and pushes to Docker Hub.
2. `./scripts/publish.sh` publishes (CI does this for every `v*` tag).
3. `./scripts/export.sh` saves the image to `output/` (`docker load -i ...`).
4. `./scripts/deps.sh` compares [dependencies.json](/dependencies.json) with the newest OpenResty Alpine image, the certbot and WireGuard packages in it and the Node.js LTS; `--write` updates the file. Then `pnpm build`, `pnpm lab:up`, `pnpm lab:test`.

## Frequently Asked Questions (FAQs)

### Why do I see a default OpenResty error page?

OpenJanus pages only appear in server blocks that include `common.conf` or `error_pages.conf` (see [examples](#examples)).

### I added a domain. How do I get its certificate?

Add it to `CB_DOMAINS` and restart, or add a site in the admin UI. It gets its own certificate automatically. If issuance fails (DNS not ready, port 80 blocked), OpenJanus retries after an hour; `docker exec openjanus openjanus certs ensure --force <domain>` retries now.

### My site doesn't load. Where do I look?

`docker exec openjanus openjanus status` (or the admin UI dashboard) lists every config file with the reason one was skipped, and every domain's certificate status. Logs: `openjanus logs openjanus` and `openjanus logs nginx`.

### Nginx logs _Connection refused_ after I restarted my app

Use a variable in `proxy_pass` (see [Don'ts](#donts)) so nginx resolves the container on every request, or run `docker exec openjanus openjanus reload`.

### Why are configs copied instead of mounting conf.d directly?

So every file can be tested before it goes live. A file whose certificate doesn't exist yet, or that has a mistake, is left out instead of stopping nginx.

### What is the format for CB_DOMAINS?

Domains separated by spaces or commas, no wildcards: `example.com app.example.com`.

### What is the format for WG_PEERS?

Comma separated `<DEVICE_NAME>:<PEER_IP>`, e.g. `phone:10.13.13.2,laptop:10.13.13.3`. Names use letters, digits, `.`, `_` and `-`; each IP (10.13.13.2 - 10.13.13.254) once.

## SSL Analysis

For SSL analysis use [SSL Labs](https://www.ssllabs.com/ssltest/analyze.html). Below is the overall rating OpenJanus provides out of the box.

![SSL Report](./docs/SSL_Labs_Report.png)

## Architecture Diagram

The diagram below outlines how the system is structured (1.x; 2.0 adds the admin UI and the VPN DNS).

![Architecture Diagram](./docs/architecture.svg)
