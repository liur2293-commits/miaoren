"""片語拆解 for the phrase cards, used by build_phrases.py.

Reads ../private/phrases/phrase-ety.txt (one line per phrase: terms|kind|text|source) and word-ety.txt (single words on the
cards that are not list words), and ../private/build/etym.json (the list words' etymology, already checked).
Each phrase card gets px = {'l': [{'t', 'k', 'x', 'o'?}], 'w': [{'t', 'k', 'x', 'o'?}]}:
  l = the card's phrases, each with its explanation (kind 拆: literal meaning + the particle's direction, a way to understand it,
      not etymology; kind 源: English Wiktionary says how the phrase came about, in o)
  w = the single words on the card (the handout's one-word synonyms, and the one content word of be + adjective + preposition)

python tools/phrase_ety.py --check    also checks that every Latin / Old English / French form quoted in a source column
                                      appears in the Wiktionary text fetched for that term (../private/build/phrase-wikt.json)
"""
import itertools, json, os, re, sys, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
PRIV = os.path.join(HERE, '..', '..', 'private')
KINDS = {'拆', '源', '單', '不明'}
# words that carry no meaning of their own in a unit: what is left is the unit's content word
FUNC = {'be', 'of', 'to', 'in', 'on', 'at', 'with', 'for', 'from', 'about', 'by', 'a', 'an', 'the', "one's", 'oneself', 'me', 'sb'}


def clean(a):
    """One handout alternative as a phrase: grammar labels and slots (+ sb, + Vrt, （婉轉說法）) taken off."""
    a = re.sub(r'（[^）]*）', '', a)
    a = re.sub(r'\((adv|adj|v|n|prep)\.\)', '', a)
    a = re.sub(r'\+ ?(sb|Vrt|Ving|N/Ving|N|名詞|子句.*|地方|大地方|人|小地方)\b.*$', '', a)
    return re.sub(r'\s+', ' ', a).strip(' .')


def alternatives(s):
    return [a for a in (clean(x) for x in s.split(' / ')) if a]


def expand(s):
    """Every spelling one handout alternative stands for: a/b choices, (optional) parts, '...' gaps."""
    s = re.sub(r'\s+', ' ', s.replace('...', '').replace(' sb', '')).strip().replace('make A into B', 'make into')
    variants = ['']
    for part in re.split(r'(\([^)]*\))', s):
        variants = [v + part[1:-1] for v in variants] + variants if part.startswith('(') else [v + part for v in variants]
    out = []
    for v in variants:
        for combo in itertools.product(*[t.split('/') for t in v.split(' ')]):
            out.append(re.sub(r'\s+', ' ', ' '.join(combo)).strip())
    return list(dict.fromkeys(out))


def read_lines(path, multi):
    table, bad = {}, []
    for n, line in enumerate(open(path, encoding='utf-8'), 1):
        line = line.rstrip('\n')
        if not line.strip() or line.startswith('#'):
            continue
        p = line.split('|')
        if len(p) != 4:
            bad.append(f'{os.path.basename(path)}:{n} needs 4 fields'); continue
        terms, k, x, o = (q.strip() for q in p)
        if k not in KINDS: bad.append(f'{os.path.basename(path)}:{n} kind {k}')
        if not x: bad.append(f'{os.path.basename(path)}:{n} empty')
        if k == '源' and not o: bad.append(f'{os.path.basename(path)}:{n} 源 without a source')
        e = {'k': k, 'x': x, **({'o': o} if o else {}), 'n': n}
        for t in terms.split(';') if multi else [terms]:
            if t in table: bad.append(f'{os.path.basename(path)}:{n} duplicate {t}')
            table[t] = e
    return table, bad


def lemma_ids(word, byw):
    for f in (word, word[:-1] if word.endswith('d') else None, word[:-2] if word.endswith('ed') else None,
              word[:-3] + 'e' if word.endswith('ing') else None, word[:-3] if word.endswith('ing') else None):
        if f and f in byw: return byw[f]
    return None


def attach(phrases, words):
    """Adds px to every phrase card. Returns a report: units without an explanation, lines never used, format errors."""
    lines, bad = read_lines(os.path.join(PRIV, 'phrases', 'phrase-ety.txt'), True)
    wlines, bad2 = read_lines(os.path.join(PRIV, 'phrases', 'word-ety.txt'), False)
    epath = os.path.join(PRIV, 'build', 'etym.json')
    etym = json.load(open(epath, encoding='utf-8')) if os.path.exists(epath) else {}
    byw = {}
    for c in words: byw.setdefault(c['w'].lower(), c['id'])
    used, wused, missing = set(), set(), []

    def word_entry(w):
        lw = w.lower()
        if lw in wlines:
            wused.add(lw); e = wlines[lw]
            return {'t': w, 'k': e['k'], 'x': e['x'], **({'o': e['o']} if 'o' in e else {})}
        i = byw.get(lw)
        if i is not None and str(i) in etym:
            e = etym[str(i)]
            return {'t': w, 'k': e['k'], 'x': e['x'], 'list': 1}
        return None

    for c in phrases:
        l, wl, seen_l, seen_w = [], [], set(), set()
        sides = alternatives(c['w']) + (alternatives(c['eq']) if c.get('eq') else [])
        for alt in sides:
            if alt in ('cash = money',):
                for w in ('cash', 'money'):
                    e = word_entry(w)
                    if e and w not in seen_w: wl.append(e); seen_w.add(w)
                continue
            units = expand(re.sub(r'^(decline|refuse|expect) \+ to Vrt$', r'\1', alt))
            if len(units) == 1 and ' ' not in units[0]:
                w = units[0]
                if w in ('at',): continue                          # 'at + 小地方': a preposition, not a word to learn
                e = word_entry(w)
                if e and w not in seen_w: wl.append(e); seen_w.add(w)
                elif not e: missing.append((c['pk'], w))
                continue
            hits = [(u, lines.get(u)) for u in units]
            found = [(u, e) for u, e in hits if e]
            for u, e in hits:
                if not e: missing.append((c['pk'], u))
            groups = {}
            for u, e in found: groups.setdefault(e['n'], (e, []))[1].append(u)
            for n, (e, us) in groups.items():
                if n in seen_l: continue
                seen_l.add(n); used.add(n)
                t = alt if len(groups) == 1 else ' / '.join(us)
                l.append({'t': t, 'k': e['k'], 'x': e['x'], **({'o': e['o']} if 'o' in e else {})})
            # be + adjective + preposition, verb + preposition: the one content word's own etymology
            for u in units[:1]:
                content = [t for t in u.split(' ') if t not in FUNC]
                if len(content) == 1:
                    i = lemma_ids(content[0].lower(), byw)
                    w = words[i]['w'] if i is not None else None
                    if w and w not in seen_w and str(i) in etym:
                        e = etym[str(i)]
                        wl.append({'t': w, 'k': e['k'], 'x': e['x'], 'list': 1}); seen_w.add(w)
        px = {}
        if l: px['l'] = l
        if wl: px['w'] = wl
        if px: c['px'] = px
    unused = sorted({e['n'] for e in lines.values()} - used)
    wunused = sorted(set(wlines) - wused)
    return {'bad': bad + bad2, 'missing': missing, 'unused': unused, 'wunused': wunused,
            'cards': sum(1 for c in phrases if 'px' in c), 'lines': sum(len(c.get('px', {}).get('l', [])) for c in phrases),
            'words': sum(len(c.get('px', {}).get('w', [])) for c in phrases)}


def check_sources():
    """Every foreign or old form quoted in a source column must appear in the fetched Wiktionary text for that term."""
    wk = json.load(open(os.path.join(PRIV, 'build', 'phrase-wikt.json'), encoding='utf-8'))
    def norm(s): return ''.join(ch for ch in unicodedata.normalize('NFD', s.lower()) if not unicodedata.combining(ch))
    rep = []
    for fname, multi, kind in (('phrase-ety.txt', True, 'phrases'), ('word-ety.txt', False, 'words')):
        table, _ = read_lines(os.path.join(PRIV, 'phrases', fname), multi)
        done = set()
        for t, e in table.items():
            if 'o' not in e or e['n'] in done: continue
            done.add(e['n'])
            terms = [k for k, v in table.items() if v['n'] == e['n']]
            # the entry fetched for the term itself, or for a longer handout phrase that led to the same page (make up for -> make up)
            ents = [v for k, v in wk[kind].items() if k in terms or v.get('title') in terms]
            src = norm(' '.join(json.dumps(v, ensure_ascii=False) for v in ents))
            for tok in re.findall(r"[A-Za-zÀ-ÿĀ-žǣǢȝȜþÞðÐæÆċġ'*-]{3,}", e['o']):
                tn = norm(tok).strip("*'-")
                if tn and tn not in src:
                    rep.append(f'{fname}:{e["n"]} {terms[0]}: {tok}')
    return rep


if __name__ == '__main__':
    if '--check' in sys.argv:
        r = check_sources()
        print('\n'.join(r) or 'all quoted forms found in the Wiktionary text')
        print(len(r), 'not found')
