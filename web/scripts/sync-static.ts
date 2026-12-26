// Puts static-src/ (player, Telegram Mini App, their scripts, ad worker) into public/.
//   dev:   symlinks, so edits show on reload
//   build: copies, with the JavaScript in assets/js/ obfuscated
import fs from 'node:fs';
import path from 'node:path';

const WEB = path.resolve(import.meta.dirname, '..');
// Not named static/: Next.js publishes a folder with that name as it is.
const SOURCE = path.join(WEB, 'static-src');
const PUBLIC = path.join(WEB, 'public');
const SCRIPTS = path.join('assets', 'js');
const ENTRIES = ['player', 'tg', 'assets', 'sw.js', '_headers', '_redirects'];

const mode = process.argv[2];
if (mode !== 'dev' && mode !== 'build') {
  console.error('Usage: sync-static.ts dev|build');
  process.exit(1);
}

const missing = ENTRIES.filter((entry) => !fs.existsSync(path.join(SOURCE, entry)));
if (missing.length) {
  console.error(`static-src/ is missing ${missing.join(', ')}`);
  process.exit(1);
}

for (const entry of ENTRIES) {
  const from = path.join(SOURCE, entry);
  const to = path.join(PUBLIC, entry);
  fs.rmSync(to, { recursive: true, force: true });
  if (mode === 'dev') fs.symlinkSync(path.relative(PUBLIC, from), to);
  else fs.cpSync(from, to, { recursive: true });
}
if (mode === 'build') await obfuscateScripts();
console.log(`public/: ${mode === 'dev' ? 'linked' : 'copied'} ${ENTRIES.join(', ')} from static-src/`);

async function obfuscateScripts() {
  const { default: obfuscator } = await import('javascript-obfuscator');
  for (const name of fs.readdirSync(path.join(SOURCE, SCRIPTS))) {
    if (!name.endsWith('.js')) continue;
    // Control-flow flattening and dead-code injection are left off: they slow player.js noticeably at runtime.
    const result = obfuscator.obfuscate(fs.readFileSync(path.join(SOURCE, SCRIPTS, name), 'utf8'), {
      compact: true,
      target: 'browser',
      identifierNamesGenerator: 'hexadecimal',
      renameGlobals: false,
      stringArray: true,
      stringArrayEncoding: ['base64'],
      stringArrayThreshold: 0.75,
      stringArrayRotate: true,
      stringArrayShuffle: true,
      splitStrings: true,
      splitStringsChunkLength: 10,
      numbersToExpressions: true,
      simplify: true,
      unicodeEscapeSequence: false,
      sourceMap: false,
    });
    fs.writeFileSync(path.join(PUBLIC, SCRIPTS, name), result.getObfuscatedCode());
  }
}
