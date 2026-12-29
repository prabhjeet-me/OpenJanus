############################## Global Arguments ##############################

ARG NODE_VERSION=26-slim

ARG OPENJANUS_VERSION
ARG OPENRESTY_VERSION
ARG CERTBOT_VERSION
ARG WIREGUARD_VERSION

###############################################################################
# Stage 1 - Builder: error pages and the admin UI
# Output is plain HTML / CSS / JavaScript, so it runs once on the build
# machine's platform and is copied into every target platform.
###############################################################################

FROM --platform=$BUILDPLATFORM node:${NODE_VERSION} AS builder

ARG OPENJANUS_VERSION
ARG OPENRESTY_VERSION
ARG CERTBOT_VERSION
ARG WIREGUARD_VERSION

# Test if required arguments are provided
RUN test -n "$OPENJANUS_VERSION" || (echo "OPENJANUS_VERSION is required" && exit 1)
RUN test -n "$OPENRESTY_VERSION" || (echo "OPENRESTY_VERSION is required" && exit 1)
RUN test -n "$CERTBOT_VERSION" || (echo "CERTBOT_VERSION is required" && exit 1)
RUN test -n "$WIREGUARD_VERSION" || (echo "WIREGUARD_VERSION is required" && exit 1)

WORKDIR /openjanus
# Node 25+ no longer bundles corepack; it installs the pnpm of package.json (packageManager)
RUN npm install -g corepack && corepack enable

# Dependencies (cached until a package.json or the lockfile changes)
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY apps/pages/package.json apps/pages/
RUN pnpm install --frozen-lockfile

COPY . .

# Error pages (apps/pages -> container/html) and the admin UI (frontend + backend)
RUN pnpm build:pages && pnpm build:admin

# Backend with production dependencies only (no native modules)
RUN pnpm --filter backend deploy --prod --legacy /out/backend && rm -rf /out/backend/src /out/backend/test

###############################################################################
# Stage 2 - Runtime
###############################################################################

FROM openresty/openresty:${OPENRESTY_VERSION}

ARG OPENJANUS_VERSION
ARG CERTBOT_VERSION
ARG WIREGUARD_VERSION

LABEL maintainer="Prabhjeet Singh <dev@prabhjeet.me>"
LABEL version="${OPENJANUS_VERSION}"
LABEL description="An open-source, containerized infrastructure stack combining OpenResty, automatic SSL, and a built-in WireGuard VPN to securely expose public and private endpoints with minimal configuration and operational overhead."
LABEL org.opencontainers.image.source="https://github.com/prabhjeet-me/OpenJanus"
LABEL org.opencontainers.image.licenses="Apache-2.0"
LABEL org.opencontainers.image.version="${OPENJANUS_VERSION}"

############################ Environment Variables ############################
# Every setting is described in the README (Environment Variables). Settings the
# admin UI can also change have no image default here: set in the environment,
# they lock the UI field (defaults live in container/lib/common.sh).

ENV OPENJANUS_VERSION=${OPENJANUS_VERSION} \
  SSL_DH_SIZE="2048" \
  ADMIN_UI="false" \
  ADMIN_PUBLIC="false" \
  LOG_FILE_PATH="/var/log/openjanus"

################################## Packages ###################################

RUN apk add --no-cache \
  certbot=$CERTBOT_VERSION \
  wireguard-tools=$WIREGUARD_VERSION \
  bash curl dnsmasq doas iproute2 iptables jq libqrencode-tools nodejs openssl su-exec tini

# The admin UI runs as this user; it may only run `openjanus` as root
RUN addgroup -S openjanus && adduser -S -D -H -G openjanus openjanus \
  && mkdir -p /etc/doas.d \
  && echo "permit nopass openjanus as root cmd /usr/local/bin/openjanus" > /etc/doas.d/openjanus.conf \
  && chmod 0400 /etc/doas.d/openjanus.conf

#################################### Copy #####################################

# Engine (code lives outside every volume, so a new image always brings new code)
COPY container/lib /usr/local/openjanus/lib
COPY container/conf/presets /usr/local/openjanus/presets
COPY container/conf/builtin /usr/local/openjanus/builtin
COPY container/templates /usr/local/openjanus/templates
COPY container/entrypoint.sh /usr/local/openjanus/entrypoint.sh
COPY container/bin/openjanus /usr/local/bin/openjanus

# 1.x configs include /etc/openjanus/presets/*.conf
COPY container/conf/presets /etc/openjanus/presets

# Main nginx configuration
COPY container/conf/nginx.conf /usr/local/openresty/nginx/conf/nginx.conf

# Error pages
COPY --from=builder /openjanus/container/html /usr/local/openresty/nginx/html

# Admin UI
COPY --from=builder /openjanus/apps/frontend/dist/frontend/browser /usr/local/openjanus/admin/browser
COPY --from=builder /out/backend /usr/local/openjanus/admin/backend

################################## Commands ##################################

RUN chmod 0755 /usr/local/bin/openjanus /usr/local/openjanus/entrypoint.sh \
  && rm -f /etc/nginx/conf.d/default.conf \
  && mkdir -p /etc/openjanus/conf /etc/openjanus/stream /etc/openjanus/ssl /etc/nginx/stream.d \
    /var/www/certbot /var/lib/openjanus /var/log/openjanus /etc/wireguard /run/openjanus /srv/www

################################### Volumes ###################################

# State, certificate links and status (admin UI data included)
VOLUME /var/lib/openjanus

# Certificate storage
VOLUME /etc/letsencrypt

# WireGuard keys and peer configurations
VOLUME /etc/wireguard

# DH parameters
VOLUME /etc/openjanus/ssl

#################################### Ports ####################################

# HTTP, HTTPS & WireGuard VPN
EXPOSE 80 443 51820/udp

HEALTHCHECK --interval=30s --timeout=10s --start-period=2m --retries=3 CMD ["/usr/local/bin/openjanus", "health"]

ENTRYPOINT ["/sbin/tini", "--", "/usr/local/openjanus/entrypoint.sh"]

CMD ["/usr/local/openresty/bin/openresty", "-g", "daemon off;"]
