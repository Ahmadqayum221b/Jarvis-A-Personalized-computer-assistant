import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile, writeFile, mkdir, readdir, unlink } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const data = path.join(root, 'data', 'images');
const python = path.join(root, '.venv', 'Scripts', 'python.exe');
const token = randomBytes(32).toString('hex');
const port = Number(process.env.IMAGE_STUDIO_PORT || 4321);
const jobs = new Map();
let active = null;
await mkdir(data, { recursive: true });
const json = (res, status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function validId(value) { return /^[a-f0-9-]{36}$/.test(value); }
export function validateJob(body) {
  if (!['generate', 'edit', 'remove'].includes(body.action)) fail('Unknown image action.');
  if (body.action !== 'remove' && (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 2000)) fail('Enter a prompt between 1 and 2000 characters.');
  const width = Number(body.width || 512), height = Number(body.height || 512);
  if (![384, 512, 640, 768].includes(width) || ![384, 512, 640, 768].includes(height) || width * height > 393216) fail('Choose a supported image size.');
  const seed = body.seed === '' || body.seed == null ? randomBytes(4).readUInt32LE() : Number(body.seed);
  if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) fail('Seed must be a whole number from 0 to 4294967295.');
  const imageGuidance = Number(body.imageGuidance ?? 1.5);
  if (!Number.isFinite(imageGuidance) || imageGuidance < 1 || imageGuidance > 3) fail('Image preservation must be between 1 and 3.');
  return { action: body.action, prompt: String(body.prompt || '').trim(), width, height, seed, imageGuidance };
}
export function decodeImage(image) {
  if (typeof image !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) fail('Expected a PNG image.');
  const bytes = Buffer.from(image.slice(image.indexOf(',') + 1), 'base64');
  if (bytes.length > 16 * 1024 * 1024) fail('Image is too large. Use an image smaller than 16 MB.');
  if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || bytes.length < 24) fail('Invalid PNG.');
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || !height || width > 8192 || height > 8192 || width * height > 16777216) fail('Image dimensions exceed the 16 megapixel limit.');
  return bytes;
}
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail('Expected JSON.', 415);
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 24 * 1024 * 1024) fail('Image upload is too large.', 413); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { fail('Invalid JSON.'); }
}
async function library() {
  const entries = await readdir(data, { withFileTypes: true });
  const records = await Promise.all(entries.filter(e => e.isDirectory() && validId(e.name)).map(async e => {
    try { return JSON.parse(await readFile(path.join(data, e.name, 'record.json'), 'utf8')); } catch { return null; }
  }));
  return records.filter(Boolean).sort((a, b) => b.created.localeCompare(a.created)).slice(0, 100);
}
async function ready() { try { return JSON.parse(await readFile(path.join(root, 'data', 'ready.json'), 'utf8')); } catch { return null; } }
async function runJob(id, args, input) {
  const directory = path.join(data, id);
  await mkdir(directory);
  if (input) await writeFile(path.join(directory, 'input.png'), input);
  const job = { id, state: 'running', progress: 'Starting local image engine', ...args };
  jobs.set(id, job);
  const child = spawn(python, ['-u', path.join(root, 'engine.py')], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONIOENCODING: 'utf-8', HF_HUB_OFFLINE: '1', OMP_NUM_THREADS: '4' } });
  active = { id, child };
  let pending = '', error = '', settled = false;
  child.stdout.on('data', chunk => {
    pending += chunk.toString(); const lines = pending.split('\n'); pending = lines.pop();
    for (const line of lines) { try { const event = JSON.parse(line); if (event.progress) job.progress = event.progress; if (event.error) error = event.error; } catch {} }
  });
  child.stderr.on('data', chunk => { error = (error + chunk.toString()).slice(-6000); });
  const finish = async (code, spawnError) => {
    if (settled) return; settled = true; clearTimeout(timeout);
    if (active?.id === id) active = null;
    if (job.state === 'cancelled') return;
    if (code !== 0 || spawnError) { job.state = 'failed'; job.error = spawnError ? 'The Python engine is missing. Run Setup-Image-Studio.ps1 first.' : error.slice(-1500) || 'The local image engine stopped.'; }
    else {
      try {
        await readFile(path.join(directory, 'result.png'));
        const record = { id, action: args.action, prompt: args.prompt, seed: args.seed, created: new Date().toISOString(), url: `/images/${id}.png` };
        await writeFile(path.join(directory, 'record.json'), JSON.stringify(record));
        job.state = 'complete'; job.result = record;
      } catch { job.state = 'failed'; job.error = 'The engine did not produce an image.'; }
    }
    await unlink(path.join(directory, 'input.png')).catch(() => {});
    // Keep bounded status memory; image records remain on disk.
    if (jobs.size > 100) { for (const [key, item] of jobs) { if (item.state !== 'running' && key !== id) { jobs.delete(key); break; } } }
  };
  const timeout = setTimeout(() => { error = 'The operation exceeded 15 minutes. Close GPU-heavy applications and try again.'; child.kill(); }, 15 * 60 * 1000);
  child.on('error', err => { void finish(1, err); });
  child.on('close', code => { void finish(code); });
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify({ ...args, input: path.join(directory, 'input.png'), output: path.join(directory, 'result.png') }));
  return job;
}
export function createServer() {
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    try {
      const origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`];
      if (!origins.includes(`http://${req.headers.host}`) || (req.headers.origin && !origins.includes(req.headers.origin)) || req.headers['sec-fetch-site'] === 'cross-site') fail('Cross-origin request blocked.', 403);
      const route = new URL(req.url, origins[0]).pathname;
      if (route === '/api/bootstrap' && req.method === 'GET') return json(res, 200, { token, ready: await ready(), active: active?.id || null });
      if (route.startsWith('/api/')) {
        if (req.headers['x-studio-token'] !== token) fail('Reload the studio to renew your session.', 403);
        if (route === '/api/library' && req.method === 'GET') return json(res, 200, await library());
        if (route === '/api/jobs' && req.method === 'POST') {
          if (active) fail('An image is already processing. Wait or cancel it first.', 409);
          if (!await ready()) fail('Local models are not installed. Run Setup-Image-Studio.ps1 first.', 503);
          const request = await body(req), args = validateJob(request);
          const input = args.action === 'generate' ? null : decodeImage(request.image);
          if (active) fail('An image is already processing.', 409);
          // Reserve the slot before the first asynchronous disk write.
          const id = randomUUID(); active = { id, child: null };
          try { const job = await runJob(id, args, input); return json(res, 202, { id: job.id }); } catch (error) { active = null; throw error; }
        }
        if (route === '/api/save' && req.method === 'POST') {
          const request = await body(req), bytes = decodeImage(request.image), id = randomUUID();
          await mkdir(path.join(data, id)); await writeFile(path.join(data, id, 'result.png'), bytes);
          const record = { id, action: 'saved', prompt: String(request.name || 'Canvas export').slice(0, 200), created: new Date().toISOString(), url: `/images/${id}.png` };
          await writeFile(path.join(data, id, 'record.json'), JSON.stringify(record)); return json(res, 200, record);
        }
        const match = /^\/api\/jobs\/([a-f0-9-]{36})(\/cancel)?$/.exec(route);
        if (match) {
          const job = jobs.get(match[1]); if (!job) fail('Image job not found.', 404);
          if (match[2] && req.method === 'POST') { if (active?.id === job.id) { job.state = 'cancelled'; job.progress = 'Cancelled'; active.child?.kill(); } return json(res, 200, job); }
          if (!match[2] && req.method === 'GET') return json(res, 200, job);
        }
        fail('Endpoint not found.', 404);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') fail('Method not allowed.', 405);
      const image = /^\/images\/([a-f0-9-]{36})\.png$/.exec(route);
      const files = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/pixels.js': ['pixels.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
      let file, mime;
      if (image) { file = path.join(data, image[1], 'result.png'); mime = 'image/png'; }
      else if (files[route]) { file = path.join(root, 'public', files[route][0]); mime = files[route][1]; }
      else fail('Not found.', 404);
      const bytes = await readFile(file); res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' }); res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (error) { json(res, error.code === 'ENOENT' ? 404 : error.status || 500, { error: error.message }); }
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = createServer(); server.requestTimeout = 120000;
  server.listen(port, '127.0.0.1', () => console.log(`Canvas Image Studio: http://127.0.0.1:${port}`));
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use. Open http://127.0.0.1:${port} or set IMAGE_STUDIO_PORT.` : error.message); process.exitCode = 1; });
  const stop = () => { active?.child?.kill(); server.close(); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}
