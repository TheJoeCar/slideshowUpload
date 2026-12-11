"""usage: kfscan.py <path/to/view.js> "<first line of the block>" [playHeld|play]

List playHeld()/play() calls in a block of view.js whose keyframe list has <= 1 keyframe
or whose first/last keyframe is not at offset 0/1 (per property). Heuristic scanner."""
import re, sys

def scan(block, fname='playHeld'):
    i = 0; out = []; total = 0
    n = len(block)
    while True:
        i = block.find(fname + '(', i)
        if i < 0 or i >= n: break
        j = i + len(fname) + 1
        depth = 0; k = j
        # first argument ends at the top-level comma
        while k < n:
            c = block[k]
            if c in '([{': depth += 1
            elif c in ')]}': depth -= 1
            elif c in '\'"':
                q = c; k += 1
                while k < n and block[k] != q:
                    if block[k] == '\\': k += 1
                    k += 1
            elif c == '`':
                k = skip_template(block, k)
            elif c == ',' and depth == 0: break
            k += 1
        rest = block[k+1:].lstrip()
        line = block.count('\n', 0, i) + 1
        total += 1
        if not rest.startswith('['):
            out.append((line, 'NOT-ARRAY', re.sub(r'\s+', ' ', block[i:i+140])))
            i = k; continue
        j2 = k + 1 + (len(block[k+1:]) - len(rest))
        e = match(block, j2)
        arr = block[j2:e+1]
        out.append((line, 'kf', arr))
        i = e
    return total, out

def skip_template(s, k):
    # s[k] == '`'
    k += 1; depth = 0
    while k < len(s):
        c = s[k]
        if c == '\\': k += 2; continue
        if c == '`' and depth == 0: return k
        if c == '$' and k + 1 < len(s) and s[k+1] == '{':
            k += 2; d = 1
            while k < len(s) and d:
                if s[k] == '{': d += 1
                elif s[k] == '}': d -= 1
                elif s[k] == '`': k = skip_template(s, k)
                elif s[k] in '\'"':
                    q = s[k]; k += 1
                    while k < len(s) and s[k] != q:
                        if s[k] == '\\': k += 1
                        k += 1
                k += 1
            continue
        k += 1
    return k

def match(s, j):
    depth = 0; k = j
    while k < len(s):
        c = s[k]
        if c in '([{': depth += 1
        elif c in ')]}': depth -= 1
        elif c in '\'"':
            q = c; k += 1
            while k < len(s) and s[k] != q:
                if s[k] == '\\': k += 1
                k += 1
        elif c == '`': k = skip_template(s, k)
        if depth == 0: return k
        k += 1
    return k

if __name__ == '__main__':
    path, start_marker = sys.argv[1], sys.argv[2]
    s = open(path).read()
    a = s.index(start_marker); b = s.index('\n  };', a)
    block = s[a:b]
    base = s.count('\n', 0, a)
    for fname in ('playHeld', 'play'):
        total, items = scan(block, fname)
        print(f'--- {fname}: {total} calls')
        for line, kind, val in items:
            if kind != 'kf': print('  ??', base + line, val); continue
            # keyframe objects at depth 1
            objs = []; depth = 0; cur = None; k = 0
            txt = val
            while k < len(txt):
                c = txt[k]
                if c in '([{': depth += 1
                elif c in ')]}': depth -= 1
                elif c in '\'"':
                    q = c; k += 1
                    while k < len(txt) and txt[k] != q:
                        if txt[k] == '\\': k += 1
                        k += 1
                elif c == '`': k = skip_template(txt, k)
                elif c == '{' : pass
                if c == '{' and depth == 2 and cur is None: cur = k
                if c == '}' and depth == 1 and cur is not None:
                    objs.append(txt[cur:k+1]); cur = None
                k += 1
            spread = '...' in re.sub(r'`[^`]*`', '', val)
            first, last = objs[0] if objs else '', objs[-1] if objs else ''
            fo = re.search(r'offset:\s*([0-9.]+)', first); lo = re.search(r'offset:\s*([0-9.]+)', last)
            note = []
            if len(objs) <= 1: note.append('SINGLE')
            if spread: note.append('SPREAD')
            if fo: note.append('first@' + fo.group(1))
            if lo: note.append('last@' + lo.group(1))
            # properties missing from first/last keyframe
            props = set(re.findall(r'(?:^|[{,\s])([a-zA-Z]+):\s', re.sub(r'`[^`]*`', 'T', val)))
            props -= {'offset', 'easing', 'composite'}
            miss_first = {p for p in props if not re.search(r'[{,\s]' + p + r':\s', first)}
            miss_last = {p for p in props if not re.search(r'[{,\s]' + p + r':\s', last)}
            if miss_first: note.append('first lacks ' + ','.join(sorted(miss_first)))
            if miss_last: note.append('last lacks ' + ','.join(sorted(miss_last)))
            if note:
                print(f'  {base + line:5d}  ' + ' '.join(note) + '   ' + re.sub(r'\s+', ' ', val)[:260])
