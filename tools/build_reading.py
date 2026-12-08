"""Check the mock reading tests and find which list words they use.

python tools/build_reading.py            (from app/; reads ../private/reading/r*.json and ../private/build/cards.json)
python tools/build_reading.py --report   (also prints every matched word with its meaning, to check the sense by hand)
Writes ../private/build/reading.json, which tools/encrypt.mjs puts in the bundle.

A test file:
  id       "r01"
  unlock   learned words needed to open it (100, 200 ...)
  topics   short Chinese topic line shown in the list
  nomark   word forms not to mark as list words because the passage uses another sense ("found" as the past of find)
  parts    [{kind: "cloze" | "reading", lead, body: [block], qs: [question]}]
  block    {"p": text} paragraph, {"h": text} heading, {"ul": [text]} bullets, {"table": {"head": [..], "rows": [[..]]}},
           {"chat": [[name, line], ..]}; a cloze blank is written [[n]] with n the question number inside the test
  question {q: stem (reading only), opts: [4 options], ans: index of the right option, why: Chinese explanation,
            fixed: true to keep the option order (options that refer to each other)}
Every word form that matches a list word becomes a mark [form, card id]; the app underlines it after the test
when that word is learned.
"""
import glob, json, os, re, sys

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


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    cards, byw = load_cards()
    tests = []
    bad = False
    for f in sorted(glob.glob(os.path.join(PRIV, 'reading', 'r*.json'))):
        t = json.load(open(f, encoding='utf-8'))
        errs = check(t, byw)
        if errs:
            bad = True
            print(os.path.basename(f), 'ERRORS:', *errs, sep='\n  ')
        m = marks(t, byw)
        t['marks'] = sorted(m.items())
        tests.append(t)
        nq = sum(len(p['qs']) for p in t['parts'])
        ans = ''.join('ABCD'[q['ans']] for p in t['parts'] for q in p['qs'])
        print(f"{t['id']} unlock {t['unlock']}: {nq} questions, answers {ans}, {len(set(m.values()))} list words")
        if '--report' in sys.argv:
            for k, i in sorted(m.items(), key=lambda x: x[1]):
                c = cards[i]
                print(f"    {k:16} -> {c['w']:16} {'; '.join(s.get('pos', '') + ' ' + '、'.join(s.get('zh', [])) for s in c['senses'])}")
    if bad: sys.exit(1)
    ids = [t['id'] for t in tests]
    if len(set(ids)) != len(ids): sys.exit('duplicate test id')
    tests.sort(key=lambda t: t['unlock'])
    json.dump(tests, open(os.path.join(PRIV, 'build', 'reading.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    print(f'wrote {len(tests)} tests')


if __name__ == '__main__':
    main()
