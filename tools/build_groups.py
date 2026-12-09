"""Word families and keep-apart lists for choosing new words (replaces learning by lesson).

python tools/build_groups.py           (from app/; reads ../private/build/cards.json and groups-review.json)
Writes ../private/build/groups.json, which tools/encrypt.mjs merges into the cards:
  g      family number; families are learned in this order (a family with a word already learned goes first, in the app)
  gi     place inside the family, base word first
  fam    the other words of the family (shown on the learn card; never random wrong choices)
  apart  words not to be learned within 3 days of this one: look-alikes outside the family, near-synonyms (a shared
         Chinese meaning) outside the family, same-family words of the same part of speech that differ by a suffix
         (considerable/considerate), antonyms and confusables from the review, and words sharing a root behind
         different prefixes (contain/maintain/obtain)
  cat    kinds of thing (feelings, jobs, food ...): at most one new word of a kind per day
  rt     [root, meaning] for words sharing a real root (root_show in the review); shown on the learn card and stats page

Families come from affix rules (Bauer & Nation 1993 word families: a base and the derived forms a learner can understand
without learning each separately), then the hand review in groups-review.json cuts opaque links (custom/customer) and
adds the ones the rules miss (succeed/success).
"""
import json, os, random, sys
from collections import defaultdict, deque

HERE = os.path.dirname(os.path.abspath(__file__))
PRIV = os.path.join(HERE, '..', '..', 'private', 'build')

SUF = ['s', 'es', 'ed', 'ing', 'er', 'or', 'ar', 'ist', 'ian', 'ess', 'ee', 'ness', 'ment', 'tion', 'sion', 'ion', 'ation', 'ition',
       'ity', 'ty', 'ance', 'ence', 'ancy', 'ency', 'al', 'ial', 'ical', 'ic', 'ive', 'ative', 'ous', 'ious', 'ful', 'less', 'able',
       'ible', 'ly', 'y', 'ish', 'ize', 'ise', 'en', 'ify', 'fy', 'ward', 'hood', 'ship', 'dom', 'ism', 'age', 'ery', 'ry', 'ure',
       'ant', 'ent', 'ary', 'ory', 'ate', 'ally', 'ically', 'ily', 'iness', 'ied', 'ier', 'ies', 'ability', 'ibility', 'ivity',
       'ization', 'alist', 'ings']
# (end of the base, end of the derived word) for spelling changes
STEM = [('de', 'sion'), ('it', 'ission'), ('ceive', 'ception'), ('ceive', 'ceipt'), ('ain', 'anation'), ('ounce', 'unciation'),
        ('ain', 'enance'), ('ibe', 'iption'), ('ume', 'umption'), ('ify', 'ification'), ('ble', 'bility'), ('ble', 'bly'),
        ('ent', 'ence'), ('ent', 'ency'), ('ant', 'ance'), ('ant', 'ancy'), ('ieve', 'ief'), ('ove', 'oof'), ('oose', 'oice'),
        ('ong', 'ength'), ('ate', 'acy'), ('ise', 'ice'), ('ate', 'ant'), ('ue', 'uit'), ('lve', 'lution'), ('ue', 'ument'),
        ('y', 'ic'), ('y', 'ical'), ('y', 'ious'), ('ion', 'ious'), ('tion', 'tious'), ('ain', 'aint'), ('s', 'al'),
        ('ire', 'isition'), ('nd', 'nsion'), ('ose', 'osition'), ('er', 'erence'), ('ism', 'istic'), ('asm', 'astic'),
        ('asis', 'asize'), ('er', 'ical'), ('y', 'ily'), ('e', 'ing'), ('le', 'ly'), ('ic', 'ically'), ('ate', 'ation'),
        ('ize', 'ization'), ('ight', 'ighten'), ('ive', 'ivity'), ('ate', 'ator'), ('ute', 'ution'), ('ent', 'ential'),
        ('ence', 'ential')]
NEG = ('un', 'in', 'im', 'il', 'ir', 'dis', 'non')
APART_SHARED_MEANING = True


def main_pos(c):
    return c['senses'][0]['pos'].split()[0]


def auto_links(W):
    links = set()
    for b in W:
        for s in SUF:
            if b.endswith(s) and len(b) > len(s) + 2:
                st = b[:-len(s)]
                for a in (st, st + 'e', st[:-1] if len(st) > 3 and st[-1] == st[-2] else None,
                          (st[:-1] + 'y') if st.endswith('i') else None, st + 'le' if s == 'ly' else None):
                    if a and a != b and a in W:
                        links.add((a, b))
        for x, y in STEM:
            if b.endswith(y) and len(b) > len(y) + 1:
                a = b[:-len(y)] + x
                if a != b and a in W:
                    links.add((a, b))
    return links


def build(cards, review):
    W = {c['w']: c for c in cards}
    unknown = set()

    def known(*ws):
        bad = [w for w in ws if w not in W]
        unknown.update(bad)
        return not bad

    links = auto_links(W)
    cuts = {frozenset(p) for p in review.get('cut', [])}
    links = {l for l in links if frozenset(l) not in cuts}
    for a, b in review.get('join', []):
        if known(a, b):
            links.add((a, b))

    par = {w: w for w in W}

    def find(x):
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    for a, b in links:
        par[find(b)] = find(a)
    groups = defaultdict(list)
    for w in W:
        groups[find(w)].append(w)

    # order inside a family: base words (nothing derives them) first, then what derives from them
    kids, has_parent = defaultdict(list), set()
    for a, b in links:
        kids[a].append(b)
        has_parent.add(b)
    fams = []
    for g in groups.values():
        roots = sorted([w for w in g if w not in has_parent], key=lambda w: (len(w), w)) or sorted(g, key=lambda w: (len(w), w))[:1]
        seen, order, q = set(), [], deque(roots)
        while q:
            w = q.popleft()
            if w in seen:
                continue
            seen.add(w)
            order.append(w)
            q.extend(sorted(kids[w], key=lambda x: (len(x), x)))
        order += sorted([w for w in g if w not in seen], key=lambda w: (len(w), w))
        fams.append(order)
    # learning order between families: fixed, but unrelated to the lessons
    fams.sort(key=lambda f: f[0])
    random.Random(20261205).shuffle(fams)

    fam_of = {}
    for gi, f in enumerate(fams):
        for i, w in enumerate(f):
            fam_of[w] = (gi, i)
    same = lambda a, b: fam_of[a][0] == fam_of[b][0]

    apart = defaultdict(set)
    why = defaultdict(set)

    def keep_apart(a, b, reason):
        if a == b:
            return
        apart[a].add(b)
        apart[b].add(a)
        why[frozenset((a, b))].add(reason)

    by_id = {c['id']: c for c in cards}
    for c in cards:                                   # look-alikes outside the family
        for o in c['conf']:
            w2 = by_id[o]['w']
            if not same(c['w'], w2):
                keep_apart(c['w'], w2, 'look-alike')
    for f in fams:                                    # same family, same part of speech, not a negating prefix
        for i, a in enumerate(f):
            for b in f[i + 1:]:
                if main_pos(W[a]) != main_pos(W[b]):
                    continue
                if any(b == p + a or a == p + b for p in NEG):
                    continue
                keep_apart(a, b, 'same family and part of speech')
    if APART_SHARED_MEANING:                          # near-synonyms outside the family
        by_zh = defaultdict(set)
        for c in cards:
            for z in c.get('zhAll') or [z for s in c['senses'] for z in s['zh']]:   # every meaning, not only the shorter ones shown
                by_zh[z].add(c['w'])
        for z, ws in by_zh.items():
            ws = sorted(ws)
            for i, a in enumerate(ws):
                for b in ws[i + 1:]:
                    if not same(a, b):
                        keep_apart(a, b, 'shares the meaning ' + z)
    for a, b in review.get('apart', []):
        if a in W and b in W:
            keep_apart(a, b, 'antonym or confusable (review)')
    for root, ws in review.get('roots', {}).items():
        ws = [w for w in ws if known(w)]
        for i, a in enumerate(ws):
            for b in ws[i + 1:]:
                keep_apart(a, b, 'root ' + root)

    cat = defaultdict(list)
    for name, ws in review.get('sets', {}).items():
        for w in ws:
            if known(w):
                cat[w].append(name)

    root = {}
    for r in review.get('root_show', []):
        ws = [w for w in r['w'] if known(w)]
        for w in ws:
            if w in root:
                raise SystemExit(f'{w} is in two shown roots')
            root[w] = [r['r'], r['zh']]
        for i, a in enumerate(ws):           # the learn card says these come at least 3 days apart
            for b in ws[i + 1:]:
                keep_apart(a, b, 'root ' + r['r'])

    out = {}
    for c in cards:
        w = c['w']
        gi, i = fam_of[w]
        out[str(c['id'])] = {
            'g': gi, 'gi': i,
            'fam': [W[x]['id'] for x in fams[gi] if x != w],
            'apart': sorted(W[x]['id'] for x in apart[w]),
            'cat': cat.get(w, []),
        }
        if w in root:
            out[str(c['id'])]['rt'] = root[w]
    reasons = {' / '.join(sorted(k)): sorted(v) for k, v in why.items()}
    return out, fams, reasons, sorted(unknown)


if __name__ == '__main__':
    cards = json.load(open(os.path.join(PRIV, 'cards.json'), encoding='utf-8'))
    review = json.load(open(os.path.join(PRIV, 'groups-review.json'), encoding='utf-8'))
    out, fams, reasons, unknown = build(cards, review)
    json.dump(out, open(os.path.join(PRIV, 'groups.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump({'families': [f for f in fams if len(f) > 1], 'apart': reasons},
              open(os.path.join(PRIV, 'groups-report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    multi = [f for f in fams if len(f) > 1]
    n_apart = sum(len(v['apart']) for v in out.values()) // 2
    print(f'{len(fams)} families ({len(multi)} with 2+ words, covering {sum(map(len, multi))} words); '
          f'{n_apart} keep-apart pairs; {sum(1 for v in out.values() if v["cat"])} words in a kind set')
    if unknown:
        print('not in the word list (ignored):', ', '.join(unknown))
    if '--show' in sys.argv:
        for f in multi:
            print(' | '.join(f'{w}({main_pos(cards[[c["w"] for c in cards].index(w)])})' for w in f))
