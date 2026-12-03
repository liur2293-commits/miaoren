"""Validate the authored example sentences (private/sentences/*.json) against the cards.
python tools/check_sentences.py            (from app/; exit 1 on any error)
"""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PRIV = os.path.join(HERE, '..', '..', 'private')
IRREGULAR = {}   # headword -> allowed inflected forms that do not share the first three letters (e.g. 'go': ['went'])


def load():
    cards = json.load(open(os.path.join(PRIV, 'build', 'cards.json'), encoding='utf-8'))
    ents = []
    for f in sorted(glob.glob(os.path.join(PRIV, 'sentences', '*.json'))):
        for e in json.load(open(f, encoding='utf-8')):
            e['_file'] = os.path.basename(f)
            ents.append(e)
    return cards, ents


def check(cards, ents):
    by_w = {c['w']: c for c in cards}
    zh = {c['id']: {z for s in c['senses'] for z in s['zh']} for c in cards}
    errors, warns, seen = [], [], {}
    for e in ents:
        where = f"{e.get('_file')} id {e.get('id')} {e.get('w')}"
        cid = e.get('id')
        if not isinstance(cid, int) or cid < 0 or cid >= len(cards):
            errors.append(f'{where}: unknown id'); continue
        card = cards[cid]
        if e.get('w') != card['w']:
            errors.append(f"{where}: id belongs to '{card['w']}'")
        if cid in seen:
            errors.append(f'{where}: duplicate of {seen[cid]}')
        seen[cid] = where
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
        for w in cd:
            o = by_w.get(w)
            if not o:
                errors.append(f"{where}: cloze distractor '{w}' is not in the word list")
            elif o['id'] == cid:
                errors.append(f'{where}: cloze distractor is the answer')
            elif zh[o['id']] & zh[cid]:
                errors.append(f"{where}: cloze distractor '{w}' shares a meaning with the answer")
    missing = [c['id'] for c in cards if c['id'] not in seen]
    return errors, warns, missing


if __name__ == '__main__':
    cards, ents = load()
    errors, warns, missing = check(cards, ents)
    for x in errors: print('ERROR', x)
    for x in warns: print('warn ', x)
    print(f'{len(ents)} sentences checked; {len(errors)} errors; {len(warns)} warnings; {len(missing)} cards still without a sentence')
    sys.exit(1 if errors else 0)
