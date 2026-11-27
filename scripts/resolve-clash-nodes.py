"""Resolve node hostnames using the HTTPS resolvers supplied by the profile."""

import ipaddress
import subprocess
import sys
from pathlib import Path

import yaml


def resolve(host, resolvers):
    import dns.message
    import dns.rcode
    import dns.rdatatype

    for record_type in ("A", "AAAA"):
        query = dns.message.make_query(host, record_type)
        for resolver in resolvers:
            result = subprocess.run(
                ["curl", "-fsS", "--max-time", "8", "--header",
                 "Content-Type: application/dns-message", "--header",
                 "Accept: application/dns-message", "--data-binary", "@-", resolver],
                input=query.to_wire(), capture_output=True,
            )
            if result.returncode:
                continue
            try:
                answer = dns.message.from_wire(result.stdout)
                if query.is_response(answer) and answer.rcode() == dns.rcode.NOERROR:
                    records = answer.resolve_chaining().answer
                    if records:
                        return [record.address for record in records]
            except dns.exception.DNSException:
                continue
    raise SystemExit(f"Subscription DNS returned no address for {host}")


def prepare(path):
    profile = yaml.safe_load(path.read_bytes())
    settings = profile.get("dns") or {}
    sources = settings.get("proxy-server-nameserver") or []
    if isinstance(sources, str):
        sources = [sources]
    # Mixed resolver lists, policy fragments and other transports need Mihomo's
    # own resolver semantics. Only materialize plain HTTPS resolver lists.
    if not sources or not all(isinstance(s, str) and s.startswith("https://")
                              and "#" not in s for s in sources):
        return
    hosts = profile.setdefault("hosts", {})
    resolved = {}
    for node in profile.get("proxies") or []:
        host = node.get("server")
        if not host or host in hosts or host in resolved:
            continue
        try:
            ipaddress.ip_address(host)
        except ValueError:
            addresses = resolve(host, sources)
            resolved[host] = addresses[0] if len(addresses) == 1 else addresses
    if resolved:
        hosts.update(resolved)
        settings["use-hosts"] = True
        path.write_text(yaml.safe_dump(profile, allow_unicode=True, sort_keys=False),
                        encoding="utf-8")
    print(f"Resolved {len(resolved)} node hostnames")


if __name__ == "__main__":
    prepare(Path(sys.argv[1]))
