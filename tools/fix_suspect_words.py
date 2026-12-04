"""Regenerate word recordings that Whisper heard as another word: try a few takes (text/speed) and keep the
first take that Whisper small.en hears correctly. Takes that never pass keep the best-effort first take.
Run with the lemo-opuscar venv Python:  python tools/fix_suspect_words.py ../private/build/asr-suspect2.json
"""
import json, os, re, sys
import numpy as np
from faster_whisper import WhisperModel
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tts_gen as T
from kokoro_onnx import Kokoro

FILL = {'a', 'an', 'the', 'its', 'it', 'i', 'and', 'of', 'to', 'in', 'that', 'thats', 'was', 'up'}
# American English near-homophones (flapped t/d etc.): hearing these is not a pronunciation error
NEAR = {('medal', 'metal'), ('latter', 'ladder'), ('settle', 'saddle')}


def heard_ok(word, heard):
    words = re.sub(r"[^a-z ]", '', heard.lower()).split()
    while words and words[0] in FILL:
        words = words[1:]
    h, t = ''.join(words), re.sub(r'[^a-z]', '', word.lower())
    return h in (t, t + 's', t + 'd') or (t, h) in NEAR


ids = set(json.load(open(sys.argv[1])))
cards = json.load(open(os.path.join(T.PRIV, 'build', 'cards.json'), encoding='utf-8'))
amap = json.load(open(T.MAP, encoding='utf-8'))
k = Kokoro(os.path.join(T.LIB, 'kokoro-v1.0.onnx'), os.path.join(T.LIB, 'voices-v1.0.bin'))
asr = WhisperModel('small.en', device='cpu', compute_type='int8')
pad = np.zeros(int(16000 * 0.6), dtype=np.float32)
report = []
for c in cards:
    if c['id'] not in ids:
        continue
    f = amap[str(c['id'])]['w']
    takes = [(c['w'] + '.', 0.9), (c['w'], 0.85), (c['w'] + '!', 0.95), (c['w'] + '.', 0.8), (c['w'], 1.0)]
    if os.environ.get('MORE_TAKES'):
        cap = c['w'].capitalize()
        takes += [(cap + '.', 0.75), (cap + '.', 0.9), (cap + '!', 0.85), (c['w'] + '?', 0.9), (cap + '.', 1.05)]
    first = None
    chosen = None
    for text, speed in takes:
        a, sr = k.create(text, voice=T.WORD_VOICE, speed=speed, lang='en-us')
        a = T.trim(a, sr)
        if first is None:
            first = a
        a16 = np.interp(np.linspace(0, len(a) - 1, int(len(a) * 16000 / sr)), np.arange(len(a)), a).astype(np.float32)
        segs, _ = asr.transcribe(np.concatenate([pad, a16, pad]), language='en', beam_size=5, without_timestamps=True,
                                 condition_on_previous_text=False, initial_prompt='A single English word.')
        heard = ' '.join(s.text for s in segs).strip()
        if heard_ok(c['w'], heard):
            chosen = (a, text, speed, heard)
            break
    if chosen:
        T.to_mp3(chosen[0], sr, os.path.join(T.APP, f))
        report.append({'w': c['w'], 'fixed': True, 'take': f'{chosen[1]} @{chosen[2]}', 'heard': chosen[3]})
    else:
        T.to_mp3(first, sr, os.path.join(T.APP, f))
        report.append({'w': c['w'], 'fixed': False, 'heard_last': heard})
    print(report[-1], flush=True)
json.dump(report, open(os.path.join(T.PRIV, 'build', 'asr-fix-report.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(sum(r['fixed'] for r in report), 'of', len(report), 'now heard correctly')
