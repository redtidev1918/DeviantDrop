#!/usr/bin/env bash
# Run on the VPS to fetch and apply a subscription.
set -euo pipefail
umask 077
: "${SUB_URL:=${1:-}}"
: "${SUB_URL:?Set SUB_URL to the subscription URL}"
scripts=$(cd -- "$(dirname -- "$0")" && pwd)
candidate=$(mktemp)
trap 'rm -f -- "$candidate"' EXIT
curl -fsSL --max-time 60 -A Clash-Verge -o "$candidate" "$SUB_URL"
"${PYTHON:-python3}" "$scripts/resolve-clash-nodes.py" "$candidate"
bash "$scripts/install-clash-config.sh" < "$candidate"
