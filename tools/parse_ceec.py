"""大考中心《高中英文參考詞彙表》(111學年度起適用, 109年7月) -> {word: level 1-6}, for tools/lexis.py.

python tools/parse_ceec.py        (from app/; needs pdftotext)
Reads ../private/source/ceec111.pdf (https://www.ceec.edu.tw/xmdoc?xsmsid=0K213553204833715309, copyright CEEC: kept out
of the public repo) and writes ../private/build/ceec.json. The alphabetical appendix lists 'tame adj./v. 3'; entries
split over lines ('they (them, their,' / 'theirs, themselves)' / 'pron. 1') are joined.
"""
import json, os, re, subprocess, sys
from itertools import product

HERE = os.path.dirname(os.path.abspath(__file__))
PDF = os.path.join(HERE, '..', '..', 'private', 'source', 'ceec111.pdf')
out = os.path.join(HERE, '..', '..', 'private', 'build', 'ceec.json')
POS = r'(?:n|v|adj|adv|prep|conj|pron|art|aux|int|num|det|interj|abbr)\.?'
LINE = re.compile(r'^(.+?)\s+(\(?' + POS + r'\)?(?:\s*/\s*\(?' + POS + r'\)?)*)\s+([1-6])$')


def expand(head):
    words = set()
    m = re.fullmatch(r'(\w+)\s*\(([^)]*,[^)]*)\)', head.strip())
    if m:                                   # 'he (him, his, himself)' -> he, him, his, himself
        return {m.group(1).lower(), *[x.strip().lower() for x in m.group(2).split(',') if x.strip()]}
    for part in head.split('/'):
        part = part.strip()
        if not part:
            continue
        pieces = re.split(r'(\([^)]*\))', part)
        opts = [[p[1:-1], ''] if p.startswith('(') else [p] for p in pieces]
        for combo in product(*opts):
            w = re.sub(r'\s+', ' ', ''.join(combo)).strip().lower()
            if w:
                words.add(w)
    return words


lines = subprocess.run(['pdftotext', '-raw', '-enc', 'UTF-8', PDF, '-'], capture_output=True).stdout.decode('utf-8', 'replace').split('\f')
table, n, carry, counts = {}, 0, '', {}
POSLINE = re.compile(r'^\(?' + POS + r'\)?(?:\s*/\s*\(?' + POS + r'\)?)*\s+[1-6]$')
for page in lines:
    page = [l.replace('’', "'").strip() for l in page.splitlines()]
    for k, line in enumerate(page):
        if not line:
            continue
        full = (carry + ' ' + line).strip() if carry else line
        nxt = page[k + 1] if k + 1 < len(page) else ''
        if re.fullmatch(r'[1-6]', nxt) and LINE.match(full + ' ' + nxt):
            carry = full            # 'anywhere/anyplace adv.' + '2'
            continue
        if re.fullmatch(r"[A-Za-z][A-Za-z'/ -]*", full) and POSLINE.match(nxt):
            carry = full            # 'everyone/everybody' + 'pron. 1'
            continue
        m = LINE.match(full)
        if m:
            lv = int(m.group(3))
            n += 1
            counts[lv] = counts.get(lv, 0) + 1
            for w in expand(m.group(1)):
                table[w] = min(lv, table.get(w, 9))
            carry = ''
        elif (full.endswith('/') or full.endswith(',') or '(' in full and ')' not in full) and len(full) < 60:
            carry = full            # entry split over lines: 'they (them, their,' + 'theirs, themselves)' + 'pron. 1'
        elif re.fullmatch(r"[A-Za-z][\w' ]*\([^)]*\)", full) and len(full) < 60:
            carry = full
        else:
            carry = ''
if n < 5900: sys.exit(f'only {n} entries parsed')
print('entries', n, 'per level', dict(sorted(counts.items())), 'words', len(table))
json.dump(table, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=0, sort_keys=True)
