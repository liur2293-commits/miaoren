// Give every script URL a version (?v=...) so a phone never mixes old and new modules after an update.
//   node tools/stamp.mjs        (run from app/ before each deploy)
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const v = Date.now().toString(36);
const edit = (file, fn) => { const p = join(root, file); const s = readFileSync(p, 'utf8'); const t = fn(s); if (t !== s) writeFileSync(p, t); };

for (const f of readdirSync(join(root, 'js')).filter((x) => x.endsWith('.js'))) {
  edit(join('js', f), (s) => s.replace(/(from\s+'\.\/[\w\-/.]+?\.m?js)(\?v=\w+)?'/g, `$1?v=${v}'`));
}
edit('index.html', (s) => s.replace(/(src="js\/[\w\-/.]+?\.m?js)(\?v=\w+)?"/g, `$1?v=${v}"`));
edit('sw.js', (s) => s
  .replace(/const SHELL = 'miaoren-shell-[\w]+';/, `const SHELL = 'miaoren-shell-${v}';`)
  .replace(/'(js\/[\w\-/.]+?\.m?js)(\?v=\w+)?'/g, `'$1?v=${v}'`));
console.log('stamped', v);
