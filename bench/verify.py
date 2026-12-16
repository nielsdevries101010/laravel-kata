#!/usr/bin/env python3
"""Equivalence gate: every target must return the expected output for every workload, variant and n.

    bench/verify.py http://localhost:8103                    check a target, exit 1 on any mismatch
    bench/verify.py http://localhost:8103 Php.nativeSum      check only the named workloads
    bench/verify.py http://127.0.0.1:8001 --write            record expected outputs from the PHP reference (variant a)
"""
import json
import pathlib
import sys
import urllib.request

SPEC = pathlib.Path(__file__).with_name("workloads.json")


def fetch(base, workload, variant, n):
    url = f"{base}/api/bench/{workload}/{variant}?n={n}"
    request = urllib.request.Request(url, headers={"Accept": "application/json", "Accept-Encoding": "identity"})
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.load(response)["output"]
    except (OSError, KeyError, ValueError) as error:  # OSError covers URLError and socket timeouts
        return f"<{type(error).__name__}: {error}>"


def main():
    base, write = sys.argv[1].rstrip("/"), "--write" in sys.argv
    only = [arg for arg in sys.argv[2:] if not arg.startswith("--")]
    spec = json.loads(SPEC.read_text())
    failures = 0
    for workload, definition in spec["workloads"].items():
        if only and workload not in only:
            continue
        for n in definition["n"]:
            if write:
                definition["expected"][str(n)] = fetch(base, workload, "a", n)
            expected = definition["expected"][str(n)]
            for variant in spec["variants"]:
                actual = fetch(base, workload, variant, n)
                ok = actual == expected
                failures += not ok
                print(f"{'ok  ' if ok else 'FAIL'} {workload}/{variant} n={n}" + ("" if ok else f"\n     expected {expected!r}\n     actual   {actual!r}"))
    if write and not failures:
        SPEC.write_text(json.dumps(spec, indent=4) + "\n")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
