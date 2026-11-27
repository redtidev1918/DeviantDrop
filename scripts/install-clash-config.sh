#!/usr/bin/env bash
# Read a prepared profile from stdin and retain the VPS listener settings.
set -euo pipefail
umask 077
cd /etc/mihomo
exec 9>.subscription-update.lock
flock -x 9
candidate=$(mktemp .candidate.XXXXXXXX)
trap 'rm -f -- "$candidate"' EXIT
cat > "$candidate"
python3 - "$candidate" <<'PY'
from pathlib import Path
import sys
import yaml

path = Path(sys.argv[1])
new = yaml.safe_load(path.read_bytes())
old = yaml.safe_load(Path("config.yaml").read_bytes())
if not new.get("proxies") and not new.get("proxy-providers"):
    sys.exit("Subscription contains no nodes or providers")
for key in ("proxies", "proxy-providers", "proxy-groups", "rule-providers", "rules", "sub-rules"):
    old.pop(key, None)
    if key in new:
        old[key] = new[key]
old.setdefault("hosts", {}).update(new.get("hosts") or {})
if new.get("hosts") and (new.get("dns") or {}).get("use-hosts"):
    old.setdefault("dns", {})["use-hosts"] = True
path.write_text(yaml.safe_dump(old, allow_unicode=True, sort_keys=False), encoding="utf-8")
PY
/usr/local/bin/clash -t -d /etc/mihomo -f "/etc/mihomo/$candidate" >/dev/null
backup=$(mktemp config.yaml.bak.XXXXXXXX)
cp -p config.yaml "$backup"
mv -f -- "$candidate" config.yaml
reload() {
  curl -fsS --max-time 15 -X PUT 'http://127.0.0.1:9090/configs?force=true' \
    -H 'Content-Type: application/json' -d '{"path":"/etc/mihomo/config.yaml"}' >/dev/null ||
    systemctl restart clash
}
if reload && [[ $(curl -s --noproxy '' -x http://127.0.0.1:7890 --max-time 20 \
    -o /dev/null -w '%{http_code}' https://www.deviantart.com/) == 200 ]]; then
  echo "Subscription applied. DeviantArt HTTP 200. Backup: /etc/mihomo/$backup"
else
  cp -p "$backup" "$candidate"
  mv -f -- "$candidate" config.yaml
  reload
  echo "Subscription failed the DeviantArt check. Restored /etc/mihomo/$backup" >&2
  exit 1
fi
