"""Smoke test: run every file in test_docs/ through /classify and print a table."""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

import requests

API = os.environ.get("API_URL", "http://127.0.0.1:8000")
ROOT = Path(__file__).parent / "test_docs"


def main() -> int:
    files = sorted([p for p in ROOT.rglob("*") if p.is_file() and not p.name.startswith(".")])
    if not files:
        print("no files found in test_docs/", file=sys.stderr)
        return 1

    rows = []
    for p in files:
        t0 = time.perf_counter()
        with p.open("rb") as fh:
            r = requests.post(f"{API}/classify", files={"file": (p.name, fh, "application/pdf")})
        dt = time.perf_counter() - t0
        if r.status_code != 200:
            rows.append((p.name, "ERR", "-", f"http {r.status_code}", dt))
            continue
        j = r.json()
        rows.append((
            p.name,
            "PAYSTUB" if j["isPaystub"] else "other",
            j["confidence"],
            f"{j.get('payDate') or '—'} · {j['documentType']}",
            dt,
        ))

    name_w = max(len(r[0]) for r in rows)
    type_w = 8
    conf_w = 7
    print(f"{'file'.ljust(name_w)}  {'verdict'.ljust(type_w)}  {'conf'.ljust(conf_w)}  {'time'.rjust(5)}  detail")
    print("-" * (name_w + type_w + conf_w + 80))
    for name, verdict, conf, detail, dt in rows:
        print(f"{name.ljust(name_w)}  {verdict.ljust(type_w)}  {conf.ljust(conf_w)}  {dt:5.1f}s  {detail}")

    paystubs = sum(1 for r in rows if r[1] == "PAYSTUB")
    print(f"\n{paystubs}/{len(rows)} classified as pay stubs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
