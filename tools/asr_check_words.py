"""Listen to every word recording with Whisper (faster-whisper base.en) and list the ones it hears differently.
Run with the lemo-opuscar venv Python:  python tools/asr_check_words.py
Writes private/build/asr-words.json: [{id, w, file, heard, ok}]. A mismatch is not always an error
(homophones such as principle/principal); every mismatch is then checked by hand.
"""
import json, os, re, sys
import numpy as np
from faster_whisper import WhisperModel, decode_audio

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, '..')
PRIV = os.path.join(APP, '..', 'private', 'build')
norm = lambda s: re.sub(r'[^a-z]', '', s.lower().replace('é', 'e'))

cards = json.load(open(os.path.join(PRIV, 'cards.json'), encoding='utf-8'))
amap = json.load(open(os.path.join(PRIV, 'audio-map.json'), encoding='utf-8'))
model = WhisperModel(os.environ.get('ASR_MODEL', 'base.en'), device='cpu', compute_type='int8')
only = set(json.load(open(sys.argv[sys.argv.index('--only') + 1]))) if '--only' in sys.argv else None
out_name = 'asr-words-recheck.json' if only else 'asr-words.json'
pad = np.zeros(int(16000 * 0.6), dtype=np.float32)
out, bad = [], 0
for i, c in enumerate(cards):
    if only is not None and c['id'] not in only:
        continue
    for key in ('w', 'w2'):
        f = amap.get(str(c['id']), {}).get(key)
        if not f:
            continue
        a = decode_audio(os.path.join(APP, f), sampling_rate=16000)
        segs, _ = model.transcribe(np.concatenate([pad, a, pad]), language='en', beam_size=5, without_timestamps=True,
                                   condition_on_previous_text=False, initial_prompt='A single English word.')
        heard = ' '.join(s.text for s in segs).strip()
        ok = norm(heard) == norm(c['w']) or norm(heard).rstrip('s') == norm(c['w'])
        bad += not ok
        out.append({'id': c['id'], 'w': c['w'], 'key': key, 'file': f, 'heard': heard, 'ok': ok})
    if i % 100 == 0:
        print(i, 'cards checked,', bad, 'mismatches', flush=True)
json.dump(out, open(os.path.join(PRIV, out_name), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(f'{len(out)} recordings checked, {bad} heard differently -> private/build/asr-words.json')
