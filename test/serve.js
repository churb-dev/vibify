// Shows this folder at http://127.0.0.1:4173 for trying it on this PC. Spotify doesn't accept "localhost".
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, (_, at) => (at ? '/index.html' : '/'))).replace(/^[\\/]+/, '') || 'test/inside.html';
  const type = types[extname(path)];
  try {
    if (!type || path.includes('..')) throw new Error('no');
    const body = await readFile(join(import.meta.dirname, '..', path));
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(4173, '127.0.0.1', () => console.log('http://127.0.0.1:4173'));
