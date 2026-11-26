import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';

test('HTTP: access control, persistent memory, index/search, approval denial and export', async () => {
  const data=await mkdtemp(path.join(tmpdir(),'jarvis-http-'));const port=44317;
  const child=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:String(port),JARVIS_DATA:data},stdio:['ignore','pipe','pipe'],windowsHide:true});
  let stderr='';child.stderr.on('data',x=>stderr+=x);
  const base=`http://127.0.0.1:${port}`;
  try {
    await Promise.race([new Promise((resolve,reject)=>{child.stdout.on('data',x=>{if(String(x).includes('JARVIS is ready'))resolve();});child.on('exit',()=>reject(new Error(stderr)));}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('Server startup timeout')),10000).unref())]);
    const bootstrap=await (await fetch(base+'/api/bootstrap')).json();assert.ok(bootstrap.token);
    assert.equal((await fetch(base+'/api/state')).status,403);
    assert.equal((await fetch(base+'/api/bootstrap',{headers:{Origin:'https://evil.example'}})).status,403);
    const badHost = await new Promise((resolve,reject) => { const req=http.get(base+'/api/bootstrap',{headers:{Host:'evil.example'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject); });
    assert.equal(badHost,403);
    const headers={'X-Jarvis-Token':bootstrap.token,'Content-Type':'application/json'};
    const get=async p=>(await fetch(base+'/api/'+p,{headers})).json();
    const post=async(p,b)=>{const r=await fetch(base+'/api/'+p,{method:'POST',headers,body:JSON.stringify(b)});return {status:r.status,body:await r.json()};};
    assert.equal((await post('memories',{text:'My engine is Unity',category:'preference'})).status,201);
    assert.equal((await get('memories'))[0].text,'My engine is Unity');
    assert.equal((await post('workflows',{name:'Test',steps:[{type:'run_command',command:'whoami'}]})).status,400);
    assert.equal((await post('workflows',{name:'Test',steps:[{type:'open_app',app:'notepad'}]})).status,201);
    const w=(await get('workflows'))[0];const plan=await post('workflows/run',{id:w.id});
    assert.equal((await get('state')).approvals.length,1);
    const denied=await post('approvals',{id:plan.body.id,approve:false});
    assert.equal(denied.body.status,'denied');assert.match(denied.body.message,/declined/);
    assert.match((await get('messages')).at(-1).content,/declined/);
    assert.equal((await post('approvals',{id:plan.body.id,approve:true})).status,409);
    assert.equal((await get('state')).approvals.length,0);
    const expired=await post('workflows/run',{id:w.id});
    const expiryDb=new DatabaseSync(path.join(data,'jarvis.db'));
    expiryDb.prepare('UPDATE approvals SET created_at=? WHERE id=?').run('2000-01-01T00:00:00.000Z',expired.body.id);expiryDb.close();
    assert.equal((await post('approvals',{id:expired.body.id,approve:true})).status,409);
    assert.equal((await get('state')).approvals.length,0);
    assert.equal((await post('index',{})).status,202);
    for(let i=0;i<100;i++){const s=await get('state');if(!s.indexing)break;await new Promise(r=>setTimeout(r,30));}
    assert.ok((await get('search?q=jarvis')).length>0);
    const a=await get('analytics');assert.ok(a.evaluation.total>0);
    const csv=await fetch(base+'/api/export',{headers});assert.match(await csv.text(),/timestamp,cpu_percent/);
    const doc=await fetch(base+'/');assert.match(await doc.text(),/JARVIS/);assert.match(doc.headers.get('content-security-policy'),/frame-ancestors 'none'/);
    assert.equal((await fetch(base+'/src/store.js')).status,404);
  } finally { const exit=once(child,'exit');child.kill();await exit;await rm(data,{recursive:true,force:true}); }
});
