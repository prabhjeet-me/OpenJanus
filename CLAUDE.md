# CLAUDE.md

## Project

OpenJanus: one Docker image with OpenResty (nginx), automatic Let's Encrypt certificates, a WireGuard VPN with its own DNS, and an optional admin UI. Users configure it with environment variables and hand-written nginx files; the admin UI adds sites, peers and certificates on top. Public image: `prabhjeetme/openjanus`. Read [README.md](README.md) for user-facing behaviour.

## Architecture

- **The engine is the only thing that changes nginx, WireGuard, DNS or certificates.** It is bash: `container/bin/openjanus` (commands) + `container/lib/*.sh` (modules) + `container/lib/site.jq`. The entrypoint, cron and the admin UI all call `openjanus <command>`, so they behave the same.
- **Desired state** = env vars (`CB_DOMAINS`, `WG_PEERS`, `ADMIN_*`) + hand-written files (`/etc/openjanus/conf`, `/etc/openjanus/stream`) + JSON written by the admin UI (`/var/lib/openjanus/state/sites.json`, `peers.json`, `settings.json`, `certificates.json` extra domains, `raw/{conf,stream}/*.conf`). Every apply rebuilds from scratch: nothing removed survives (stale configs, revoked peers).
- **Settings** (`lib/common.sh`, `OJ_SETTINGS`): `CB_*`/`VPN_*`/`NGINX_*`/`LOG_RETENTION_DAYS` come from env (locked, shown read-only in the UI) > `state/settings.json` > `OJ_SETTING_DEFAULT`; every value must match `OJ_SETTING_RE` (it ends up in nginx, wg configs or the crontab). `settings check` validates UI input (and refuses lockouts, e.g. no VPN with a VPN-only admin UI). `cron_sync` writes the crontab on apply. nginx-level settings are rendered into the generated `_openjanus-http.conf`, not `conf/nginx.conf`.
- **nginx apply** (`lib/nginx.sh`): collect candidates into a staging dir, `nginx -t` the whole set, else add candidates one by one and skip the failing ones (missing certificate, typo). Built-ins must pass. Result in `status/nginx.json`. Raw files from the UI are candidates too, only while `ADMIN_RAW_CONFIG=true` (env only: they are root-equivalent).
- **Certificates** (`lib/certs.sh`): one lineage per domain (`--cert-name <domain>`); a domain already covered by any valid lineage (1.x shared certs) is not issued again. `/var/lib/openjanus/certs/<domain>` symlinks to the covering lineage: configs and generated sites always use that path. Failures back off 1 h (`status/certs/<domain>.json`). `certs ensure --force` only skips the back-off; `certs reissue` forces a new certificate (`--force-renewal`).
- **VPN** (`lib/peers.sh`, `lib/dns.sh`): `wg0.conf` regenerated each sync, applied live with `wg syncconf`; keys kept in `peers/<name>.conf`. dnsmasq on 10.13.13.1 answers served domains with 10.13.13.1 (split DNS), so client `AllowedIPs` is only 10.13.13.0/24 (+ `VPN_ROUTES`, masqueraded by `peers_nat`).
- **Admin UI security boundary**: the NestJS API runs as user `openjanus` and may only run `doas -n /usr/local/bin/openjanus` (`/etc/doas.d/openjanus.conf`). It never writes nginx syntax: sites are JSON, rendered by `site.jq`, which validates every field again (the nginx master is root, and nginx config can run Lua). Keep that property: new site options must be validated in `site.jq`, not only in the DTO.
- **Admin cookies** (`auth/session.service.ts`) are signed for one purpose: `sign` / `verify` take the cookie name, so a value signed for one cookie never counts in another. Checks on an account that must hold when requests arrive at once (2-step codes) go inside `UsersService.modify`; `LoginLimiter` counts an attempt from its start.
- doas and cron start commands with a clean environment: the entrypoint snapshots settings to `/run/openjanus/env` (`save_env`, list `OJ_ENV_VARS` in `lib/common.sh`) and `common.sh` sources it and sets `PATH`.

## Layout (pnpm workspace)

- `container/`: `entrypoint.sh`, `bin/openjanus`, `lib/` (common, nginx, sites + site.jq, certs, peers, dns), `conf/nginx.conf` (main config), `conf/builtin/` (default servers, always loaded), `conf/presets/` (user includes, also copied to the 1.x path `/etc/openjanus/presets`), `templates/admin.conf` (admin UI server). In the image: `/usr/local/openjanus/{lib,presets,builtin,templates,admin}`, `/usr/local/bin/openjanus`.
- `apps/backend`: admin API, NestJS 12 ESM (relative imports end in `.js`), Vitest, oxlint. No database: JSON files via `StateService` (atomic, serialised writes). Modules: state, engine, audit, auth (sessions, OIDC, TOTP, setup token, guard), users (admins + own account), sites, certificates, peers, settings (configuration), raw (raw nginx files), system (versions, update check, nginx -t / -T), status, logs, health. `src/cli.ts` = `openjanus admin ...` recovery commands.
- `apps/frontend`: Angular 22 (standalone, zoneless, lazy routes), Tailwind v4, Spartan UI (`@spartan-ng/brain` + the helm components generated into `libs/ui`, imported as `@spartan-ng/helm/<name>`; add one with `pnpm exec ng g @spartan-ng/cli:ui <name>` in `apps/frontend`, config in `components.json`). Pages: login (+ setup), dashboard (problems with a fix button first, sites / certificates / VPN cards, expiring, devices, recent activity; refreshes every 30 s, less often when reads are slow), sites (+ site-dialog), certificates, peers (+ peer-config), configuration (tabs: certificates, VPN, nginx, logs), raw, system, logs, settings (tabs: password, 2-step sign-in, admins). `components/code-dialog` shows configs. Top bar (`components/shell`): breadcrumbs from the URL (`common/services/breadcrumb`; phones show the last crumb and a back button), `app-command-palette` (search field, Ctrl/⌘ K: pages from `shell/nav.ts`, Add site = `/sites?new=1`, sites = `/sites?site=<id>`, which open the site form) and `app-account-menu` (a dropdown menu with Theme and Colour submenus, presets and a custom colour, `ThemeService`; `public/theme.js` applies them before boot because the CSP forbids inline scripts); both load `@defer (on idle)` to keep the initial bundle under budget. Tables are plain `hlmTable` markup. Keep the UI stock Spartan: no custom wrapper components or restyled helm files.
- `apps/pages`: welcome + error pages, Angular 22 prerendered at build time (`outputMode: static`), Tailwind v4. One route per page in `app.routes.ts` (path = file name, text in route data, rendered by `components/page`). `scripts/export.mjs` writes them to `container/html` as `<route>.html` without scripts (must work without JS and under any site's CSP), CSS at `/_openjanus/css/index.css`.
- `lab/`: Docker Compose test lab (Pebble CA, httpbin, VPN client, Keycloak 26.8.2 with `lab/docker/keycloak/realm.json` for admin single sign-on: users sso.admin / sso.user, role `openjanus-admin`, issuer `http://keycloak.lab.test:8080/realms/development`) and `test.sh` end-to-end checks.
- `.devcontainer/`: Node 24 + pnpm (devcontainer Node feature), Docker outside of Docker (for the lab), `node_modules` and the Angular cache in Docker volumes (pnpm store inside the root volume, set by `.devcontainer/scripts/postCreateCommand.sh`), Claude Code config and sessions mounted from the host.
- `scripts/`: `build.sh` (local `--load` or `push` multi-arch), `publish.sh`, `export.sh`, `shellcheck.sh`, `deps.sh` (newest versions for `dependencies.json`, `--write`), `util.sh` (build logging). `dependencies.json` = the image build args (also used by the lab).
- `examples/`: one config per use case; all must pass `nginx -t` together.

## Commands (pnpm, from the repo root)

- `pnpm install`; `pnpm build` (image `openjanus:dev`); `pnpm lint` (backend, frontend, ShellCheck via Docker); `pnpm test` (all backend tests with coverage, as in CI).
- `pnpm backend test` (unit, `*.spec.ts`, no services), `pnpm backend test:integration` (`*.integration.spec.ts`: the real app over HTTP), `pnpm backend test:cov` (both, with thresholds; report in `apps/backend/coverage/index.html`), `pnpm backend test:bugs` (only the open bugs, each red). An open bug is a `knownBug('ID', …)` test listed in `docs/testing/bugs-*.md`; when you fix one, turn it into a normal `it()` and update the list. Every spec lives in the folder of the module it tests; `apps/backend/test/support` holds only the shared harness.
- Lab: `pnpm lab:up` (build + start), `pnpm lab:test` (must stay green), `pnpm lab:down`, `pnpm lab:reset` (deletes lab data). Engine files are bind-mounted from the working copy: edit and `docker restart openjanus-lab`. Admin UI changes need `pnpm lab:up` (rebuild), or dev mode.
- Admin UI dev mode: `cp apps/backend/.env.example apps/backend/.env`, `pnpm lab:up`, then `pnpm dev`. The API on :8090 runs `scripts/dev-engine.sh` (`docker exec openjanus-lab openjanus`) as its engine and shares `lab/volumes/var`; the UI is on http://localhost:4300 (proxy `/api`). Sign in with the lab's account (`lab` / `lab-password-123` after a lab test run).
- Error pages: `pnpm serve` (ng serve on :8961) or `pnpm build:pages` (prerender + export to `container/html`).

## Conventions

- Owner's rules: minimal code, follow existing structure and naming, a doc comment on every function / method and comments on non-obvious logic (why), backend and frontend alike.
- Backend: module folder per feature (`<name>.module|controller|service|dto.ts`), global `SessionGuard` (`@Public()` for open routes), every non-GET request needs header `X-OpenJanus: 1` (CSRF), every change goes through `AuditService.log`, engine calls only through `EngineService` (execFile, no shell). Env vars validated in `common/environment/environment.validator.ts`.
- Frontend: folder per screen (`components/<name>/<name>.component.*`, service + DTO beside the component, app-wide services in `common/services`), Spartan `hlm` components, same-origin `/api` (the error interceptor adds the CSRF header). The admin CSP forbids inline scripts: no inline `<script>` in `index.html` (`public/theme.js`), no `inlineCritical`.
- Engine (bash): `set -euo pipefail`; logs go to stderr (`log`), JSON to stdout; wrap state changes in `with_lock <name>`; write files with `write_file` (atomic). Run `pnpm lint:shell`.
- Commits: Conventional Commits; release-please derives versions and `CHANGELOG.md` from them (don't edit the changelog by hand). A breaking change needs `feat!:` / `BREAKING CHANGE:`.

## Adding things

- **Env var**: default in `lib/common.sh`, add to `OJ_ENV_VARS` if commands need it, validate in `entrypoint.sh`, image default in `Dockerfile` (if any), README table. Admin API settings also go in `environment.validator.ts`.
- **Site option**: `site.jq` (validate + render), `sites.dto.ts` (`SiteDto`, `Site`), `SitesService.fields` / `normalize`, frontend `sites.service.dto.ts` + site-dialog, and a lab test.
- **Preset**: `container/conf/presets/*.conf` (comment what it does and where it goes), README presets table, an example if useful.
- **Setting**: `OJ_SETTINGS` + `OJ_SETTING_DEFAULT` + `OJ_SETTING_RE` in `lib/common.sh`, where it is used, `setting_hint` in `bin/openjanus` (UI label/group), README table.
- **Engine command**: `main()` in `bin/openjanus` + `usage`, `EngineService` method if the UI needs it, README commands table.

## Gotchas

- BusyBox userland (Alpine): `flock` has no `-w` (use `timeout 300 flock 9`), `date -d` takes `YYYY-MM-DD hh:mm:ss`. openssl 3 has `-dateopt iso_8601`.
- `set -e` + `cond && action` as the **last** command of a function or of a `{ }` group in a pipeline makes the whole thing fail when `cond` is false. Use `if`.
- `nginx -t` doesn't name the file for a missing certificate, hence the one-by-one test.
- dnsmasq's `domain-needed` never forwards single-label names (container names).
- After the container restarts, WireGuard clients take up to ~2 minutes to handshake again.
- In bash tests, build JSON with `jq -n`: a literal `{"a":1,"b":2}` inside `"$(...)"` can be brace-expanded.
- The lab's Keycloak needs a dotted name (`keycloak.lab.test` network alias): VPN clients resolve through the VPN DNS, which drops single-label names, and browser and API must see the same issuer URL.
- Pebble forgets ACME accounts when it restarts; the engine re-registers when the CA reports an unknown account (`certs_forget_account`).
- Pebble (lab CA) uses a self-signed API certificate: `lab/configs/cli.ini` sets `no-verify-ssl`. `CB_SERVER` wins over `CB_TESTING`.
- `/etc/openjanus` must never become a volume again (1.x did that and image upgrades kept old scripts); only data paths are volumes.
- `rewrite ... break` skips every later rewrite-module directive in the location, `set` included: set variables before it.
- nginx reopens `/dev/stderr` (`error_log`): with Node's socket stdio that fails, so engine commands capture nginx output (`out=$(...)`) before printing it.
- The devcontainer's Docker socket proxy (socat, 0.5 s half-close timeout) drops `docker exec`/`run` output arriving after stdin closes: keep stdin open (`< <(sleep 300)`) or use `-t` when running lab commands from the devcontainer. `lab/test.sh` and `scripts/dev-engine.sh` already do.
- Spartan's switch and toggle-group items overwrite `[attr.aria-label]`: bind `[aria-label]` on them.

## README

- The README has a table of every service the project runs and the address it listens on (`| Service | Address |`, with the login where there is one): the frontend, backend and API docs, Keycloak, Postgres, pgAdmin, Redis, the mail / SMS / WhatsApp catchers, the Notification Engine and any other container. For a production-only or library repo, list what it serves and where. Update the table in the same change that adds, removes or moves a service or port.

## Commits

- **Don't commit by default.** Leave changes uncommitted in the working tree so the owner can review them first. When the work is done, list the changed files and propose the commit message. Commit only when the owner asks; that request covers only the changes it names.
- Every commit message is a Conventional Commit chosen from the actual changes: `type(scope): summary`. `type` is one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `style` or `revert`. `scope` is the area changed (e.g. `frontend`, `backend`, a module name). Mark a breaking change with `!` and a `BREAKING CHANGE:` footer. Split unrelated changes into separate commits.
- Never add a `Co-Authored-By: Claude` trailer or any other AI attribution to commit messages or pull request descriptions.
