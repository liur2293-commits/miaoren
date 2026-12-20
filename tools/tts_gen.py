"""Generate word and sentence recordings with Kokoro (local, offline).

Run with the Python that has kokoro-onnx (the lemo-opuscar venv):
  C:/Users/user/lemo-opuscar/.venv/Scripts/python.exe tools/tts_gen.py words|sentences|phrases|phrase-ex|stress [--force]

- Words: voice af_bella, speed 0.9. A word whose stress or sound changes with its part of speech
  (present, record, excuse ...) gets two files: `w` for the first listed sense, `w2` for the other.
  The verb form comes from how espeak reads "to <word>", the noun/adjective form from "the <word>".
- Sentences: voice am_michael, speed 0.95. First sentences (private/sentences) are key `s`; the second and third
  (private/sentences-extra, v = 1, 2) are `s2` and `s3`.
- Phrases (private/build/phrases.json, tools/build_phrases.py): voice af_bella, speed 0.9, the card's `say` text
  (alternatives read as a list), key `w`. The file name carries a hash of the text, so a corrected line is read again.
- phrase-ex (private/build/phrase-ex.json, tools/phrase_ex_check.py): one example sentence per phrase card, voice am_michael,
  speed 0.95, key `s`. Read as written, except that a Chinese gloss in brackets is left out and NT$ is said in words.
  `phrase-ex --show` prints espeak's phonemes for the sentences with a word in HETERO or a capitalised short form, to check;
  a wrong one goes into EX_PH_FIX.
- stress: lists the sentences whose word changes stress with its part of speech, with espeak's phonemes, to check by ear/eye;
  a wrong one goes into SENT_PH_FIX / SENT_PH_FIX_X.
- Output: app/a/<opaque name>.mp3 (48 kbps mono) and private/build/audio-map.json {id: {w, w2?, s, s2?, s3?}}.
  File names are hashed with a private salt so the public folder does not list the words.
"""
import hashlib, json, os, secrets, subprocess, sys, tempfile
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, '..')
PRIV = os.path.join(APP, '..', 'private')
LIB = r'C:\Users\user\lemo-opuscar\core\tts'
OUT = os.path.join(APP, 'a')
MAP = os.path.join(PRIV, 'build', 'audio-map.json')
SALT_FILE = os.path.join(PRIV, 'build', 'audio-salt.txt')
WORD_VOICE, SENT_VOICE = 'af_bella', 'am_michael'
# sentences where espeak picks the noun stress for a verb: card id -> (wrong phonemes, right phonemes)
SENT_PH_FIX = {793: ('dˈiːkɹiːst', 'dɪkɹˈiːst'), 860: ('tɹˈænspɔːɹt', 'tɹænspˈɔːɹt'),
               # espeak reads the verb 'use'/'close' like the noun/adjective, 'live' like the adjective,
               # past-tense 'read' like the present, and 'used to' with a z
               276: ('klˈoʊs', 'klˈoʊz'), 1460: ('jˈuːs', 'jˈuːz'), 1612: ('jˈuːs', 'jˈuːz'), 1634: ('jˈuːs', 'jˈuːz'),
               445: ('ɹˈiːd', 'ɹˈɛd'), 453: ('jˈuːzd', 'jˈuːst'), 997: ('jˈuːzd', 'jˈuːst')}
# the same for the second and third sentences: (card id, v) -> (wrong, right)
SENT_PH_FIX_X = {(303, 2): ('ʌpsˈɛt', 'ˈʌpsɛt'), (333, 1): ('ɛkskjˈuːs', 'ɛkskjˈuːz'), (433, 1): ('kˈɑːnflɪkts', 'kənflˈɪkts'),
                 (35, 1): ('klˈoʊs', 'klˈoʊz'), (417, 2): ('klˈoʊs', 'klˈoʊz'), (106, 2): ('lˈaɪv', 'lˈɪv'),
                 (160, 1): ('lˈaɪv', 'lˈɪv'), (224, 2): ('ɹˈiːd', 'ɹˈɛd'), (260, 2): ('jˈuːs', 'jˈuːz'),
                 (267, 2): ('jˈuːs', 'jˈuːz'), (297, 1): ('jˈuːs', 'jˈuːz'), (439, 2): ('jˈuːs', 'jˈuːz'),
                 (474, 1): ('jˈuːs', 'jˈuːz'), (657, 1): ('kˈɑːntɹækts', 'kəntɹˈækts'),
                 (673, 2): ('ˈɪŋkɹiːsᵻz', 'ɪŋkɹˈiːsᵻz'), (766, 2): ('jˈuːs', 'jˈuːz'), (819, 1): ('jˈuːs', 'jˈuːz'),
                 (793, 2): ('dˈiːkɹiːs', 'dɪkɹˈiːs'), (860, 2): ('tɹˈænspɔːɹt', 'tɹænspˈɔːɹt'),
                 (943, 2): ('ɪmpˈɔːɹts', 'ˈɪmpɔːɹts'), (950, 2): ('lˈaɪv', 'lˈɪv'), (1013, 2): ('ˈɛkspɔːɹts', 'ɛkspˈɔːɹts'),
                 (1025, 2): ('lˈaɪvz', 'lˈɪvz'), (1113, 2): ('kˈɑːntɹæst', 'kəntɹˈæst'),
                 (1147, 2): ('ɐsˈoʊsɪˌeɪts', 'ɐsˈoʊsiəts'), (1167, 1): ('ˈɛstᵻmət', 'ˈɛstᵻmˌeɪt'),
                 # "went out of fashion" was heard as "went our fashion": say "out of" without the flap
                 (647, 1): ('ˌaʊɾəv', 'ˈaʊt ʌv'),
                 # the noun 'refund' after 'full' takes the verb stress (Merriam-Webster: noun ˈrē-ˌfənd)
                 (1272, 2): ('ɹᵻfˈʌnd', 'ɹˈiːfʌnd'),
                 # the verb 'rebel' takes the noun stress
                 (1387, 1): ('ɹˈɛbəl', 'ɹᵻbˈɛl'),
                 # the verbs 'abuse' and 'uses' take the noun's s sound
                 (1498, 1): ('ɐbjˈuːs', 'ɐbjˈuːz'), (1513, 2): ('jˈuːsᵻz', 'jˈuːzᵻz')}
# place names espeak reads letter by letter or wrongly, fixed in every sentence that has them: name -> (wrong, right).
# Wiktionary: Kaohsiung /ˌkaʊ ˈʃjʊŋ/, Hualien hwäʹlyěnʹ, Fujian /ˌfuːdʒiˈæn/; Wikipedia: Taichung /ˌtaɪˈtʃʊŋ/,
# Tainan /ˌtaɪˈnɑːn/, Kyoto /ˈkjoʊtoʊ/; Taipei 101 is read "one oh one". Miaoli has no English entry: from Mandarin Miáolì
NAME_PH_FIX = {'Kaohsiung': ('kˈeɪəhsˌɪʌŋ', 'kˌaʊʃjˈʊŋ'), 'Hualien': ('hjuːˈeɪliən', 'hwˌɑːljˈɛn'),
               'Fujian': ('fˈuːdʒiən', 'fˌuːdʒiˈæn'), 'Taipei 101': ('wˈʌnhˈʌndɹɪd wˈʌn', 'wˈʌn ˈoʊ wˈʌn'),
               'Taichung': ('tˈeɪtʃʌŋ', 'tˌaɪtʃˈʊŋ'), 'Tainan': ('tˈeɪnən', 'tˌaɪnˈɑːn'),
               'Kyoto': ('kaɪˈoʊɾoʊ', 'kjˈoʊɾoʊ'), 'Miaoli': ('mˈaɪəˌɑːli', 'mjˌaʊlˈiː'),
               # decades come out as "nineteen hundred seventy z"
               '1600s': ('wˈʌn θˈaʊzənd sˈɪkshˈʌndɹɪd z', 'sˈɪkstiːn hˈʌndɹɪdz'),
               '1900s': ('nˈaɪntiːnhˈʌndɹɪd z', 'nˈaɪntiːn hˈʌndɹɪdz'),
               '1970s': ('nˈaɪntiːnhˈʌndɹɪd sˈɛvənti z', 'nˈaɪntiːn sˈɛvəntiz'),
               '1980s': ('nˈaɪntiːnhˈʌndɹɪd ˈeɪɾi z', 'nˈaɪntiːn ˈeɪɾiz'),
               # years come out as "nineteen hundred ninety" or "one thousand seven hundred seventy six"
               '1636': ('wˈʌn θˈaʊzənd sˈɪkshˈʌndɹɪd θˈɜːɾi sˈɪks', 'sˈɪkstiːn θˈɜːɾi sˈɪks'),
               '1776': ('wˈʌn θˈaʊzənd sˈɛvənhˈʌndɹɪd sˈɛvənti sˈɪks', 'sˈɛvəntiːn sˈɛvənti sˈɪks'),
               '1903': ('nˈaɪntiːnhˈʌndɹɪd θɹˈiː', 'nˈaɪntiːn ˈoʊ θɹˈiː'),
               '1945': ('nˈaɪntiːnhˈʌndɹɪd fˈɔːɹɾi fˈaɪv', 'nˈaɪntiːn fˈɔːɹɾi fˈaɪv'),
               '1950': ('nˈaɪntiːnhˈʌndɹɪd fˈɪfti', 'nˈaɪntiːn fˈɪfti'),
               '1990': ('nˈaɪntiːnhˈʌndɹɪd nˈaɪnti', 'nˈaɪntiːn nˈaɪnti')}


# phrase example sentences (key s) that espeak reads wrongly: card id -> [(wrong, right)]
EX_PH_FIX = {1829: [('hjˈuːæ', 'hwˈɑː')],            # Ming-Hua: Mandarin huá, not "hyoo-a"
             1879: [('jˈuːzd', 'jˈuːst')],              # "get used to": with an s, as in SENT_PH_FIX
             1936: [('kənflˈɪkt', 'kˈɑːnflɪkt')]}      # "an end to conflict": the noun
# words read two ways that HETERO does not list, for phrase-ex --show
EX_HETERO = set('read lead live lives wind tear wound bow row close minute desert record'.split())


def ex_speak(text):
    """What the recording of a phrase example reads: no Chinese gloss in brackets, NT$ in words, plain quotes."""
    import re
    text = re.sub(r'\s*[(（][^()（）]*[\u3400-\u9fff][^()（）]*[)）]', '', text)
    text = re.sub(r'NT\$\s?([\d.,]+(?: (?:thousand|million|billion))?)', r'\1 New Taiwan dollars', text)
    return text.replace('\u2019', "'").replace('\u2018', "'").replace('\u201c', '"').replace('\u201d', '"')


def name_fixes(text, fixes, hkey):
    """Add the place-name fixes a sentence needs; the hash key changes only for sentences that have one."""
    for n, fx in NAME_PH_FIX.items():
        if n in text:
            fixes = fixes + [fx]
            hkey += '|name:' + fx[1]
    return fixes, hkey
# words whose stress or sound depends on the part of speech (for the stress check)
HETERO = set('abuse conduct conflict content contract contrast estimate excuse export graduate increase moderate object perfect '
             'present project protest rebel refund survey suspect transfer transport upgrade upset decrease digest discount impact '
             'contest reject insult convict import permit produce progress subject record refuse associate separate appropriate '
             'alternate attribute combine compound console desert extract minute use close house'.split())
# espeak reads these the same after "to" and "the"; the verb really differs
VERB_OVERRIDE = {'excuse': 'ɛkskjˈuːz', 'close': 'klˈoʊz', 'use': 'jˈuːz', 'house': 'hˈaʊz'}
# (first listed sense, second) when espeak's noun/verb split does not match the card: upset is ʌpsˈɛt as an adjective
PAIR_OVERRIDE = {'upset': ('ʌpsˈɛt', 'ˈʌpsɛt')}


def salt():
    if not os.path.exists(SALT_FILE):
        open(SALT_FILE, 'w').write(secrets.token_hex(16))
    return open(SALT_FILE).read().strip()


def name(s, cid, kind):
    return 'a/' + hashlib.sha1(f'{s}:{cid}:{kind}'.encode()).hexdigest()[:14] + '.mp3'


def trim(a, sr):
    """Cut long silence but keep soft onsets (h, f, th) and add a short lead-in: iOS may clip the first few ms."""
    peak = np.abs(a).max() if len(a) else 0
    nz = np.where(np.abs(a) > peak * 0.004)[0]
    if len(nz):
        a = a[max(0, nz[0] - int(0.1 * sr)): nz[-1] + int(0.15 * sr)]
    return np.concatenate([np.zeros(int(0.08 * sr), dtype=a.dtype), a])


def to_mp3(a, sr, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as f:
        tmp = f.name
    sf.write(tmp, a, sr)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-ac', '1', '-ar', '24000', '-b:a', '48k', path], check=True)
    os.remove(tmp)


def pos_groups(card):
    tags = set(t for s in card['senses'] for t in s['pos'].split())
    first = card['senses'][0]['pos'].split()[0]
    return tags, first


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else 'words'
    force = '--force' in sys.argv
    only = set(sys.argv[sys.argv.index('--only') + 1].split(',')) if '--only' in sys.argv else None
    cards = json.load(open(os.path.join(PRIV, 'build', 'cards.json'), encoding='utf-8'))
    amap = json.load(open(MAP, encoding='utf-8')) if os.path.exists(MAP) else {}
    k = Kokoro(os.path.join(LIB, 'kokoro-v1.0.onnx'), os.path.join(LIB, 'voices-v1.0.bin'))
    ph = k.tokenizer.phonemize
    s = salt()
    done = 0
    if what == 'words':
        report = []
        for c in cards:
            e = amap.setdefault(str(c['id']), {})
            if only and c['w'] not in only:
                continue
            tags, first = pos_groups(c)
            pv = pn = None
            if 'v.' in tags and (tags & {'n.', 'adj.'}):
                pv = VERB_OVERRIDE.get(c['w']) or ph('to ' + c['w'], 'en-us').split()[-1]
                pn = ph('the ' + c['w'], 'en-us').split()[-1]
                if pv == pn:
                    pv = pn = None
            jobs = []
            if c['w'] in PAIR_OVERRIDE:
                pv = True
            if pv:
                a_first, a_second = PAIR_OVERRIDE.get(c['w']) or ((pv, pn) if first == 'v.' else (pn, pv))
                jobs = [('w', a_first, True), ('w2', a_second, True)]
                report.append(f"{c['w']}: {'verb' if first == 'v.' else 'noun/adj'} first [{a_first}] then [{a_second}]")
            else:
                jobs = [('w', c['w'], False)]
                e.pop('w2', None)
            for key, text, is_ph in jobs:
                f = name(s, c['id'], key)
                if not force and e.get(key) == f and os.path.exists(os.path.join(APP, f)):
                    continue
                a, sr = k.create(text, voice=WORD_VOICE, speed=0.9, lang='en-us', is_phonemes=is_ph)
                to_mp3(trim(a, sr), sr, os.path.join(APP, f))
                e[key] = f; done += 1
            if done and done % 100 == 0:
                json.dump(amap, open(MAP, 'w', encoding='utf-8')); print(done, 'files')
        open(os.path.join(PRIV, 'build', 'heteronyms.txt'), 'w', encoding='utf-8').write('\n'.join(report))
        print(f'{len(report)} words with two pronunciations (see private/build/heteronyms.txt)')
    elif what == 'phrases':
        for c in json.load(open(os.path.join(PRIV, 'build', 'phrases.json'), encoding='utf-8')):
            e = amap.setdefault(str(c['id']), {})
            f = name(s, c['id'], 'p:' + hashlib.sha1(c['say'].encode()).hexdigest()[:8])
            if not force and e.get('w') == f and os.path.exists(os.path.join(APP, f)):
                continue
            a, sr = k.create(c['say'], voice=WORD_VOICE, speed=0.9, lang='en-us')
            to_mp3(trim(a, sr), sr, os.path.join(APP, f))
            old = e.get('w')
            if old and old != f and os.path.exists(os.path.join(APP, old)):
                os.remove(os.path.join(APP, old))
            e['w'] = f; done += 1
            if done % 50 == 0:
                json.dump(amap, open(MAP, 'w', encoding='utf-8')); print(done, 'files', flush=True)
    elif what == 'phrase-ex':
        import re
        ex = json.load(open(os.path.join(PRIV, 'build', 'phrase-ex.json'), encoding='utf-8'))
        if '--show' in sys.argv:
            for cid, x in ex.items():
                t = ex_speak(x['s'])
                ws = re.findall(r"[a-z]+", t.lower())   # inflected forms too (records, lives, presented), and names (Ming-Hua)
                if any(w[:n] in HETERO | EX_HETERO for w in ws for n in range(len(w), 2, -1)) or re.search(r'\b[A-Z]{2,}\b|\d|[A-Z][a-z]+-[A-Z]', t):
                    print(f'{cid}: {t}\n    {ph(t, "en-us")}')
            return
        for cid, x in ex.items():
            text = ex_speak(x['s'])
            fixes, hkey = name_fixes(text, list(EX_PH_FIX.get(int(cid), [])), text)
            if EX_PH_FIX.get(int(cid)):
                hkey += '|ph-fix:' + ','.join(r for _, r in EX_PH_FIX[int(cid)])
            e = amap.setdefault(str(cid), {})
            f = name(s, int(cid), 'x:' + hashlib.sha1(hkey.encode()).hexdigest()[:8])
            if not force and e.get('s') == f and os.path.exists(os.path.join(APP, f)):
                continue
            if fixes:
                phs = ph(text, 'en-us')
                for wrong, right in fixes:
                    assert wrong in phs, (cid, wrong, phs)
                    phs = phs.replace(wrong, right)
                a, sr = k.create(phs, voice=SENT_VOICE, speed=0.95, lang='en-us', is_phonemes=True)
            else:
                a, sr = k.create(text, voice=SENT_VOICE, speed=0.95, lang='en-us')
            to_mp3(trim(a, sr), sr, os.path.join(APP, f))
            old = e.get('s')
            if old and old != f and os.path.exists(os.path.join(APP, old)):
                os.remove(os.path.join(APP, old))
            e['s'] = f; done += 1
            if done % 50 == 0:
                json.dump(amap, open(MAP, 'w', encoding='utf-8')); print(done, 'files', flush=True)
    elif what == 'stress':
        import glob, re
        for fpath in sorted(glob.glob(os.path.join(PRIV, 'sentences', '*.json'))) + sorted(glob.glob(os.path.join(PRIV, 'sentences-extra', '*.json'))):
            for ent in json.load(open(fpath, encoding='utf-8')):
                if cards[ent['id']]['w'] not in HETERO or ('-x' not in sys.argv and 'sentences-extra' not in fpath and '--all' not in sys.argv):
                    continue
                print(f"{ent['id']} v{ent.get('v', 0)} {cards[ent['id']]['w']}: {ent['s']}" + '\n    ' + ph(ent['s'], 'en-us'))
        return
    else:
        import glob
        jobs = []                                  # (card id, key, text, phoneme fixes, hash key)
        for fpath in sorted(glob.glob(os.path.join(PRIV, 'sentences', '*.json'))):
            for ent in json.load(open(fpath, encoding='utf-8')):
                fix = SENT_PH_FIX.get(ent['id'])
                fixes, hkey = name_fixes(ent['s'], [fix] if fix else [], ent['s'] + ('|ph-fix' if fix else ''))
                jobs.append((ent['id'], 's', ent['s'], fixes, hkey))
        for fpath in sorted(glob.glob(os.path.join(PRIV, 'sentences-extra', '*.json'))):
            for ent in json.load(open(fpath, encoding='utf-8')):
                fix = SENT_PH_FIX_X.get((ent['id'], ent['v']))
                fixes, hkey = name_fixes(ent['s'], [fix] if fix else [], ent['s'] + ('|ph-fix:' + fix[1] if fix else ''))
                jobs.append((ent['id'], f"s{ent['v'] + 1}", ent['s'], fixes, hkey))
        for cid, key, text, fixes, hkey in jobs:
            e = amap.setdefault(str(cid), {})
            # the first sentences keep their old file names (key 's:'), the others carry their key in the name
            f = name(s, cid, ('s:' if key == 's' else key + ':') + hashlib.sha1(hkey.encode()).hexdigest()[:8])
            if not force and e.get(key) == f and os.path.exists(os.path.join(APP, f)):
                continue
            if fixes:
                phs = ph(text, 'en-us')
                for wrong, right in fixes:
                    assert wrong in phs, (cid, key, wrong, phs)
                    phs = phs.replace(wrong, right)
                a, sr = k.create(phs, voice=SENT_VOICE, speed=0.95, lang='en-us', is_phonemes=True)
            else:
                a, sr = k.create(text, voice=SENT_VOICE, speed=0.95, lang='en-us')
            to_mp3(trim(a, sr), sr, os.path.join(APP, f))
            old = e.get(key)
            if old and old != f and os.path.exists(os.path.join(APP, old)):
                os.remove(os.path.join(APP, old))
            e[key] = f; done += 1
            if done % 100 == 0:
                json.dump(amap, open(MAP, 'w', encoding='utf-8')); print(done, 'files', flush=True)
    json.dump(amap, open(MAP, 'w', encoding='utf-8'))
    print(f'{what}: {done} new files; map has {len(amap)} cards')


if __name__ == '__main__':
    main()
