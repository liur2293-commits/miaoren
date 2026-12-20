"""Turn the phrase handout (統測片語總整理, 160 items) into phrase cards for the app.

python tools/build_phrases.py        (from app/; reads ../private/phrases/統測片語總整理.csv and ../private/build/cards.json)
Writes ../private/build/phrases.json, which tools/encrypt.mjs appends after the 1693 word cards.

The CSV copies the handout word for word (see the project file 片語講義/統測片語總整理.md); nothing here changes its
English or Chinese. A card:
  id     card id = 1693 + place in this file. Ids must never move (progress is stored by id): keep the CSV order and
         put any new item at the end.
  w      the side shown as the question (see FACE below), alternatives separated by ' / ' as in the handout
  eq     the other side of the handout's '=' line, shown with the answer ('＝ cancel (v.)')
  ph     section: 'syn' 同義替換 (1-149), 'mix' 易混淆片語 (150-159), 'col' 克漏字常考 (160)
  pk     item number in the handout: '18', '154-7'; merged duplicates list every number: '38、127'
  pg     group name for 150-160 ('look 片語'): wrong choices come from the same group first
  note   the handout's own 補充 column
  warn   a ⚠ remark from checking the handout (an unclear handwriting reading, or a usage a dictionary does not support)
  say    the text the recording reads (no '+ sb', '...', slashes)
  senses [{pos: '', zh: [...]}]   the handout's Chinese, split at ；
  conf, fam  empty (the app expects them on every card)
  cat    ['ph:look'] for 易混淆片語: at most one new phrase of a verb group a day (they interfere when learned together)
  g      order new phrases come in (100000 + rank, after every word family; each phrase is its own 'family'): the three
         sections mixed in proportion, 易混淆片語 taking the verb groups in turn (break, bring, come ... break, bring ...)
"""
import csv, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PRIV = os.path.join(HERE, '..', '..', 'private')
SRC = os.path.join(PRIV, 'phrases', '統測片語總整理.csv')
FIRST_ID = 1693

# 同義替換: the question shows the synonym side (call off), the answer adds the headword (＝ cancel). Items 126-149 list
# the phrase first (carry out = perform / conduct), so there the headword is the question. A few lines have a plain,
# easy synonym and the headword is what is worth learning (await = wait for): those show the headword.
HEAD_FACE = {7, 10, 30, 58, 69, 70} | set(range(126, 150)) - {128, 135, 146}
BOTH_FACE = {21}          # cash = money: 'money' alone is not 現金, so the question shows the whole line


def split_zh(z):
    return [x.strip() for x in re.split(r'[；;]', z) if x.strip()]


# lines where the handout leaves the verb out of the second choice (arrive in + 大地方 / at + 小地方)
SAY = {'21': 'cash, money', '102': 'get to, arrive in, arrive at', '123': 'call on, call at, pay a call on, pay a visit to'}


def speakable(s):
    """What the recording reads: alternatives as a list, no grammar notes."""
    s = re.sub(r'（[^）]*）', '', s)                                   # （婉轉說法）
    s = re.sub(r'\((?:v|n|adj|adv|prep|ph)\.\)', '', s)
    s = re.sub(r'\+\s*(?:N/Ving|N|Ving|Vrt|sb|sth|子句[^/]*|名詞|人|地方|大地方|小地方|to Vrt)', lambda m: ' somebody' if m.group(0).endswith('sb') else '', s)
    s = re.sub(r'\b(?:at|in)\s*\+?\s*$', lambda m: m.group(0), s)
    s = re.sub(r'\bsb\b', 'somebody', s)
    s = re.sub(r'\bsth\b', 'something', s)
    s = s.replace('...', ' ').replace('…', ' ').replace('··· ', ' ')
    s = re.sub(r'\(([^)]*)\)', r'\1', s)                              # be (all) at sea -> be all at sea
    parts = []
    for alt in s.split(' / '):
        # 'aside/apart from', 'get away/free', 'place/lay/put stress/emphasis on': read the first choice of each slash
        alt = re.sub(r'(\w+)(?:/[\w\']+)+', r'\1', alt)
        alt = re.sub(r'\s+', ' ', alt).strip(' ,')
        if alt: parts.append(alt)
    return ', '.join(parts)


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    rows = list(csv.DictReader(open(SRC, encoding='utf-8-sig')))
    out = []
    for r in rows:
        n = int(r['編號'])
        sec = {'同義替換': 'syn', '易混淆片語': 'mix', '克漏字常考': 'col'}[r['大類']]
        en, syn = r['英文'].strip(), r['同義替換'].strip()
        pk = f"{n}-{r['子項']}" if r['子項'] else str(n)
        if sec == 'syn':
            if n in BOTH_FACE: w, eq = f'{en} = {syn}', ''
            elif n in HEAD_FACE: w, eq = en, syn
            else: w, eq = syn, en
        else:
            w, eq = en, ''
        chk = r['校對與查證備註'].strip()
        c = {'w': w, 'eq': eq, 'ph': sec, 'pk': pk, 'senses': [{'pos': '', 'zh': split_zh(r['中文'])}],
             'note': r['補充'].strip(), 'warn': chk if chk.startswith('⚠') else '', 'say': SAY.get(pk) or speakable(w)}
        if sec != 'syn':
            c['pg'] = r['組別'].strip()
        if sec == 'mix':
            c['cat'] = ['ph:' + r['組別'].split()[0]]
        out.append(c)

    # the same phrase as the question twice (find out ＝ discover in 38 and 127, investigate in 81 and 128, take care of
    # in 132 and 158, look into in 81 and 155): one card with every number, meaning and note
    key = lambda c: re.sub(r'\s+', ' ', c['w'].lower()).strip()
    merged, seen = [], {}
    for c in out:
        k = key(c)
        if k in seen:
            m = seen[k]
            m['pk'] += '、' + c['pk']
            for z in c['senses'][0]['zh']:
                if z not in m['senses'][0]['zh']: m['senses'][0]['zh'].append(z)
            if c['eq'] and c['eq'] not in m['eq']: m['eq'] = ' / '.join(x for x in [m['eq'], c['eq']] if x)
            for f in ('note', 'warn'):
                if c[f] and c[f] not in m[f]: m[f] = '\n'.join(x for x in [m[f], c[f]] if x)
            for f in ('pg', 'cat'):
                if f in c and f not in m: m[f] = c[f]
            if c['ph'] != 'syn': m['ph'] = c['ph']
            continue
        seen[k] = c
        merged.append(c)
    # 128 investigate = look into / examine repeats 81 investigate = look into (the handout says so): one card
    m128 = next(c for c in merged if c['pk'] == '128')
    m81 = next(c for c in merged if c['pk'].split('、')[0] == '81')
    m81['pk'] = '、'.join(sorted(m81['pk'].split('、') + ['128'], key=lambda x: [int(y) for y in x.split('-')]))
    m81['note'] = '\n'.join(x for x in [m81['note'], '第 128 項另列：investigate (v.) = look into / examine'] if x)
    merged.remove(m128)

    # learning order: each section spread evenly over the whole run; inside 易混淆片語 the verb groups take turns
    sec = {k: [c for c in merged if c['ph'] == k] for k in ('syn', 'mix', 'col')}
    groups = {}
    for c in sec['mix']: groups.setdefault(c['pg'], []).append(c)
    sec['mix'] = [g[i] for i in range(max(map(len, groups.values()))) for g in groups.values() if i < len(g)]
    keyed = [((i + 0.5) / len(lst), si, c) for si, lst in enumerate(sec.values()) for i, c in enumerate(lst)]
    for rank, (_, _, c) in enumerate(sorted(keyed, key=lambda x: (x[0], x[1]))):
        c['g'], c['gi'] = 100000 + rank, 0

    for i, c in enumerate(merged):
        c['id'] = FIRST_ID + i
        c['unit'] = 0
        c['conf'], c['fam'] = [], []
    cards = json.load(open(os.path.join(PRIV, 'build', 'cards.json'), encoding='utf-8'))
    if len(cards) != FIRST_ID:
        sys.exit(f'cards.json has {len(cards)} cards, phrases start at {FIRST_ID}: update FIRST_ID and keep old ids')
    import phrase_ety
    rep = phrase_ety.attach(merged, cards)
    if rep['bad']: sys.exit('phrase-ety: ' + '; '.join(rep['bad']))
    print(f"片語拆解: {rep['cards']} cards, {rep['lines']} phrase lines, {rep['words']} word lines;"
          f" {len(rep['missing'])} phrases without one, {len(rep['unused'])} unused lines, {len(rep['wunused'])} unused words")
    if '--ety' in sys.argv:
        for pk, u in rep['missing']: print('   no 拆解:', pk, u)
        print('   unused lines', rep['unused'], rep['wunused'])
    order = ['id', 'w', 'eq', 'unit', 'ph', 'pk', 'pg', 'senses', 'note', 'warn', 'px', 'say', 'conf', 'fam', 'cat', 'g', 'gi']
    merged = [{k: c[k] for k in order if k in c and c[k] not in ('', None)} | {'conf': [], 'fam': [], 'gi': 0} for c in merged]
    json.dump(merged, open(os.path.join(PRIV, 'build', 'phrases.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    from collections import Counter
    print(f"{len(rows)} handout rows -> {len(merged)} phrase cards (ids {FIRST_ID}-{FIRST_ID + len(merged) - 1}):",
          dict(Counter(c['ph'] for c in merged)))
    for c in merged:
        if '、' in c['pk']: print('  merged', c['pk'], c['w'], c['senses'][0]['zh'])
    if '--say' in sys.argv:
        for c in merged: print(c['pk'], '|', c['w'], '->', c['say'])


if __name__ == '__main__':
    main()
