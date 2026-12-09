"""Validate the authored example sentences against the cards.
private/sentences/*.json hold each word's first sentence; private/sentences-extra/*.json its second and third (v = 1, 2).
python tools/check_sentences.py            (from app/; exit 1 on any error)
"""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PRIV = os.path.join(HERE, '..', '..', 'private')
IRREGULAR = {}   # headword -> allowed inflected forms that do not share the first three letters (e.g. 'go': ['went'])


def article(w):
    """'a' or 'an' for a word, by sound: unique and university take 'a', honest takes 'an'."""
    w = w.lower()
    if w.startswith(('unite', 'unique', 'univers', 'use', 'usual', 'euro', 'one', 'once')):
        return 'a'
    if w.startswith(('hour', 'honest', 'honor', 'heir')):
        return 'an'
    return 'an' if w[:1] in 'aeiou' else 'a'


def load():
    cards = json.load(open(os.path.join(PRIV, 'build', 'cards.json'), encoding='utf-8'))
    gpath = os.path.join(PRIV, 'build', 'groups.json')
    groups = json.load(open(gpath, encoding='utf-8')) if os.path.exists(gpath) else {}
    for c in cards:
        if str(c['id']) in groups:
            c['fam'] = groups[str(c['id'])]['fam']
    ents = []
    for f in sorted(glob.glob(os.path.join(PRIV, 'sentences', '*.json'))):
        for e in json.load(open(f, encoding='utf-8')):
            e['_file'] = os.path.basename(f)
            e['_main'] = True
            ents.append(e)
    for f in sorted(glob.glob(os.path.join(PRIV, 'sentences-extra', '*.json'))):
        for e in json.load(open(f, encoding='utf-8')):
            e['_file'] = 'extra/' + os.path.basename(f)
            ents.append(e)
    return cards, ents


def check(cards, ents):
    by_w = {c['w']: c for c in cards}
    zh = {c['id']: set(c.get('zhAll') or [z for s in c['senses'] for z in s['zh']]) for c in cards}
    tags = {c['id']: {t.strip('.') for s in c['senses'] for t in s['pos'].split()} for c in cards}
    errors, warns, seen = [], [], {}
    texts, cds = {}, {}
    for e in ents:
        v = 0 if e.get('_main') else e.get('v')
        where = f"{e.get('_file')} id {e.get('id')} v{v} {e.get('w')}"
        cid = e.get('id')
        if not isinstance(cid, int) or cid < 0 or cid >= len(cards):
            errors.append(f'{where}: unknown id'); continue
        if v not in (0, 1, 2):
            errors.append(f'{where}: v must be 1 or 2 in sentences-extra'); continue
        card = cards[cid]
        if e.get('w') != card['w']:
            errors.append(f"{where}: id belongs to '{card['w']}'")
        if (cid, v) in seen:
            errors.append(f'{where}: duplicate of {seen[(cid, v)]}')
        seen[(cid, v)] = where
        norm = re.sub(r'[^a-z ]', '', e.get('s', '').lower())
        if norm in texts.get(cid, {}).values():
            errors.append(f'{where}: same sentence as another one of this word')
        texts.setdefault(cid, {})[v] = norm
        key = frozenset(e.get('cd', []))
        if key and key in cds.get(cid, {}).values():
            warns.append(f'{where}: same fill-in wrong words as another sentence of this word')
        cds.setdefault(cid, {})[v] = key
        s0 = e.get('s', '')
        if s0 and (not s0[0].isupper() or s0[-1] not in '.!?"'):
            warns.append(f'{where}: sentence should start with a capital and end with . ! or ?')
        s, t = e.get('s', ''), e.get('t', '')
        hits = re.findall(r'\b' + re.escape(t) + r'\b', s, flags=re.I)
        if len(hits) != 1:
            errors.append(f"{where}: target '{t}' found {len(hits)} times in sentence")
        if not t.lower().startswith(card['w'][:3].lower()) and t.lower() not in IRREGULAR.get(card['w'], []):
            errors.append(f"{where}: target '{t}' does not look like a form of '{card['w']}'")
        if len(s.split()) > 18:
            warns.append(f'{where}: {len(s.split())} words')
        if not re.search(r'[一-鿿]', e.get('zh', '')):
            errors.append(f'{where}: missing Chinese translation')
        cd = e.get('cd', [])
        if len(cd) != 3 or len(set(cd)) != 3:
            errors.append(f'{where}: cd must be 3 different words')
        # sentences 2 and 3 name the part of speech the word has in them (p); every wrong choice must be able to take
        # that part of speech too, or grammar alone would give the answer away. Few prepositions/conjunctions exist: warn only.
        pos = e.get('p')
        if not e.get('_main'):
            if pos not in ('n', 'v', 'adj', 'adv', 'prep', 'conj', 'pron'):
                errors.append(f"{where}: p (part of speech in this sentence) missing or unknown: {pos!r}")
            elif pos not in tags[cid]:
                errors.append(f"{where}: the card has no sense with part of speech '{pos}'")
            else:
                for w in cd:
                    o = by_w.get(w)
                    if o and pos not in tags[o['id']]:
                        (warns if pos in ('prep', 'conj', 'pron') else errors).append(
                            f"{where}: cloze distractor '{w}' cannot be a(n) {pos}")
        for w in cd:
            o = by_w.get(w)
            if not o:
                errors.append(f"{where}: cloze distractor '{w}' is not in the word list")
            elif o['id'] == cid:
                errors.append(f'{where}: cloze distractor is the answer')
            elif zh[o['id']] & zh[cid]:
                errors.append(f"{where}: cloze distractor '{w}' shares a meaning with the answer")
            elif o['id'] in card.get('fam', []) or o['id'] in card.get('conf', []):
                # fill-in questions come only once a word is mature, when one look-alike is added on purpose anyway
                (warns if e.get('_main') else errors).append(f"{where}: cloze distractor '{w}' is a look-alike or the same family")
        # the choices are shown as headwords, so an 'a' or 'an' right before the blank must fit every one of them,
        # or the article alone would rule some out
        m = re.search(r'\b(a|an)\s+' + re.escape(t) + r'\b', s, flags=re.I) if t else None
        if m:
            for w in cd:
                if article(w) != m.group(1).lower():
                    (warns if e.get('_main') else errors).append(
                        f"{where}: '{m.group(1)}' before the blank rules out the choice '{w}'")
    # a wrong choice that comes back in another of the card's sentences can be ruled out from memory;
    # with only a handful of prepositions that cannot always be avoided, so those only warn
    used = {}
    for e in ents:
        for w in e.get('cd') or []:
            used.setdefault((e['id'], w), []).append(e)
    for (cid, w), es in sorted(used.items()):
        if len(es) > 1:
            small = all(x.get('_main') or x.get('p') in ('prep', 'conj', 'pron') for x in es)
            (warns if small else errors).append(f"card {cid}: cloze distractor '{w}' is used in {len(es)} of its sentences")
    missing = [c['id'] for c in cards if (c['id'], 0) not in seen]
    extra_missing = [c['id'] for c in cards if (c['id'], 1) not in seen or (c['id'], 2) not in seen]
    return errors, warns, missing, extra_missing


if __name__ == '__main__':
    cards, ents = load()
    errors, warns, missing, extra_missing = check(cards, ents)
    for x in errors: print('ERROR', x)
    for x in warns: print('warn ', x)
    print(f'{len(ents)} sentences checked; {len(errors)} errors; {len(warns)} warnings; {len(missing)} cards still without a sentence; '
          f'{len(extra_missing)} cards still without sentences 2 and 3')
    sys.exit(1 if errors else 0)
