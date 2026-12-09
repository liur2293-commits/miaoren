"""Sort the words of a passage into what a learner of this app can be expected to know.

Used by tools/build_reading.py (the app's own reading tests) and for profiling real exam passages the same way.

classify(text, cards_by_word, ceec, skip=()) -> [(token, kind, ref)]
  num    a number or a single letter (not counted)
  card   a word of the 1693-word list above CEEC level 2 (ref = card id): known only once learned in the app
  basic  CEEC level 1-2, list word or not (ref = level): taken as known (國中程度)
  high   CEEC level 3-6 and not a list word (ref = level): unknown
  off    in neither list: unknown
  name   a proper noun: known
  gloss  a hard word the passage explains in place, 'nicotine ( 尼古丁 )' as the real exam does: known
ceec is {word: level} from tools/parse_ceec.py (大考中心《高中英文參考詞彙表》111學年度起適用).
`skip` holds word forms that look like a list word but are used in another sense ('found' as the past of find).
"""
import re

IRREG = {
    'was': 'be', 'were': 'be', 'is': 'be', 'are': 'be', 'am': 'be', 'been': 'be', 'being': 'be', 'has': 'have', 'had': 'have',
    'does': 'do', 'did': 'do', 'done': 'do', 'went': 'go', 'gone': 'go', 'goes': 'go', 'came': 'come', 'saw': 'see',
    'seen': 'see', 'took': 'take', 'taken': 'take', 'gave': 'give', 'given': 'give', 'got': 'get', 'gotten': 'get',
    'made': 'make', 'said': 'say', 'told': 'tell', 'thought': 'think', 'brought': 'bring', 'bought': 'buy', 'caught': 'catch',
    'taught': 'teach', 'fought': 'fight', 'sought': 'seek', 'found': 'find', 'felt': 'feel', 'kept': 'keep', 'left': 'leave',
    'lost': 'lose', 'meant': 'mean', 'met': 'meet', 'paid': 'pay', 'sent': 'send', 'spent': 'spend', 'built': 'build',
    'held': 'hold', 'heard': 'hear', 'knew': 'know', 'known': 'know', 'grew': 'grow', 'grown': 'grow', 'threw': 'throw',
    'thrown': 'throw', 'drew': 'draw', 'drawn': 'draw', 'flew': 'fly', 'flown': 'fly', 'wrote': 'write', 'written': 'write',
    'rode': 'ride', 'ridden': 'ride', 'drove': 'drive', 'driven': 'drive', 'rose': 'rise', 'risen': 'rise', 'ate': 'eat',
    'eaten': 'eat', 'fell': 'fall', 'fallen': 'fall', 'began': 'begin', 'begun': 'begin', 'ran': 'run', 'drank': 'drink',
    'drunk': 'drink', 'sang': 'sing', 'sung': 'sing', 'swam': 'swim', 'swum': 'swim', 'rang': 'ring', 'rung': 'ring',
    'sat': 'sit', 'stood': 'stand', 'understood': 'understand', 'won': 'win', 'wore': 'wear', 'worn': 'wear',
    'chose': 'choose', 'chosen': 'choose', 'spoke': 'speak', 'spoken': 'speak', 'broke': 'break', 'broken': 'break',
    'woke': 'wake', 'woken': 'wake', 'forgot': 'forget', 'forgotten': 'forget', 'hid': 'hide', 'hidden': 'hide',
    'bit': 'bite', 'bitten': 'bite', 'shook': 'shake', 'shaken': 'shake', 'stole': 'steal', 'stolen': 'steal',
    'froze': 'freeze', 'frozen': 'freeze', 'led': 'lead', 'fed': 'feed', 'fled': 'flee', 'bled': 'bleed', 'bred': 'breed',
    'slept': 'sleep', 'swept': 'sweep', 'wept': 'weep', 'dealt': 'deal', 'dug': 'dig', 'hung': 'hang', 'struck': 'strike',
    'stuck': 'stick', 'shot': 'shoot', 'sold': 'sell', 'lit': 'light', 'laid': 'lay', 'lain': 'lie', 'bent': 'bend',
    'lent': 'lend', 'became': 'become', 'overcame': 'overcome', 'forgave': 'forgive', 'forgiven': 'forgive',
    'withdrew': 'withdraw', 'withdrawn': 'withdraw', 'undertook': 'undertake', 'undertaken': 'undertake', 'arose': 'arise',
    'arisen': 'arise', 'beaten': 'beat', 'blew': 'blow', 'blown': 'blow', 'sank': 'sink', 'sunk': 'sink', 'sprang': 'spring',
    'swore': 'swear', 'sworn': 'swear', 'tore': 'tear', 'torn': 'tear', 'bore': 'bear', 'borne': 'bear', 'shone': 'shine',
    'spun': 'spin', 'clung': 'cling', 'swung': 'swing', 'slid': 'slide', 'mistook': 'mistake', 'mistaken': 'mistake',
    'misunderstood': 'misunderstand', 'forbade': 'forbid', 'forbidden': 'forbid', 'oversaw': 'oversee', 'overseen': 'oversee',
    'withheld': 'withhold', 'upheld': 'uphold', 'foresaw': 'foresee', 'foreseen': 'foresee', 'underwent': 'undergo',
    'undergone': 'undergo', 'overtook': 'overtake', 'overtaken': 'overtake', 'misled': 'mislead', 'strove': 'strive',
    'wound': 'wind', 'sewn': 'sew', 'sown': 'sow', 'shrank': 'shrink', 'shrunk': 'shrink', 'stung': 'sting',
    'flung': 'fling', 'leapt': 'leap', 'dreamt': 'dream', 'burnt': 'burn', 'spilt': 'spill', 'knelt': 'kneel',
    'crept': 'creep', 'wove': 'weave', 'woven': 'weave', 'bound': 'bind', 'ground': 'grind', 'dove': 'dive', 'proven': 'prove',
    'could': 'can', 'cannot': 'can', 'would': 'will', 'should': 'shall', 'might': 'may',
    'children': 'child', 'men': 'man', 'women': 'woman', 'people': 'person', 'feet': 'foot', 'teeth': 'tooth', 'mice': 'mouse',
    'geese': 'goose', 'lives': 'life', 'wives': 'wife', 'knives': 'knife', 'leaves': 'leaf', 'halves': 'half',
    'shelves': 'shelf', 'thieves': 'thief', 'wolves': 'wolf', 'selves': 'self', 'loaves': 'loaf', 'data': 'datum',
    'criteria': 'criterion', 'phenomena': 'phenomenon', 'media': 'medium', 'bacteria': 'bacterium', 'analyses': 'analysis',
    'crises': 'crisis', 'theses': 'thesis', 'hypotheses': 'hypothesis', 'oases': 'oasis', 'fungi': 'fungus',
    'better': 'good', 'best': 'good', 'worse': 'bad', 'worst': 'bad', 'more': 'many', 'most': 'many', 'less': 'little',
    'least': 'little', 'further': 'far', 'farther': 'far', 'furthest': 'far', 'elder': 'old', 'eldest': 'old',
    'me': 'i', 'my': 'i', 'mine': 'i', 'myself': 'i', 'us': 'we', 'our': 'we', 'ours': 'we', 'ourselves': 'we', 'him': 'he',
    'his': 'he', 'himself': 'he', 'her': 'she', 'hers': 'she', 'herself': 'she', 'them': 'they', 'their': 'they',
    'theirs': 'they', 'themselves': 'they', 'its': 'it', 'itself': 'it', 'your': 'you', 'yours': 'you', 'yourself': 'you',
    'yourselves': 'you', 'these': 'this', 'those': 'that', 'an': 'a',
}
CONTRACT = {"n't": '', "'s": '', "'re": '', "'ve": '', "'ll": '', "'d": '', "'m": ''}
# The CEEC list keeps numbers, days, months and seasons in an appendix outside its six levels: counted as level 1 here,
# with the grand- words that it lists only as grandfather / grandmother (level 1).
EXTRA_BASIC = set('''zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen
eighteen nineteen twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion first second third
fourth fifth sixth seventh eighth ninth tenth eleventh twelfth twentieth hundredth monday tuesday wednesday thursday friday
saturday sunday january february march april may june july august september october november december spring summer
autumn fall winter mr mrs ms dr according ok okay grandparent grandchild grandson granddaughter'''.split())

# Units written after numbers ('5 km', '500 mg'): counted with the numbers.
# Month and weekday short forms ('Mar.', 'Fri.'): read like numbers, not as the words mar, sat, sun.
ABBR = {'Jan', 'Feb', 'Mar', 'Apr', 'Jun', 'Jul', 'Aug', 'Sep', 'Sept', 'Oct', 'Nov', 'Dec', 'Mon', 'Tue', 'Tues', 'Wed', 'Thu', 'Thurs', 'Fri', 'Sat', 'Sun'}
UNITS = {'km', 'kg', 'cm', 'mm', 'mg', 'ml', 'kph', 'mph', 'kw', 'kwh'}
TOKEN = re.compile(r"\d+(?:[.,:]\d+)*(?:st|nd|rd|th|s)?|[A-Za-zÀ-ÿ]+(?:['’][A-Za-zÀ-ÿ]+)*")
GLOSS = re.compile(r"((?:[A-Za-z][A-Za-z'’-]*\s+){0,2}[A-Za-z][A-Za-z'’-]*)\s*[（(]\s*[一-鿿]")
URL = re.compile(r'https?://\S+|www\.\S+|\S+@\S+|\S+\.(?:com|org|edu|gov|net|tw)\b\S*')


def norm(tok):
    t = tok.lower().replace('’', "'")
    if t in ("can't", "won't", "shan't"):
        return {"can't": 'can', "won't": 'will', "shan't": 'shall'}[t]
    for c in CONTRACT:
        if t.endswith(c) and len(t) > len(c) + 1:
            return t[:-len(c)]
    if t.endswith("s'"):
        return t[:-1]
    return t


def inflections(t):
    """Base forms by inflection only, most likely first (comparatives are flagged for adjectives)."""
    out, adj = [t], []
    def add(x, lst=out):
        if len(x) >= 2 and x not in lst:
            lst.append(x)
    if t in IRREG: out.insert(0, IRREG[t])
    if t.endswith('ies') and len(t) > 4: add(t[:-3] + 'y')
    if t.endswith('ves'): add(t[:-3] + 'f'); add(t[:-3] + 'fe')
    if t.endswith('es'): add(t[:-2])
    if t.endswith('s') and not t.endswith('ss'): add(t[:-1])
    if t.endswith('ied'): add(t[:-3] + 'y')
    if t.endswith('ed'):
        add(t[:-2]); add(t[:-1])
        if len(t) > 4 and t[-3] == t[-4]: add(t[:-3])
    if t.endswith('ing') and len(t) > 4:
        add(t[:-3]); add(t[:-3] + 'e')
        if len(t) > 5 and t[-4] == t[-5]: add(t[:-4])
        if t.endswith('ying'): add(t[:-4] + 'ie')
    for suf in ('er', 'est'):
        if t.endswith(suf) and len(t) > len(suf) + 2:
            b = t[:-len(suf)]
            add(b, adj); add(b + 'e', adj)
            if b.endswith('i'): add(b[:-1] + 'y', adj)
            if len(b) > 2 and b[-1] == b[-2]: add(b[:-1], adj)
    ly = []
    if t.endswith('ly') and len(t) > 4:     # carefully -> careful, happily -> happy, gently -> gentle
        add(t[:-2], ly)
        if t.endswith('ily'): add(t[:-3] + 'y', ly)
        if t.endswith('ally'): add(t[:-4], ly)
        if t.endswith('bly') or t.endswith('ply') or t.endswith('tly') and t[-4] not in 'aeiou': add(t[:-1] + 'e', ly)
    return out, adj, ly


def is_adj(card):
    return any('adj' in s.get('pos', '') for s in card['senses'])


def lookup(tok, byw, ceec, skip=()):
    t = norm(tok)
    if t not in skip:
        out, adj, ly = inflections(t)
        hit = next((x for x in out if x in byw), None) or next((x for x in adj + ly if x in byw and is_adj(byw[x])), None)
        if hit:
            lv = ceec.get(hit, 9)
            # a list word at CEEC level 1-2 (through, believe, plan ...) is 國中程度 like any other basic word
            return ('basic', lv) if lv <= 2 else ('card', byw[hit]['id'])
    lv = level(t, ceec)
    if lv is None:
        lv = compound(t, ceec)
    if lv is not None:
        return ('basic', lv) if lv <= 2 else ('high', lv)
    return 'off', None


def level(t, ceec):
    out, adj, ly = inflections(t)
    lvs = [1 if x in EXTRA_BASIC else ceec[x] for x in out + adj + ly if x in ceec or x in EXTRA_BASIC]
    return min(lvs) if lvs else None     # 'learned' is listed at level 4 as an adjective, but as a form of 'learn' it is level 1


NOT_HALF = set('ability able ably ation ion ions ity ness ment ments ship less ful ous ive ism ist ists age ance ence ward wards wise ally'.split())


def compound(t, ceec):
    """A word the list lacks that is two listed words run together (classroom, teammates, sunscreen): the harder part's level."""
    best = None
    for i in range(3, len(t) - 2):
        a, b = t[:i], t[i:]
        if b in NOT_HALF:
            continue                     # 'account' + 'ability' is a suffix, not a second word
        la = 1 if a in EXTRA_BASIC else ceec.get(a)
        lb = level(b, ceec) if len(b) >= 3 else None
        if la and lb:
            lv = max(la, lb)
            best = lv if best is None else min(best, lv)
    return best


def classify(text, byw, ceec, skip=()):
    text = URL.sub(' ', text)
    parens = [g.end(1) for g in GLOSS.finditer(text)]
    out, span, prev_end = [], [], 0
    for m in TOKEN.finditer(text):
        t = m.group()
        sent_start = prev_end == 0 or bool(re.search(r'[.!?:\n]', text[prev_end:m.start()]))
        prev_end = m.end()
        span.append((m.start(), m.end()))
        if t[0].isdigit() or (len(t) == 1 and t.lower() not in ('a', 'i')) or t in UNITS or (t in ABBR and text[m.end():m.end() + 1] == '.'):
            out.append((t, 'num', None)); continue
        if out and out[-1][1] == 'name' and text[span[-2][1]:m.start()] == '-' and t.islower():
            out.append((t, 'name', None)); continue          # the second half of 'Yu-ting', 'Chao-ming'
        kind, ref = lookup(t, byw, ceec, skip)
        if t[0].isupper() and kind in ('off', 'high') and (not sent_start or kind == 'off'):
            kind, ref = 'name', None
        out.append((t, kind, ref))
    for p in parens:                       # walk back from each in-place gloss over the hard words right before it
        k = max((i for i, (a, b) in enumerate(span) if b <= p), default=-1)
        edge = p
        while k >= 0 and out[k][1] in ('high', 'off') and re.fullmatch(r'[\s\-]*', text[span[k][1]:edge]):
            out[k] = (out[k][0], 'gloss', None)
            edge = span[k][0]
            k -= 1
    glossed = {norm(t) for t, kind, _ in out if kind == 'gloss'}   # once a word is glossed, the reader knows it the next time too
    return [(t, 'gloss', None) if kind in ('high', 'off') and norm(t) in glossed else (t, kind, ref) for t, kind, ref in out]


def base_form(tok, ceec):
    """The form to look a hard word up under in a test's glossary: the token, or its CEEC base form."""
    t = norm(tok)
    out, adj, ly = inflections(t)
    for x in out + adj + ly:
        if x in ceec: return x
    return t
