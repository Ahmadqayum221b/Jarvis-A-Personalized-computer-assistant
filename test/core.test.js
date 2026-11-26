import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createStore } from '../src/store.js';
import { IntentModel, rankDocuments, detectAnomalies } from '../src/ml.js';
import { allowedPath, inside, indexFolders, validateStep, readApproved } from '../src/pc.js';
import { propose, answer, cleanModelText } from '../src/assistant.js';

test('intent model learns command classes and reports held-out results', () => {
  const m = new IntentModel();
  assert.equal(m.predict('check cpu memory usage').intent,'system');
  assert.equal(m.predict('search my scripts').intent,'search');
  assert.equal(m.predict('nonsensezzz').confidence,0);
  const metrics=m.evaluate(); assert.equal(metrics.total,39); assert.ok(metrics.accuracy > 0 && metrics.accuracy <= 1);
});
test('TF-IDF ranks relevant files without inventing matches', () => {
  const docs=[{path:'foam.cs',text:'vehicle foam wash soap bubbles'},{path:'music.md',text:'orchestra music piano ambient'}];
  assert.equal(rankDocuments('foam soap',docs)[0].path,'foam.cs');
  assert.deepEqual(rankDocuments('unrelatedtoken',docs),[]);
});
test('model reasoning markup is excluded from displayed replies',()=>{
  assert.equal(cleanModelText('<think>private draft</think>Ready to help.'),'Ready to help.');
  assert.equal(cleanModelText('draft without opening tag</think>Final answer'),'Final answer');
  assert.equal(cleanModelText('<think>unfinished draft'),'');
});
test('anomaly detector warms up, ignores normal readings and detects spikes', () => {
  const history=Array.from({length:40},(_,i)=>({cpu:20+i%5,memory:40+i%3}));
  assert.equal(detectAnomalies({cpu:99,memory:40},history.slice(0,10)).ready,false);
  assert.equal(detectAnomalies({cpu:22,memory:41},history).alerts.length,0);
  assert.equal(detectAnomalies({cpu:99,memory:41},history).alerts[0].metric,'cpu');
});
test('indexing excludes credentials and stale records; path access is confined', async () => {
  const root=await mkdtemp(path.join(tmpdir(),'jarvis-test-')); const approved=path.join(root,'project');
  const store=createStore(':memory:');
  try {
    await mkdir(approved); await writeFile(path.join(approved,'design.md'),'snow collecting mechanic');
    await writeFile(path.join(approved,'.env'),'SECRET=private'); await writeFile(path.join(root,'outside.txt'),'outside');
    await assert.rejects(allowedPath(path.join(root,'outside.txt'),[approved]),/outside/);
    await assert.rejects(readApproved(path.join(approved,'.env'),[approved]),/Credential/);
    assert.equal(inside(approved,path.join(root,'project-evil','x')),false);
    await indexFolders(store,[approved]); assert.equal(store.db.prepare('SELECT count(*) n FROM documents').get().n,1);
    await rm(path.join(approved,'design.md')); await indexFolders(store,[approved]); assert.equal(store.db.prepare('SELECT count(*) n FROM documents').get().n,0);
  } finally {store.db.close();await rm(root,{recursive:true,force:true});}
});
test('workflow validation blocks executable injection and non-web URLs', () => {
  assert.throws(()=>validateStep({type:'open_app',app:'notepad.exe & calc.exe'}));
  assert.throws(()=>validateStep({type:'open_app',app:'constructor'}));
  assert.throws(()=>validateStep({type:'open_url',url:'file:///C:/secret'}));
  assert.throws(()=>validateStep({type:'open_url',url:'https://user:password@example.com'}));
  assert.throws(()=>validateStep({type:'run_command',command:'whoami'}));
  assert.deepEqual(validateStep({type:'open_app',app:'notepad'}),{type:'open_app',app:'notepad'});
});
test('proposals persist exact plans without running them; explicit memory persists', async () => {
  const store=createStore(':memory:');
  try {
    const plan=propose(store,'Test',[{type:'open_app',app:'notepad'}]);
    assert.equal(store.db.prepare('SELECT status FROM approvals WHERE id=?').get(plan.id).status,'pending');
    const result=await answer(store,'Remember that I use Unity',()=>({}));
    assert.match(result.content,/Saved/);assert.equal(store.db.prepare('SELECT text FROM memories').get().text,'I use Unity');
    assert.equal(store.db.prepare('SELECT count(*) n FROM messages').get().n,2);
  } finally {store.db.close();}
});
test('Ollama tool loop supplies memory evidence and only proposes desktop actions', async t => {
  const store=createStore(':memory:'); let round=0; const requests=[];
  store.set('roots',[]);store.set('model','test-model');store.set('aiEnabled',true);
  store.db.prepare('INSERT INTO memories(text) VALUES (?)').run('I use Unity for mobile games');
  t.mock.method(globalThis,'fetch',async (url,options)=>{
    if(String(url).endsWith('/api/tags')) return new Response(JSON.stringify({models:[{name:'test-model'}]}));
    requests.push(JSON.parse(options.body));round++;
    const message=round===1?{role:'assistant',content:'',tool_calls:[{function:{name:'recall_memory',arguments:{query:'Unity'}}},{function:{name:'propose_app',arguments:{app:'notepad'}}},{function:{name:'run_command',arguments:{command:'whoami'}}}]}:{role:'assistant',content:'You use Unity. Opening Notepad is awaiting approval.'};
    return new Response(JSON.stringify({message}));
  });
  try {
    const result=await answer(store,'Recall my engine and prepare Notepad',()=>({}));
    assert.match(result.provider,/Ollama/);assert.equal(result.approvals.length,1);
    assert.equal(store.db.prepare('SELECT status FROM approvals').get().status,'pending');
    const evidence=requests[1].messages.filter(x=>x.role==='tool');
    assert.match(evidence[0].content,/Unity/);assert.match(evidence[2].content,/Unknown tool/);
    assert.equal(result.trace.length,2);assert.equal(round,2);
  } finally {store.db.close();}
});
