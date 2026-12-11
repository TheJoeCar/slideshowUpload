"""Print HEAD/TAIL/END problems from audit.mjs output: audit-report.py <json-file>"""
import json, sys
d = json.load(open(sys.argv[1]))
nb = 0
for r in d:
    head, tail = r.get('head') or [], r.get('tail') or []
    nb += len(head) + len(tail)
    print(f"== {r['name']}  animations={r.get('animations')}  head={len(head)} tail={len(tail)}")
    for x in head: print("   HEAD " + x)
    for x in tail: print("   TAIL " + x)
    e = r.get('end')
    if isinstance(e, str): print("   END  " + e); nb += 1
    elif e:
        for s in e['slides']:
            ok = s['transform'] in ('none', 'matrix(1, 0, 0, 1, 0, 0)') and s['opacity'] == '1' and s['filter'] in ('none',) and s['clipPath'] == 'none' and s['anims'] == 0
            nb += 0 if ok else 1
            print(("   end ok   " if ok else "   END BAD ") + json.dumps(s))
        if e['running'] or e['fx']:
            nb += 1; print("   END BAD  " + json.dumps(e))
# A visible second slide and pre-built pieces are normal: prepareNext() lays the
# next slide out under the current one
if e['slides'] and len(e['slides']) > 1 and any(s['anims'] for s in e['slides'][1:]):
    print("   NOTE     next slide already laid out, still animating:", json.dumps(e['slides'][1:]))
print("TOTAL ISSUES", nb)
