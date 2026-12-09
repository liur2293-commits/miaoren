"""Build private/build/cards.json (outside the public repo) from the 40-unit CSV.

python tools/build_data.py            (run from app/)

- Merges rows that share a headword (same word, different part of speech) into one card; `src` keeps every source row.
- Fixes the known errors listed at the end of 統測高頻40課單字.md; each fixed card carries `fix` with a note.
- `conf`: look-alike words (edit distance <= 2, both >= 5 letters, similarity >= 0.75).
- `fam`: the subset of `conf` that shares a root (e.g. advice/advise, accuracy/accurate).
- Shorter meanings: private/meanings_simplify.txt replaces the senses of the words it lists (near-synonyms such as
  粗魯的/粗暴的 merged into one, different meanings kept), and the same Chinese under two parts of speech becomes one
  sense ((v.) 治療 (n.) 治療 -> (v. n.) 治療). `zhAll` keeps every meaning, old and new, whenever it differs from what is
  shown: the app checks it so that no wrong choice shares a meaning with the answer.
"""
import csv, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CSV = os.path.join(HERE, '..', '..', '統測高頻40課單字.csv')
OUT = os.path.join(HERE, '..', '..', 'private', 'build', 'cards.json')  # private: never inside the public repo
SIMPLIFY = os.path.join(HERE, '..', '..', 'private', 'meanings_simplify.txt')


# Source errors, corrected here and noted on the card (the original files stay untouched).
ERRATA = {
    'united': ('pos', 'n.', 'adj.', '原卡詞性標為 (n.)，依中文「聯合的」改為 (adj.)'),
    'unique': ('pos', 'n.', 'adj.', '原卡詞性標為 (n.)，依中文「獨一無二的」改為 (adj.)'),
    'mildly': ('pos', 'adj.', 'adv.', '原卡詞性標為 (adj.)，依中文「溫和地」改為 (adv.)'),
    'professional': ('dedupe', None, None, '原卡把「(n.) 專業人士」寫了兩次，合併為一次'),
    'visible': ('note', None, None, '原卡詞性少了括號，已正常解析'),
    'object': ('note', None, None, '原卡 (n.) 後少一個空格，已正常解析'),
}

SUFFIX_TAILS = set('''e s ce se cy te t y ty ity ive ion sion tion ation ment ness ly al ally er or ist ism ize ise ous ful less able
ible ance ence ant ent ate ure ic ical ics ing ed de on ve ial ia ian ary ory ery age ify fy en dom ship hood ward an d ty ies ied'''.split())


def parse_senses(text):
    """'(v.) 甲；乙 (n.) 丙' -> [{'pos':'v.','zh':['甲','乙']}, {'pos':'n.','zh':['丙']}]"""
    text = text.strip()
    out, pos, i = [], None, 0
    matches = list(re.finditer(r'\(\s*([a-z.\s]+?)\s*\)|^([a-z]+\.(?:\s*[a-z]+\.)*)(?=\s)', text))
    for k, m in enumerate(matches):
        tag = (m.group(1) or m.group(2)).strip()
        tag = re.sub(r'\s+', ' ', tag)
        end = matches[k + 1].start() if k + 1 < len(matches) else len(text)
        body = text[m.end():end].strip()
        zh = [z.strip() for z in re.split(r'[；;]', body) if z.strip()]
        out.append({'pos': tag, 'zh': zh})
    if not out:
        raise ValueError(f'no part of speech in: {text!r}')
    return out


def read_rows(path=CSV):
    with open(path, encoding='utf-8-sig') as f:
        return list(csv.DictReader(f))


def read_simplify(path=SIMPLIFY):
    """'word|(v. n.) 計劃' lines -> {'word': senses}; '#' starts a comment."""
    table = {}
    if not os.path.exists(path):
        return table
    with open(path, encoding='utf-8') as f:
        for n, line in enumerate(f, 1):
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            w, _, text = line.partition('|')
            w = w.strip()
            if not text or w in table:
                raise ValueError(f'{path}:{n}: bad or repeated line: {line!r}')
            table[w] = parse_senses(text)
    return table


def merge_same(senses):
    """The same Chinese under two parts of speech becomes one sense: (v.) 治療 (n.) 治療 -> (v. n.) 治療."""
    out = []
    for s in senses:
        for o in out:
            if o['zh'] == s['zh']:
                o['pos'] = ' '.join(dict.fromkeys(o['pos'].split() + s['pos'].split()))
                break
        else:
            out.append({'pos': s['pos'], 'zh': list(s['zh'])})
    return out


def simplify(cards, table):
    by = {c['w']: c for c in cards}
    unknown = sorted(set(table) - set(by))
    if unknown:
        raise ValueError(f'meanings_simplify.txt lists words that are not cards: {unknown}')
    for c in cards:
        full = list(dict.fromkeys(z for s in c['senses'] for z in s['zh']))
        c['senses'] = merge_same(table.get(c['w'], c['senses']))
        shown = list(dict.fromkeys(z for s in c['senses'] for z in s['zh']))
        every = list(dict.fromkeys(full + shown))
        if every != shown:
            c['zhAll'] = every
    return cards


def lev(a, b):
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def same_family(a, b):
    n = 0
    while n < min(len(a), len(b)) and a[n] == b[n]:
        n += 1
    if n < 4:
        return False
    ta, tb = a[n:], b[n:]
    ok = lambda t: t == '' or t in SUFFIX_TAILS
    return ok(ta) and ok(tb)


def build(rows):
    cards, by = [], {}
    for r in rows:
        w = r['單字'].strip()
        unit = int(re.search(r'\d+', r['課']).group())
        senses = parse_senses(r['詞性與中文'])
        src = {'unit': unit, 'n': int(r['序號']), 'raw': r['詞性與中文']}
        if w not in by:
            by[w] = {'id': len(cards), 'w': w, 'unit': unit, 'senses': [], 'src': [], 'conf': [], 'fam': []}
            cards.append(by[w])
        c = by[w]
        c['senses'].extend(senses)
        c['src'].append(src)
    for w, (kind, old, new, note) in ERRATA.items():
        c = by[w]
        if kind == 'pos':
            for s in c['senses']:
                if s['pos'] == old:
                    s['pos'] = new
        elif kind == 'dedupe':
            seen, keep = set(), []
            for s in c['senses']:
                key = (s['pos'], tuple(s['zh']))
                if key not in seen:
                    seen.add(key); keep.append(s)
            c['senses'] = keep
        c['fix'] = note
    words = [c['w'] for c in cards]
    for i, a in enumerate(words):
        for j in range(i + 1, len(words)):
            b = words[j]
            if min(len(a), len(b)) < 5 or abs(len(a) - len(b)) > 2:
                continue
            d = lev(a, b)
            if d <= 2 and 1 - d / max(len(a), len(b)) >= 0.75:
                cards[i]['conf'].append(j); cards[j]['conf'].append(i)
                if same_family(a, b):
                    cards[i]['fam'].append(j); cards[j]['fam'].append(i)
    return cards


def main():
    cards = simplify(build(read_rows()), read_simplify())
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(cards, f, ensure_ascii=False, separators=(',', ':'))
    pairs = sum(len(c['conf']) for c in cards) // 2
    fam = sum(len(c['fam']) for c in cards) // 2
    print(f'{len(cards)} cards from {sum(len(c["src"]) for c in cards)} rows; {pairs} look-alike pairs ({fam} same-root);'
          f' {sum("zhAll" in c for c in cards)} with shorter meanings -> {OUT}')


if __name__ == '__main__':
    sys.exit(main())
