"""Generate word and sentence recordings with Kokoro (local, offline).

Run with the Python that has kokoro-onnx (the lemo-opuscar venv):
  C:/Users/user/lemo-opuscar/.venv/Scripts/python.exe tools/tts_gen.py words|sentences [--force]

- Words: voice af_bella, speed 0.9. A word whose stress or sound changes with its part of speech
  (present, record, excuse ...) gets two files: `w` for the first listed sense, `w2` for the other.
  The verb form comes from how espeak reads "to <word>", the noun/adjective form from "the <word>".
- Sentences: voice am_michael, speed 0.95.
- Output: app/a/<opaque name>.mp3 (48 kbps mono) and private/build/audio-map.json {id: {w, w2?, s}}.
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
SENT_PH_FIX = {793: ('dˈiːkɹiːst', 'dɪkɹˈiːst'), 860: ('tɹˈænspɔːɹt', 'tɹænspˈɔːɹt')}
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
    else:
        import glob
        for fpath in sorted(glob.glob(os.path.join(PRIV, 'sentences', '*.json'))):
            for ent in json.load(open(fpath, encoding='utf-8')):
                e = amap.setdefault(str(ent['id']), {})
                key = ent['s'] + ('|ph-fix' if ent['id'] in SENT_PH_FIX else '')
                f = name(s, ent['id'], 's:' + hashlib.sha1(key.encode()).hexdigest()[:8])
                if not force and e.get('s') == f and os.path.exists(os.path.join(APP, f)):
                    continue
                if ent['id'] in SENT_PH_FIX:
                    wrong, right = SENT_PH_FIX[ent['id']]
                    phs = ph(ent['s'], 'en-us')
                    assert wrong in phs, (ent['id'], phs)
                    a, sr = k.create(phs.replace(wrong, right), voice=SENT_VOICE, speed=0.95, lang='en-us', is_phonemes=True)
                else:
                    a, sr = k.create(ent['s'], voice=SENT_VOICE, speed=0.95, lang='en-us')
                to_mp3(trim(a, sr), sr, os.path.join(APP, f))
                old = e.get('s')
                if old and old != f and os.path.exists(os.path.join(APP, old)):
                    os.remove(os.path.join(APP, old))
                e['s'] = f; done += 1
                if done % 100 == 0:
                    json.dump(amap, open(MAP, 'w', encoding='utf-8')); print(done, 'files')
    json.dump(amap, open(MAP, 'w', encoding='utf-8'))
    print(f'{what}: {done} new files; map has {len(amap)} cards')


if __name__ == '__main__':
    main()
