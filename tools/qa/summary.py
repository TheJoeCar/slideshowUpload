"""Summarise capture.mjs output: summary.py <out-dir> (or pipe the JSON line into it)"""
import json, sys, glob, os
bad = 0
for f in sorted(glob.glob(os.path.join(sys.argv[1], "*.json"))) or ["-"]:
    try:
        reports = json.load(open(f) if f != "-" else sys.stdin)
    except Exception:
        print(os.path.basename(f), "unreadable:", open(f).read()[:300]); bad += 1; continue
    for r in reports:
        flag = ""
        n = r.get("ms", 3000)
        if not r.get("found"): flag = "  <-- NOT FOUND"
        elif r.get("leftoverFx"): flag = "  <-- LEFTOVER FX"
        elif r.get("fxEndedAfter", 0) > n + 400: flag = "  <-- hit the safety timeout (nominal %d)" % n
        if flag or r.get("errors"): bad += 1
        print(f'{r["name"]:12} ended@{r.get("fxEndedAfter")}  errors={r.get("errors")}{flag}')
print("problems:", bad)
