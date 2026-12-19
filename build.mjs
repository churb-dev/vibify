// Builds dist/: the add-on in one file, which is how Spicetify wants them, and an installer that can be double-clicked.
// Run with: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const read = (name) => readFileSync(new URL('src/' + name, import.meta.url), 'utf8');
const part = (name) => read(name).replace(/^import .*\r?\n/gm, '').replace(/^export /gm, '');
const names = ['sections.js', 'inside-link.js', 'inside-api.js', 'inside-style.js', 'inside.js'];
// Each part keeps its own names to itself, so two helpers called the same can't clash.
const exported = (name) => [...read(name).matchAll(/^export (?:async )?(?:function|class|const) (\w+)/gm)].map((m) => m[1]);
const body = names.map((n) => `const { ${exported(n).join(', ')} } = (() => {\n${part(n)}\nreturn { ${exported(n).join(', ')} };\n})();`).join('\n\n');
mkdirSync(new URL('dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('dist/vibify.js', import.meta.url), `// NAME: Vibify
// DESCRIPTION: Make your own sections inside any playlist, and play the ones you want together.
// VERSION: ${/VERSION = '([^']+)'/.exec(read('inside.js'))[1]}
(async function vibify() {
  // Nothing in here may ever stop Spotify or another add-on, so a failure stays in here too.
  try {
${body}
    while (!document.body) await new Promise((done) => setTimeout(done, 50));
    const ui = stage();
    const l = await linked((missing) => ui.say(\`Vibify can't start, because Spotify isn't giving it: \${missing.join(', ')}. Run "Install Vibify" again to update everything.\`, true, true));
    ui.hush();
    startVibify(globalThis.Spicetify, l, ui);
  } catch (e) { console.error('[Vibify]', e); }
})();
`);

// ---- the installer ----

process.chdir(import.meta.dirname);
const script = readFileSync('install.ps1', 'utf8'), addon = readFileSync('dist/vibify.js', 'utf8'), A = '#:script:#', B = '#:addon:#';
if ([script, addon].some((x) => x.includes(A) || x.includes(B))) throw new Error('A marker is in the files');
// The top is for the command prompt, which stops at "exit". Below it is plain text that PowerShell reads back out.
const run = `$t = [IO.File]::ReadAllText($env:VIBIFY_SELF, [Text.Encoding]::UTF8); $a = $t.LastIndexOf('${A}'); $b = $t.LastIndexOf('${B}'); $f = Join-Path $env:TEMP ('vibify-' + [guid]::NewGuid() + '.js'); try { [IO.File]::WriteAllText($f, $t.Substring($b + ${B.length}).TrimStart()); & ([scriptblock]::Create($t.Substring($a + ${A.length}, $b - $a - ${A.length}))) -File $f } catch { Write-Host ''; Write-Host $_.Exception.Message -ForegroundColor Yellow; exit 1 } finally { Remove-Item $f -ErrorAction Ignore }`;
const top = ['@echo off', 'title Vibify for Spotify', 'set "VIBIFY_SELF=%~f0"', `powershell -NoProfile -ExecutionPolicy Bypass -Command "${run}"`, 'echo.', 'pause', 'exit /b'].join('\r\n');
writeFileSync('dist/Install Vibify.cmd', `${top}\r\n${A}\r\n${script.replace(/\r?\n/g, '\r\n')}\r\n${B}\r\n${addon}`);
console.log('Built dist/vibify.js and dist/Install Vibify.cmd');
