#!/usr/bin/env bash
# Resolve on the machine that can reach the subscription provider's DNS.
set -euo pipefail
umask 077
: "${SERVER:?Set SERVER to the SSH destination}"
: "${SUB_URL:?Set SUB_URL to the subscription URL}"
scripts=$(cd -- "$(dirname -- "$0")" && pwd)
candidate=$(mktemp)
trap 'rm -f -- "$candidate"' EXIT
curl -fsSL --max-time 60 -A Clash-Verge -o "$candidate" "$SUB_URL"
"${PYTHON:-python3}" "$scripts/resolve-clash-nodes.py" "$candidate"
installer=$(base64 < "$scripts/install-clash-config.sh" | tr -d '\r\n')
ssh "$SERVER" "bash -c \"\$(printf %s '$installer' | base64 -d)\"" < "$candidate"
