#!/bin/sh
# Lab VPN client: waits for its peer config, connects, then uses the VPN DNS
# (10.13.13.1) like a phone would. Stays up for `docker compose exec`.
apk add -q --no-cache wireguard-tools curl bind-tools >/dev/null
until [ -s /peers/laptop.conf ]; do sleep 1; done
mkdir -p /etc/wireguard
# wg-quick can't apply DNS here (no resolvconf): set it by hand after connecting
grep -v '^DNS' /peers/laptop.conf >/etc/wireguard/wg0.conf
chmod 600 /etc/wireguard/wg0.conf
wg-quick up wg0
echo "nameserver 10.13.13.1" >/etc/resolv.conf
echo "VPN client connected"
exec sleep infinity
