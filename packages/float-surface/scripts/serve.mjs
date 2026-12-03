import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const types = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.png':'image/png', '.svg':'image/svg+xml', '.woff2':'font/woff2' };
const port = Number(process.env.PORT || 5206);
createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const parts = path.split('/');
    if (parts.some(part => part.startsWith('.') || part === 'node_modules') || !['GET','HEAD'].includes(req.method)) throw Error('Not found');
    const file = resolve(root, '.' + (path === '/' ? '/demo/index.html' : path));
    if (!file.startsWith(root + sep)) throw Error('Not found');
    const type = types[extname(file)];
    if (!type) throw Error('Not found');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type':type, 'Cache-Control':'no-store', 'X-Content-Type-Options':'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Float Surface → http://127.0.0.1:${port}`));
