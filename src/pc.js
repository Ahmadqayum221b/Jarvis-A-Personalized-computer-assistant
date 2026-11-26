import os from 'node:os';
import path from 'node:path';
import { realpath, stat, readdir, readFile } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
const exec = promisify(execFile);
export const APPS = process.platform === 'win32' ? { notepad: 'notepad.exe', calculator: 'calc.exe', explorer: 'explorer.exe', vscode: 'code.cmd', unity: 'Unity Hub.exe', blender: 'blender.exe' } : {};
export const inside = (root, target) => { const r = path.relative(root, target); return r === '' || (!r.startsWith(`..${path.sep}`) && r !== '..' && !path.isAbsolute(r)); };
export async function allowedPath(input, roots) {
  const target = await realpath(path.resolve(input));
  for (const root of roots) { try { if (inside(await realpath(root), target)) return target; } catch {} }
  throw new Error('Path is outside your approved folders. Add its folder in Settings first.');
}
let previous = os.cpus();
export function sampleSystem() {
  const now = os.cpus(); let idle = 0, total = 0;
  now.forEach((c, i) => { const p = previous[i] || c; idle += c.times.idle - p.times.idle; total += Object.keys(c.times).reduce((s, k) => s + c.times[k] - p.times[k], 0); }); previous = now;
  const totalMemory = os.totalmem(), used = totalMemory - os.freemem();
  return { timestamp: new Date().toISOString(), cpu: total ? Math.max(0, Math.min(100, 100 * (1 - idle / total))) : 0, memory: used / totalMemory * 100, used_gb: used / 2 ** 30, total_gb: totalMemory / 2 ** 30 };
}
export async function processes() {
  if (process.platform !== 'win32') return [];
  const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 Id,ProcessName,@{N="MemoryMB";E={[math]::Round($_.WorkingSet64/1MB,1)}} | ConvertTo-Json -Compress'], { timeout: 10000, windowsHide: true, maxBuffer: 256000 });
  return JSON.parse(stdout || '[]');
}
export async function gitStatus(root, roots) {
  const cwd = await allowedPath(root, roots);
  const { stdout } = await exec('git', ['-C', cwd, 'status', '--short', '--branch'], { timeout: 10000, maxBuffer: 256000, windowsHide: true });
  return { path: cwd, status: stdout.trim() || 'Working tree clean' };
}
export async function readApproved(file, roots) {
  const p = await allowedPath(file, roots); const s = await stat(p);
  if (!s.isFile() || s.size > 256000) throw new Error('Read supports text files up to 256 KB.');
  if (/(^|[\\/])(\.env[^\\/]*|\.ssh|\.aws|credentials[^\\/]*|secrets?[^\\/]*|[^\\/]*\.(?:pem|key|pfx))($|[\\/])/i.test(p)) throw new Error('Credential files are excluded.');
  const content = await readFile(p, 'utf8'); if (content.includes('\0')) throw new Error('Binary files cannot be read.');
  return { path: p, content };
}
const skip = new Set(['node_modules', '.git', '.venv', 'Library', 'Temp', 'obj', 'bin', 'data', '.aws', '.ssh', '.codex', '.agents']);
const extensions = new Set(['.txt', '.md', '.cs', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.py', '.json', '.gd', '.shader', '.html', '.css', '.yaml', '.yml']);
let catalogCache;
export async function resolveApp(name) {
  const normalized=String(name).toLowerCase().replace(/^(?:my|the)\s+/,'').replace(/\s+/g,' ').trim();
  const aliases={'vs code':'vscode','visual studio code':'vscode','file explorer':'explorer','unity hub':'unity'};
  const key=aliases[normalized]||normalized;
  const all=await installedApps();
  if(Object.hasOwn(APPS,key)){
    const names={unity:'unity hub',vscode:'visual studio code',blender:'blender',notepad:'notepad',calculator:'calculator',explorer:'file explorer'};
    const match=all.find(a=>a.name.toLowerCase()===names[key]||a.name.toLowerCase().startsWith(names[key]+' '));
    if(match)return {name:match.name,step:{type:'open_installed',id:match.id}};
    if(['notepad','calculator','explorer'].includes(key))return {name:key,step:{type:'open_app',app:key}};
    if(key==='vscode'){try{await stat(path.join(process.env.LOCALAPPDATA||'','Programs','Microsoft VS Code','Code.exe'));return {name:'VS Code',step:{type:'open_app',app:key}};}catch{}}
    return null;
  }
  const exact=all.find(a=>a.name.toLowerCase()===normalized);
  const matches=exact?[exact]:all.filter(a=>a.name.toLowerCase().includes(normalized));
  if(matches.length===1)return {name:matches[0].name,step:{type:'open_installed',id:matches[0].id}};
  return null;
}
export async function installedApps(refresh = false) {
  if(catalogCache&&!refresh)return catalogCache;
  const apps=[];
  const roots=[path.join(process.env.APPDATA||os.homedir(),'Microsoft','Windows','Start Menu','Programs'),path.join(process.env.ProgramData||'C:\\ProgramData','Microsoft','Windows','Start Menu','Programs')];
  async function walk(dir,depth=0){
    if(depth>7)return;
    for(const e of await readdir(dir,{withFileTypes:true}).catch(()=>[])){
      if(e.isSymbolicLink())continue;
      const p=path.join(dir,e.name);
      if(e.isDirectory())await walk(p,depth+1);
      else if(e.name.endsWith('.lnk')&&!/uninstall|setup|repair|reset|installer/i.test(e.name))apps.push({id:createHash('sha256').update(p.toLowerCase()).digest('hex'),name:e.name.slice(0,-4),shortcut:p});
    }
  }
  for(const r of roots)await walk(r);
  catalogCache=apps.sort((a,b)=>a.name.localeCompare(b.name));return catalogCache;
}
export async function liveSearch(query, roots, {limit=15,maxEntries=20000}={}) {
  const terms=String(query).toLowerCase().replace(/\b(find|search|locate|my|the|a|file|files|folder|folders|please|for)\b/g,' ').match(/[\p{L}\p{N}_.#-]+/gu)||[];
  if(!terms.length)return {matches:[],scanned:0,truncated:false};
  let scanned=0;const matches=[];const started=Date.now();const visited=new Set();
  async function walk(dir,depth=0){
    if(depth>12||scanned>=maxEntries||Date.now()-started>8000)return;
    for(const e of await readdir(dir,{withFileTypes:true}).catch(()=>[])){
      if(scanned++>=maxEntries||Date.now()-started>8000)return;
      if(e.isSymbolicLink()||skip.has(e.name)||e.name.startsWith('.')||/credential|secret|token/i.test(e.name))continue;
      const p=path.join(dir,e.name);const lower=e.name.toLowerCase();
      if(terms.every(t=>lower.includes(t))){
        try{const safe=await allowedPath(p,roots);const s=await stat(safe);matches.push({path:safe,name:e.name,kind:e.isDirectory()?'folder':'file',modified:s.mtimeMs,size:s.size});}catch{}
      }
      if(e.isDirectory())await walk(p,depth+1);
    }
  }
  for(const r of roots){try{const real=await realpath(r);if(!visited.has(real)){visited.add(real);await walk(real);}}catch{}}
  return {matches:matches.sort((a,b)=>b.modified-a.modified).slice(0,limit),scanned,truncated:scanned>=maxEntries||Date.now()-started>8000};
}
async function shellOpen(target,args=[]) {
  // Values stay in environment variables; no user text is interpolated into code.
  await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$ErrorActionPreference='Stop'; if ($env:JARVIS_OPEN_ARGS -eq '[]') {Start-Process -FilePath $env:JARVIS_OPEN_TARGET} else { $a=ConvertFrom-Json $env:JARVIS_OPEN_ARGS; Start-Process -FilePath $env:JARVIS_OPEN_TARGET -ArgumentList $a }"],{env:{...process.env,JARVIS_OPEN_TARGET:target,JARVIS_OPEN_ARGS:JSON.stringify(args)},timeout:15000,maxBuffer:100000,windowsHide:true});
}
export async function indexFolders(store, roots) {
  const { db } = store; const job = Number(db.prepare('INSERT INTO jobs(started_at,status) VALUES (?,?)').run(new Date().toISOString(), 'running').lastInsertRowid);
  let files = 0, skipped = 0; const docs = [], seen = new Set();
  async function walk(dir, depth = 0) {
    if (depth > 14 || files >= 5000) { skipped++; return; }
    const entries = await readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      if (skip.has(e.name) || e.name.startsWith('.env') || /credential|secret|token/i.test(e.name) || e.isSymbolicLink()) { skipped++; continue; }
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p, depth + 1);
      else if (e.isFile() && extensions.has(path.extname(e.name).toLowerCase()) && !seen.has(p) && files < 5000) {
        try {
          const checked = await allowedPath(p, roots); const s = await stat(checked);
          if (s.size > 256000) { skipped++; continue; }
          const content = await readApproved(checked, roots);
          seen.add(p); docs.push([p, e.name, `${e.name}\n${content.content.slice(0, 32000)}`, s.mtimeMs, s.size]); files++;
        } catch { skipped++; }
      }
    }
  }
  try {
    for (const root of roots) await walk(await realpath(root));
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM documents'); const put = db.prepare('INSERT INTO documents VALUES (?,?,?,?,?)');
      for (const row of docs) put.run(...row);
      db.prepare('UPDATE jobs SET finished_at=?,status=?,files=?,skipped=? WHERE id=?').run(new Date().toISOString(), 'complete', files, skipped, job); db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    store.event('index.complete', { job, files, skipped });
  } catch (e) { db.prepare('UPDATE jobs SET finished_at=?,status=?,error=? WHERE id=?').run(new Date().toISOString(), 'failed', e.message, job); store.event('index.failed', { error: e.message }); }
  return { job, files, skipped };
}
export function validateStep(step) {
  if (!step || typeof step !== 'object') throw new Error('Invalid workflow step.');
  if (step.type === 'open_app') { if (!Object.hasOwn(APPS, step.app)) throw new Error('Choose an app from the app allowlist.'); return { type: step.type, app: step.app }; }
  if (step.type === 'open_url') { const u = new URL(step.url); if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) throw new Error('Only HTTP(S) URLs without credentials are supported.'); return { type: step.type, url: u.href }; }
  if(step.type==='open_installed'&&typeof step.id==='string'&&/^[a-f0-9]{64}$/.test(step.id))return {type:step.type,id:step.id};
  if(step.type==='open_path'&&typeof step.path==='string'&&path.isAbsolute(step.path))return {type:step.type,path:step.path};
  if(step.type==='approve_folder'&&typeof step.path==='string'&&path.isAbsolute(step.path))return {type:step.type,path:step.path};
  if(step.type==='open_unity_project'&&typeof step.path==='string'&&path.isAbsolute(step.path))return {type:step.type,path:step.path};
  throw new Error('Unsupported or invalid launch step.');
}
export async function launchStep(raw, roots = []) {
  const step = validateStep(raw);
  if (process.platform !== 'win32') throw new Error('Desktop actions currently require Windows.');
  if(step.type==='open_unity_project'){
    const project=await allowedPath(step.path,roots);
    if(!(await stat(path.join(project,'Assets'))).isDirectory())throw new Error('This does not appear to be a Unity project.');
    const versionText=await readFile(path.join(project,'ProjectSettings','ProjectVersion.txt'),'utf8');
    const version=versionText.match(/^m_EditorVersion:\s*([\w.]+)\s*$/m)?.[1];if(!version)throw new Error('Unity Editor version could not be determined.');
    const executable=path.join(process.env.ProgramFiles||'C:\\Program Files','Unity','Hub','Editor',version,'Editor','Unity.exe');
    await stat(executable);
    const unity=spawn(executable,['-projectPath',project],{detached:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{unity.once('spawn',resolve);unity.once('error',reject);});unity.unref();return {launched:'Unity',project,version};
  }
  if(step.type==='open_installed'){
    const app=(await installedApps(true)).find(a=>a.id===step.id);if(!app)throw new Error('This app is no longer in the installed app catalog.');
    await shellOpen(app.shortcut);return {launched:app.name};
  }
  if(step.type==='open_path'){
    const target=await allowedPath(step.path,roots);const info=await stat(target);
    if(!info.isDirectory())throw new Error('Open-folder actions accept directories only.');
    await shellOpen('explorer.exe',[`"${target}"`]);return {opened:target};
  }
  if(step.type==='open_url'){await shellOpen(step.url);return {launched:step};}
  if(step.type==='open_app'){
    const aliases={vscode:['Visual Studio Code'],unity:['Unity Hub'],blender:['Blender'],notepad:['Notepad'],calculator:['Calculator'],explorer:[]};
    const app=(await installedApps()).find(a=>aliases[step.app]?.some(n=>a.name.toLowerCase()===n.toLowerCase()||a.name.toLowerCase().startsWith(n.toLowerCase()+' ')));
    if(app){await shellOpen(app.shortcut);return {launched:app.name};}
  }
  let child;
  if (step.type === 'open_url') {
    // Pass the URL through an environment variable, never through PowerShell code.
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:JARVIS_OPEN_URL'], { env: { ...process.env, JARVIS_OPEN_URL: step.url }, windowsHide: true, stdio: 'ignore', detached: true });
  } else {
    // Shell-free execution; code.cmd cannot run without cmd, so resolve its JS launcher.
    if (step.app === 'vscode') {
      const exe = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Microsoft VS Code', 'Code.exe');
      child = spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false });
    } else if (step.app === 'unity') {
      child = spawn(path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Unity Hub', 'Unity Hub.exe'), [], { detached: true, stdio: 'ignore' });
    } else child = spawn(APPS[step.app], [], { detached: true, stdio: 'ignore' });
  }
  await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', reject); }); child.unref();
  return { launched: step };
}
