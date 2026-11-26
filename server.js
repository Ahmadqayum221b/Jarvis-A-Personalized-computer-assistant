import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { readFile, realpath, stat } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createStore } from './src/store.js';
import { detectAnomalies } from './src/ml.js';
import { sampleSystem, processes, indexFolders, launchStep, validateStep, installedApps } from './src/pc.js';
import { answer, retrieve, propose, modelStatus, intentModel } from './src/assistant.js';
import { createTask, listTasks, completeTask, claimDueTasks } from './src/organizer.js';
import { voiceStatus, transcribe, synthesize } from './src/voice.js';
const base = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4317);
const store = createStore(process.env.JARVIS_DATA ? path.join(process.env.JARVIS_DATA, 'jarvis.db') : path.join(base, 'data', 'jarvis.db'));
const { db } = store;
if (!store.get('roots', null)) store.set('roots', [base]);
const token = randomBytes(32).toString('hex');
let latest = sampleSystem(), indexing = false, chatting = false, monitoring = store.get('monitoring', true);
let transcribing = false, speaking = false;
const saveSample = () => {
  latest = sampleSystem();
  if (!monitoring) return;
  db.prepare('INSERT INTO telemetry(timestamp,cpu,memory,used_gb,total_gb) VALUES (?,?,?,?,?)').run(latest.timestamp, latest.cpu, latest.memory, latest.used_gb, latest.total_gb);
};
saveSample();
const sampler = setInterval(saveSample, 5000); sampler.unref();
const retention = () => {
  db.prepare("DELETE FROM telemetry WHERE timestamp < strftime('%Y-%m-%dT%H:%M:%fZ','now','-7 days')").run();
  db.prepare("DELETE FROM events WHERE timestamp < strftime('%Y-%m-%dT%H:%M:%fZ','now','-30 days')").run();
};
retention(); const cleaner = setInterval(retention, 3600000); cleaner.unref();
function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(body)); }
function fail(message, status = 400) { const e = new Error(message); e.status = status; throw e; }
function str(value, max = 6000) { if (typeof value !== 'string' || !value.trim() || value.length > max) fail(`Expected text between 1 and ${max} characters.`); return value.trim(); }
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail('Expected application/json', 415);
  const max = req.url === '/api/voice/transcribe' ? 2800000 : 100000;
  let text = ''; for await (const chunk of req) { text += chunk; if (Buffer.byteLength(text) > max) fail('Request too large', 413); }
  try { return JSON.parse(text || '{}'); } catch { fail('Invalid JSON'); }
}
function settings() { return { roots: store.get('roots', []), model: store.get('model', ''), aiEnabled: store.get('aiEnabled', false), monitoring, timezone:store.get('timezone','Asia/Karachi'), intervalSeconds: 5, retentionDays: 7, platform: os.platform(), apps: ['notepad', 'calculator', 'explorer', 'vscode', 'unity', 'blender'] }; }
function state() {
  const history = db.prepare('SELECT timestamp,cpu,memory FROM telemetry ORDER BY id DESC LIMIT 120').all().reverse();
  const baseline = db.prepare('SELECT cpu,memory FROM telemetry WHERE timestamp < ? ORDER BY id DESC LIMIT 360').all(latest.timestamp);
  return { metrics: latest, monitoring, history, anomalies: detectAnomalies(latest, baseline), counts: { memories: db.prepare('SELECT count(*) n FROM memories').get().n, documents: db.prepare('SELECT count(*) n FROM documents').get().n, samples: db.prepare('SELECT count(*) n FROM telemetry').get().n, events: db.prepare('SELECT count(*) n FROM events').get().n }, approvals: db.prepare("SELECT * FROM approvals WHERE status='pending' ORDER BY created_at DESC").all().map(x => ({ ...x, plan: JSON.parse(x.plan) })), tasks:listTasks(store), indexing, host: os.hostname(), uptime: os.uptime() };
}
let evaluation;
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const host = req.headers.host;
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host)) fail('Invalid host', 403);
    const origin = req.headers.origin;
    if (origin && ![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin)) fail('Cross-origin request blocked', 403);
    if (req.headers['sec-fetch-site'] === 'cross-site') fail('Cross-site request blocked', 403);
    const url = new URL(req.url, `http://${host}`); const route = url.pathname;
    if (route.startsWith('/api/')) {
      if (route !== '/api/bootstrap' && req.headers['x-jarvis-token'] !== token) fail('Missing session token. Reload the dashboard.', 403);
      if (route === '/api/bootstrap' && req.method === 'GET') return json(res, 200, { token, settings: settings() });
      if (route === '/api/state' && req.method === 'GET') return json(res, 200, state());
      if (route === '/api/processes' && req.method === 'GET') return json(res, 200, await processes());
      if (route === '/api/model' && req.method === 'GET') return json(res, 200, await modelStatus(store));
      if (route === '/api/voice/status' && req.method === 'GET') {const v=await voiceStatus(base);delete v.binary;return json(res,200,v);}
      if (route === '/api/apps' && req.method === 'GET') return json(res,200,(await installedApps()).map(({id,name})=>({id,name})));
      if (route === '/api/tasks' && req.method === 'GET') return json(res,200,listTasks(store,true));
      if (route === '/api/messages' && req.method === 'GET') return json(res, 200, db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 100').all().reverse());
      if (route === '/api/memories' && req.method === 'GET') return json(res, 200, db.prepare('SELECT * FROM memories ORDER BY id DESC').all());
      if (route === '/api/workflows' && req.method === 'GET') return json(res, 200, db.prepare('SELECT * FROM workflows ORDER BY id DESC').all().map(w => ({ ...w, steps: JSON.parse(w.steps) })));
      if (route === '/api/search' && req.method === 'GET') return json(res, 200, retrieve(store, url.searchParams.get('q') || '', 12));
      if (route === '/api/events' && req.method === 'GET') return json(res, 200, db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT 60').all().map(e => ({ ...e, payload: JSON.parse(e.payload) })));
      if (route === '/api/analytics' && req.method === 'GET') {
        evaluation ||= intentModel.evaluate();
        const summary = db.prepare('SELECT count(*) samples,avg(cpu) avg_cpu,max(cpu) peak_cpu,avg(memory) avg_memory,max(memory) peak_memory FROM telemetry').get();
        const hourly = db.prepare("SELECT substr(timestamp,1,13) hour,avg(cpu) cpu,avg(memory) memory,count(*) samples FROM telemetry GROUP BY hour ORDER BY hour DESC LIMIT 24").all().reverse();
        return json(res, 200, { summary, hourly, evaluation, jobs: db.prepare('SELECT * FROM jobs ORDER BY id DESC LIMIT 10').all(), intents: db.prepare("SELECT json_extract(payload,'$.intent') intent,count(*) count FROM events WHERE kind='assistant.response' GROUP BY intent").all() });
      }
      if (route === '/api/export' && req.method === 'GET') {
        res.setHeader('Content-Disposition', 'attachment; filename="jarvis-telemetry.csv"'); res.writeHead(200, { 'Content-Type': 'text/csv' });
        res.write('timestamp,cpu_percent,memory_percent,used_gb,total_gb\n');
        for (const r of db.prepare('SELECT timestamp,cpu,memory,used_gb,total_gb FROM telemetry ORDER BY id').iterate()) res.write(Object.values(r).join(',') + '\n');
        return res.end();
      }
      if (req.method !== 'POST') fail('Not found', 404);
      const b = await body(req);
      if(route==='/api/tasks')return json(res,201,createTask(store,str(b.title,1000),b.due_at||null));
      if(route==='/api/tasks/complete')return json(res,200,completeTask(store,b.id));
      if(route==='/api/tasks/due')return json(res,200,claimDueTasks(store));
      if(route==='/api/apps/launch'){
        const app=(await installedApps()).find(a=>a.id===b.id);if(!app)fail('App not found',404);
        return json(res,201,propose(store,`Open ${app.name}`,[{type:'open_installed',id:app.id}]));
      }
      if(route==='/api/voice/transcribe'){
        if(transcribing)fail('Voice recognition is already running.',409);transcribing=true;
        try{return json(res,200,await transcribe(base,b.audio));}finally{transcribing=false;}
      }
      if(route==='/api/voice/speak'){
        if(speaking)fail('Voice generation is already running.',409);speaking=true;
        try{const wav=await synthesize(str(b.text,3000));res.writeHead(200,{'Content-Type':'audio/wav','Cache-Control':'no-store'});return res.end(wav);}finally{speaking=false;}
      }
      if (route === '/api/chat') {
        if (chatting) fail('An assistant request is already running.', 409);
        const text = str(b.text); chatting = true;
        try { return json(res, 200, await answer(store, text, () => latest)); } finally { chatting = false; }
      }
      if (route === '/api/memories') { const text = str(b.text, 4000); const category = ['note','project','preference','task'].includes(b.category) ? b.category : 'note'; db.prepare('INSERT INTO memories(text,category) VALUES (?,?)').run(text, category); store.event('memory.created', { category }); return json(res, 201, { ok: true }); }
      if (route === '/api/memories/delete') { db.prepare('DELETE FROM memories WHERE id=?').run(Number(b.id)); store.event('memory.deleted', { id: b.id }); return json(res, 200, { ok: true }); }
      if (route === '/api/settings') {
        if (indexing) fail('Wait for the index job to finish before changing settings.', 409);
        if (!Array.isArray(b.roots) || b.roots.length < 1 || b.roots.length > 10) fail('Choose 1–10 folders.');
        const roots = []; for (const root of b.roots) { const p = await realpath(str(root, 1000)); if (!(await stat(p)).isDirectory()) fail('Each root must be a folder.'); roots.push(p); }
        const changed = JSON.stringify(roots) !== JSON.stringify(store.get('roots', []));
        store.set('roots', roots); if (changed) db.exec('DELETE FROM documents');
        store.set('model', typeof b.model === 'string' ? b.model.slice(0, 200) : ''); store.set('aiEnabled', b.aiEnabled === true);
        if(b.timezone){try{new Intl.DateTimeFormat('en',{timeZone:b.timezone}).format();}catch{fail('Choose a valid timezone.');}store.set('timezone',b.timezone);}
        monitoring = b.monitoring === true; store.set('monitoring', monitoring); store.event('settings.updated', { roots, monitoring, aiEnabled: b.aiEnabled });
        return json(res, 200, settings());
      }
      if (route === '/api/index') {
        if (indexing) fail('An indexing job is already running.', 409);
        indexing = true;
        indexFolders(store, store.get('roots', [])).finally(() => { indexing = false; });
        return json(res, 202, { started: true });
      }
      if (route === '/api/workflows') {
        if (!Array.isArray(b.steps) || !b.steps.length || b.steps.length > 12) fail('Choose 1–12 steps.');
        const steps = b.steps.map(validateStep); db.prepare('INSERT INTO workflows(name,steps) VALUES (?,?)').run(str(b.name, 100), JSON.stringify(steps)); store.event('workflow.created', { name: b.name }); return json(res, 201, { ok: true });
      }
      if (route === '/api/workflows/delete') { db.prepare('DELETE FROM workflows WHERE id=?').run(Number(b.id)); return json(res, 200, { ok: true }); }
      if (route === '/api/workflows/run') { const w = db.prepare('SELECT * FROM workflows WHERE id=?').get(Number(b.id)); if (!w) fail('Workflow not found', 404); return json(res, 201, propose(store, w.name, JSON.parse(w.steps))); }
      if (route === '/api/approvals') {
        const row = db.prepare('SELECT * FROM approvals WHERE id=?').get(str(b.id, 100));
        if (!row || row.status !== 'pending') fail('Approval is no longer pending.', 409);
        if (Date.now() - Date.parse(row.created_at) > 15 * 60000) { db.prepare("UPDATE approvals SET status='expired' WHERE id=?").run(row.id); fail('Approval expired. Create a new request.', 409); }
        if (b.approve !== true) {
          db.prepare("UPDATE approvals SET status='denied' WHERE id=?").run(row.id);store.event('action.denied',{id:row.id});
          const message=`You declined “${JSON.parse(row.plan).title}”. I did not run it.`;db.prepare('INSERT INTO messages(role,content) VALUES (?,?)').run('assistant',message);
          return json(res,200,{status:'denied',message,settings:settings()});
        }
        db.prepare("UPDATE approvals SET status='running' WHERE id=? AND status='pending'").run(row.id);
        const results = []; let status = 'complete';
        for (const step of JSON.parse(row.plan).steps) {
          try {
            if(step.type==='approve_folder'){
              const folder=await realpath(step.path);if(!(await stat(folder)).isDirectory())throw new Error('Choose a directory.');
              const roots=store.get('roots',[]);if(!roots.includes(folder)){if(roots.length>=10)throw new Error('You already have 10 approved roots.');store.set('roots',[...roots,folder]);}
              results.push({folder_added:folder});db.prepare('INSERT INTO messages(role,content) VALUES (?,?)').run('assistant',`You approved file search in ${folder}. I can now search that folder.`);
            }else results.push(await launchStep(step,store.get('roots',[])));
          } catch (e) { results.push({ error: e.message }); status = 'failed'; break; }
        }
        db.prepare('UPDATE approvals SET status=?,result=? WHERE id=?').run(status, JSON.stringify(results), row.id); store.event('action.' + status, { id: row.id, results });
        const message=status==='complete'?`Completed your approved request: ${JSON.parse(row.plan).title}.`:`The request failed: ${results.find(x=>x.error)?.error}. Earlier steps may already have completed.`;
        db.prepare('INSERT INTO messages(role,content) VALUES (?,?)').run('assistant',message);
        return json(res, 200, { status, results, message, settings:settings() });
      }
      if (route === '/api/history/clear') { db.exec('DELETE FROM messages'); store.event('chat.cleared', {}); return json(res, 200, { ok: true }); }
      fail('Not found', 404);
    }
    if (req.method !== 'GET') fail('Method not allowed', 405);
    const pages = { '/': ['index.html','text/html'], '/app.js': ['app.js','text/javascript'], '/style.css': ['style.css','text/css'], '/icon.svg': ['icon.svg','image/svg+xml'] };
    const asset = pages[route]; if (!asset) fail('Not found', 404);
    const content = await readFile(path.join(base, 'public', asset[0])); res.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(content);
  } catch (e) { if (!res.headersSent) json(res, e.status || 400, { error: e.message }); else res.end(); }
});
server.listen(port, '127.0.0.1', () => console.log(`JARVIS is ready at http://127.0.0.1:${port}\nData: ${process.env.JARVIS_DATA || path.join(base, 'data')}\nPress Ctrl+C to stop.`));
server.on('error', e => { console.error(e.message); process.exitCode = 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { clearInterval(sampler); clearInterval(cleaner); server.close(() => { db.close(); process.exit(0); }); });
