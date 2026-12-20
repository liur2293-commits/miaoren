"""Check the mock reading tests and find which list words they use.

python tools/build_reading.py            (from app/; reads ../private/reading/r*.json and ../private/build/cards.json)
python tools/build_reading.py --report   (also prints every matched word with its meaning, to check the sense by hand)
Writes ../private/build/reading.json, which tools/encrypt.mjs puts in the bundle.

A test file:
  id       "r01"
  unlock   about how many learned words it is written for (100, 200 ...): sorts the tests; the app opens a test by coverage
  glossary {base form: 中文} for every word that is neither a list word nor CEEC level 1-2 (shown after the test)
  topics   short Chinese topic line shown in the list
  nomark   word forms not to mark as list words because the passage uses another sense ("found" as the past of find)
  parts    [{kind: "cloze" | "reading", lead, body: [block], qs: [question]}]
  block    {"p": text} paragraph, {"h": text} heading, {"ul": [text]} bullets, {"table": {"head": [..], "rows": [[..]]}},
           {"chat": [[name, line], ..]}; a cloze blank is written [[n]] with n the question number inside the test
  question {q: stem (reading only), opts: [4 options], ans: index of the right option, why: Chinese explanation,
            fixed: true to keep the option order (options that refer to each other)}
Every word form that matches a list word becomes a mark [form, card id]; the app underlines it after the test
when that word is learned.

Word lookup (lx): every word a test shows can be tapped in the app (to mark it 不會 and see its meaning after the test).
Each test gets lx = {word form (lower case): entry}: a card id (number) for a list word, "g <base form>" for a word in the
test's glossary, "b <base form>" for a word in ../private/reading/gloss-basic.json (CEEC 1-2 basic words and the few other
words a test leaves unglossed, written for this purpose: a general meaning, not the sense of one sentence; tools/encrypt.mjs
puts the file in the bundle as gloss), or "n" for a name.

Coverage (tools/lexis.py): the passages' words are sorted into always known (CEEC 大考 level 1-2, names, words glossed in
place like real 統測 papers do), list words (known once learned in the app) and hard words (CEEC 3-6 or beyond, not on the
list: never counted as known). Each test gets cov = {n, fixed, cards: [[id, count]]} and hard = [[word, 中文]]; the app
opens a test when the list words not yet learned make up at most 2% of its words. Real 111-115 統測 and 111-114 模考
passages, profiled the same way, stay near 94% even with all 1693 words learned, so tests are written to that profile:
the report prints it per passage and flags a passage outside the real range.
"""
import glob, hashlib, json, os, re, sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import lexis

HERE = os.path.dirname(os.path.abspath(__file__))
PRIV = os.path.join(HERE, '..', '..', 'private')

# irregular forms of list words (only forms whose base is a list word are used)
IRREG = {
    'threw': 'throw', 'thrown': 'throw', 'overcame': 'overcome', 'arose': 'arise', 'arisen': 'arise', 'bent': 'bend',
    'bore': 'bear', 'borne': 'bear', 'shone': 'shine', 'fed': 'feed', 'withdrew': 'withdraw', 'withdrawn': 'withdraw',
    'forbade': 'forbid', 'forbidden': 'forbid', 'sought': 'seek', 'caught': 'catch', 'taught': 'teach', 'fought': 'fight',
    'brought': 'bring', 'bought': 'buy', 'thought': 'think', 'built': 'build', 'sent': 'send', 'spent': 'spend',
    'lent': 'lend', 'kept': 'keep', 'slept': 'sleep', 'swept': 'sweep', 'wept': 'weep', 'lost': 'lose', 'paid': 'pay',
    'laid': 'lay', 'sold': 'sell', 'told': 'tell', 'held': 'hold', 'stood': 'stand', 'understood': 'understand',
    'won': 'win', 'drew': 'draw', 'drawn': 'draw', 'grew': 'grow', 'grown': 'grow', 'blew': 'blow', 'blown': 'blow',
    'flew': 'fly', 'flown': 'fly', 'knew': 'know', 'known': 'know', 'shot': 'shoot', 'fell': 'fall', 'fallen': 'fall',
    'beaten': 'beat', 'forgot': 'forget', 'forgotten': 'forget', 'forgave': 'forgive', 'forgiven': 'forgive',
    'gave': 'give', 'given': 'give', 'took': 'take', 'taken': 'take', 'ate': 'eat', 'eaten': 'eat', 'saw': 'see',
    'seen': 'see', 'went': 'go', 'gone': 'go', 'came': 'come', 'became': 'become', 'began': 'begin', 'begun': 'begin',
    'drank': 'drink', 'drunk': 'drink', 'sang': 'sing', 'sung': 'sing', 'swam': 'swim', 'swum': 'swim', 'rang': 'ring',
    'rung': 'ring', 'sank': 'sink', 'sunk': 'sink', 'spoke': 'speak', 'spoken': 'speak', 'broke': 'break',
    'broken': 'break', 'wrote': 'write', 'written': 'write', 'drove': 'drive', 'driven': 'drive', 'rode': 'ride',
    'ridden': 'ride', 'rose': 'rise', 'risen': 'rise', 'struck': 'strike', 'stuck': 'stick', 'dug': 'dig', 'hung': 'hang',
    'meant': 'mean', 'met': 'meet', 'led': 'lead', 'fled': 'flee', 'bled': 'bleed', 'bred': 'breed', 'chose': 'choose',
    'chosen': 'choose', 'stole': 'steal', 'stolen': 'steal', 'shook': 'shake', 'shaken': 'shake', 'hid': 'hide',
    'hidden': 'hide', 'bit': 'bite', 'bitten': 'bite', 'slid': 'slide', 'lit': 'light', 'spun': 'spin', 'swung': 'swing',
    'froze': 'freeze', 'frozen': 'freeze', 'woke': 'wake', 'woken': 'wake', 'wore': 'wear', 'worn': 'wear',
    'tore': 'tear', 'torn': 'tear', 'dealt': 'deal', 'felt': 'feel', 'left': 'leave', 'mistook': 'mistake',
    'mistaken': 'mistake', 'undertook': 'undertake', 'undertaken': 'undertake', 'oversaw': 'oversee',
    'overseen': 'oversee', 'withheld': 'withhold', 'upheld': 'uphold', 'foresaw': 'foresee', 'foreseen': 'foresee',
    'underwent': 'undergo', 'undergone': 'undergo', 'overtook': 'overtake', 'overtaken': 'overtake', 'misled': 'mislead',
    'strove': 'strive', 'striven': 'strive', 'wound': 'wind', 'sewn': 'sew', 'sown': 'sow', 'shrank': 'shrink',
    'shrunk': 'shrink', 'stung': 'sting', 'clung': 'cling', 'flung': 'fling', 'swore': 'swear', 'sworn': 'swear',
    'bade': 'bid', 'leapt': 'leap', 'dreamt': 'dream', 'burnt': 'burn', 'spilt': 'spill', 'spoilt': 'spoil',
    'knelt': 'kneel', 'crept': 'creep', 'wove': 'weave', 'woven': 'weave', 'bound': 'bind', 'ground': 'grind',
    'children': 'child', 'men': 'man', 'women': 'woman', 'people': 'person', 'feet': 'foot', 'teeth': 'tooth', 'mice': 'mouse',
    'better': 'good', 'best': 'good', 'worst': 'bad', 'lives': 'life', 'knives': 'knife', 'leaves': 'leaf', 'halves': 'half',
    'wives': 'wife', 'thieves': 'thief', 'shelves': 'shelf', 'wolves': 'wolf', 'crises': 'crisis', 'analyses': 'analysis',
    'phenomena': 'phenomenon', 'criteria': 'criterion', 'media': 'medium',
}


def load_cards():
    cards = json.load(open(os.path.join(PRIV, 'build', 'cards.json'), encoding='utf-8'))
    return cards, {c['w'].lower(): c for c in cards}


def lemma(tok, byw):
    """List card for a word form, or None. Exact match first, then regular endings, then irregular forms."""
    t = tok.lower().replace('’', "'")
    t = re.sub(r"'s$", '', t)
    if t in byw: return byw[t]
    c = []
    if t.endswith('ies'): c.append(t[:-3] + 'y')
    if t.endswith('es'): c.append(t[:-2])
    if t.endswith('s') and not t.endswith('ss'): c.append(t[:-1])
    if t.endswith('ied'): c.append(t[:-3] + 'y')
    if t.endswith('ed'): c += [t[:-2], t[:-1]] + ([t[:-3]] if len(t) > 4 and t[-3] == t[-4] else [])
    if t.endswith('ing'): c += [t[:-3], t[:-3] + 'e'] + ([t[:-4]] if len(t) > 5 and t[-4] == t[-5] else [])
    for x in c:
        if x in byw: return byw[x]
    adj = []
    if t.endswith('ier') or t.endswith('iest'): adj.append(re.sub(r'i(er|est)$', 'y', t))
    if t.endswith('er'): adj += [t[:-2], t[:-1]] + ([t[:-3]] if len(t) > 4 and t[-3] == t[-4] else [])
    if t.endswith('est'): adj += [t[:-3], t[:-2]] + ([t[:-4]] if len(t) > 5 and t[-4] == t[-5] else [])
    for x in adj:
        if x in byw and any('adj' in s.get('pos', '') for s in byw[x]['senses']): return byw[x]
    if t in IRREG and IRREG[t] in byw: return byw[IRREG[t]]
    return None


def texts(test):
    """Every English text shown in a test, in order."""
    for part in test['parts']:
        for b in part['body']:
            if 'p' in b: yield b['p']
            if 'h' in b: yield b['h']
            for x in b.get('ul', []): yield x
            if 'table' in b:
                yield from b['table'].get('head', [])
                for r in b['table']['rows']: yield from r
            for name, line in b.get('chat', []): yield name; yield line
        for q in part['qs']:
            if q.get('q'): yield q['q']
            yield from q['opts']


WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?")


def check(test, byw):
    errs = []
    if not re.fullmatch(r'r\d\d', test.get('id', '')): errs.append('id')
    if not isinstance(test.get('unlock'), int): errs.append('unlock')
    n = 0
    for pi, part in enumerate(test['parts']):
        if part.get('kind') not in ('cloze', 'reading'): errs.append(f'part {pi} kind')
        body = ' '.join(b.get('p', '') for b in part['body'])
        blanks = [int(x) for x in re.findall(r'\[\[(\d+)\]\]', body)]
        first = n + 1
        for qi, q in enumerate(part['qs']):
            n += 1
            where = f'{test["id"]} Q{n}'
            if len(q['opts']) != 4 or len(set(o.strip().lower() for o in q['opts'])) != 4: errs.append(f'{where}: need 4 different options')
            if not (isinstance(q.get('ans'), int) and 0 <= q['ans'] < 4): errs.append(f'{where}: ans')
            if not q.get('why'): errs.append(f'{where}: why')
            if part['kind'] == 'reading' and not q.get('q'): errs.append(f'{where}: stem')
        if part['kind'] == 'cloze' and blanks != list(range(first, n + 1)): errs.append(f'part {pi}: blanks {blanks} vs questions {first}-{n}')
    return errs


def marks(test, byw):
    skip = {x.lower() for x in test.get('nomark', [])}
    out = {}
    for t in texts(test):
        for tok in WORD.findall(t):
            k = tok.lower().replace('’', "'")
            if k in skip or k in out: continue
            c = lemma(tok, byw)
            if c: out[k] = c['id']
    return out


def body_texts(part):
    for b in part['body']:
        if 'p' in b: yield b['p']
        if 'h' in b: yield b['h']
        yield from b.get('ul', [])
        if 'table' in b:
            yield from b['table'].get('head', [])
            for r in b['table']['rows']: yield ' . '.join(r)
        for name, line in b.get('chat', []): yield line


def q_texts(part):
    for q in part['qs']:
        if q.get('q'): yield q['q']
        yield from q['opts']


# Words of the question format itself (every real paper asks 'in the second paragraph'): not listed as hard words.
QMETA = {'paragraph', 'paragraphs'}


def profile(test, byw, ceec):
    """Coverage data for the app, the hard-word list, and per-part numbers for the report."""
    skip = {x.lower() for x in test.get('nomark', [])}
    gl = {k.lower(): v for k, v in test.get('glossary', {}).items()}
    n = fixed = 0
    cards, hard, missing, parts = Counter(), {}, [], []
    for part in test['parts']:
        text = '\n'.join(body_texts(part))
        toks = lexis.classify(text, byw, ceec, skip)
        kinds = Counter(k for _, k, _ in toks if k != 'num')
        pn = sum(kinds.values())
        n += pn
        fixed += kinds['basic'] + kinds['name'] + kinds['gloss']
        cards.update(r for _, k, r in toks if k == 'card')
        sents = [x for x in re.split(r'(?<=[.!?])["”]?\s+', text) if len(re.findall(r'[A-Za-z]+', x)) > 2]
        parts.append(dict(kind=part['kind'], n=pn, wps=pn / max(1, len(sents)), ceil=1 - (kinds['high'] + kinds['off']) / pn,
                          high=kinds['high'] / pn, off=kinds['off'] / pn, gloss=kinds['gloss'], card=kinds['card'] / pn))
        qtoks = lexis.classify('\n'.join(q_texts(part)), byw, ceec, skip)
        for tok, k, _ in toks + [x for x in qtoks if lexis.norm(x[0]) not in QMETA]:
            if k not in ('high', 'off'): continue
            t = lexis.norm(tok)                 # glossary keys are base forms: 'baker' covers bakers, 'weave' weaving
            key = next((c for c in [t, *lexis.inflections(t)[0], lexis.base_form(tok, ceec)] if c in gl), None)
            if key is None: missing.append(tok); continue
            hard.setdefault(key, [key, gl[key]])
    cov = {'n': n, 'fixed': fixed, 'cards': sorted([i, c] for i, c in cards.items())}
    return cov, list(hard.values()), sorted(set(missing)), parts


def word_index(test, byw, ceec, basic):
    """lx for the app: what every word form shown in the test is. Returns (lx, forms with no entry)."""
    skip = {x.lower() for x in test.get('nomark', [])}
    gl = {k.lower(): v for k, v in test.get('glossary', {}).items()}
    lx, missing = {}, []
    for txt in texts(test):
        for tok, kind, ref in lexis.classify(txt, byw, ceec, skip):
            k = tok.lower().replace('’', "'")
            if kind == 'num' or k in lx:
                continue
            t = lexis.norm(tok)
            out, adj, ly = lexis.inflections(t)
            card = None
            if k not in skip and t not in skip:
                card = lemma(tok, byw) or next((byw[x] for x in out if x in byw), None) \
                    or next((byw[x] for x in adj + ly if x in byw and lexis.is_adj(byw[x])), None)
            if card:
                lx[k] = card['id']
                continue
            cands = [t, *out, *adj, *ly, lexis.base_form(tok, ceec)]
            hit = next(('g ' + c for c in cands if c in gl), None) or next(('b ' + c for c in cands if c in basic), None)
            if hit:
                lx[k] = hit
            elif kind == 'name':
                lx[k] = 'n'
            else:
                missing.append(lexis.base_form(tok, ceec))
    return lx, missing


def unlock_at(cov, rank, allow=0.02):
    """Learned words needed, in the predicted learning order, before the test opens."""
    need = sorted((rank.get(i, 10 ** 6), c) for i, c in cov['cards'])
    left, last = sum(c for _, c in need), 0
    for r, c in need:
        if left <= allow * cov['n']: return last    # everything from rank r on may stay unlearned
        left -= c
        last = r
    return last


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    cards, byw = load_cards()
    ceec = json.load(open(os.path.join(PRIV, 'build', 'ceec.json'), encoding='utf-8'))
    bpath = os.path.join(PRIV, 'reading', 'gloss-basic.json')
    basic = json.load(open(bpath, encoding='utf-8')) if os.path.exists(bpath) else {}
    nolex = set()
    rank = {}
    if '--order' in sys.argv:            # predicted learning order (a simulation of js/queue.js), for the report only
        order = json.load(open(sys.argv[sys.argv.index('--order') + 1], encoding='utf-8'))
        rank = {o['id']: k + 1 for k, o in enumerate(order)}
    tests = []
    bad = False
    for f in sorted(glob.glob(os.path.join(PRIV, 'reading', 'r*.json'))):
        t = json.load(open(f, encoding='utf-8'))
        errs = check(t, byw)
        if errs:
            bad = True
            print(os.path.basename(f), 'ERRORS:', *errs, sep='\n  ')
        # content version: the app keeps a result only for the version it was taken on
        t['rev'] = hashlib.sha1(json.dumps(t['parts'], ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:8]
        m = marks(t, byw)
        t['marks'] = sorted(m.items())
        t['cov'], t['hard'], missing, parts = profile(t, byw, ceec)
        if missing:
            bad = True
            print(os.path.basename(f), 'ERRORS: no glossary entry for', ', '.join(missing))
        t['lx'], lxmiss = word_index(t, byw, ceec, basic)
        nolex.update(lxmiss)
        tests.append(t)
        nq = sum(len(p['qs']) for p in t['parts'])
        ans = ''.join('ABCD'[q['ans']] for p in t['parts'] for q in p['qs'])
        c = t['cov']
        ceil = (c['fixed'] + sum(k for _, k in c['cards'])) / c['n']
        at = f", opens at ~{unlock_at(c, rank)} words in the predicted order" if rank else ''
        print(f"{t['id']} unlock {t['unlock']}: {nq} questions, answers {ans}, {len(set(m.values()))} list words,"
              f" {c['n']} words, ceiling {ceil:.1%}{at}")
        for p in parts:
            flag = ''
            # real 111-115 統測 / 111-114 模考, measured the same way: cloze 138-197 words (median 158), ceiling median
            # 95.9% (middle half 94.4-97.3%); reading 72-349 words (median 242), ceiling median 94.8% (91.3-95.8%,
            # lowest 83.8%); 10-32 words a sentence (median 14.3). A passage easier than the real upper quarter is flagged,
            # and so is one harder than the hardest real ones. Notices, tables and chats run short sentences by nature.
            lo, hi, clo, chi = (135, 200, 0.90, 0.975) if p['kind'] == 'cloze' else (70, 350, 0.84, 0.965)
            if not lo <= p['n'] <= hi: flag += ' LENGTH'
            if not 6 <= p['wps'] <= 32: flag += ' SENTENCES'
            if not clo <= p['ceil'] <= chi: flag += ' CEILING'
            print(f"    {p['kind']:7} {p['n']:4} words {p['wps']:4.1f} w/s  ceiling {p['ceil']:6.1%}  (CEEC 3-6 {p['high']:4.1%},"
                  f" beyond {p['off']:4.1%}, glossed {p['gloss']}, list {p['card']:4.1%}){flag}")
        if '--report' in sys.argv:
            print('    hard words:', '; '.join(f'{w} {z}' for w, z in t['hard']))
            for k, i in sorted(m.items(), key=lambda x: x[1]):
                c = cards[i]
                print(f"    {k:16} -> {c['w']:16} {'; '.join(s.get('pos', '') + ' ' + '、'.join(s.get('zh', [])) for s in c['senses'])}")
    if nolex:
        bad = True
        print('ERRORS: no meaning for these words in gloss-basic.json:', ' '.join(sorted(nolex)))
    if bad: sys.exit(1)
    ids = [t['id'] for t in tests]
    if len(set(ids)) != len(ids): sys.exit('duplicate test id')
    tests.sort(key=lambda t: t['unlock'])
    json.dump(tests, open(os.path.join(PRIV, 'build', 'reading.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'wrote {len(tests)} tests')


if __name__ == '__main__':
    main()
