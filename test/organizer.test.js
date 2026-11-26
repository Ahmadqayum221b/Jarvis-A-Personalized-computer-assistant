import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../src/store.js';
import { createTask, listTasks, completeTask, claimDueTasks, parseReminder } from '../src/organizer.js';
import { validateWav } from '../src/voice.js';
import { liveSearch, validateStep } from '../src/pc.js';
import { answer } from '../src/assistant.js';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
test('relative reminders support natural word orders and units',()=>{
  const now=new Date('2026-11-26T10:00:00Z');
  assert.deepEqual(parseReminder('remind me in 20 minutes to take a break',now),{title:'take a break',dueAt:'2026-11-26T10:20:00.000Z'});
  assert.equal(parseReminder('remind me to check the build in 2 hours',now).dueAt,'2026-11-26T12:00:00.000Z');
  assert.equal(parseReminder('remind me in 5 seconds to test',now).title,'test');
  assert.throws(()=>parseReminder('remind me in 0 minutes to test',now));
  assert.equal(parseReminder('remind me to check the build',now),null);
});
test('calendar reminders respect Karachi timezone and rollover',()=>{
  const now=new Date('2026-11-26T10:00:00Z');
  assert.equal(parseReminder('remind me to check tomorrow at 9 am',now).dueAt,'2026-11-27T04:00:00.000Z');
  assert.equal(parseReminder('remind me to check at 4 pm',now).dueAt,'2026-11-26T11:00:00.000Z');
  assert.throws(()=>parseReminder('remind me to check today at 9 am',now),/passed/);
  assert.throws(()=>parseReminder('remind me to check at 25:70',now));
});
test('tasks persist, due alerts claim once and completion stops future alerts',()=>{
  const store=createStore(':memory:');
  try{
    const a=createTask(store,'Review the build','2026-11-26T11:00:00+05:00');
    assert.equal(a.due_at,'2026-11-26T06:00:00.000Z');
    assert.equal(claimDueTasks(store,new Date('2026-11-26T05:00:00Z')).length,0);
    assert.equal(claimDueTasks(store,new Date('2026-11-26T07:00:00Z')).length,1);
    assert.equal(claimDueTasks(store,new Date('2026-11-26T08:00:00Z')).length,0);
    completeTask(store,a.id);assert.equal(listTasks(store).length,0);assert.equal(listTasks(store,true)[0].status,'done');
    assert.throws(()=>createTask(store,'Something','2026-11-26T11:00:00'),/timezone/);
  }finally{store.db.close();}
});
test('reminders and tasks work even when the model is unavailable',async()=>{
  const store=createStore(':memory:');
  try{
    const a=await answer(store,'Remind me in 10 minutes to stretch',()=>({}));assert.match(a.content,/stretch/);
    const b=await answer(store,'Add task: finish the car controller',()=>({}));assert.match(b.content,/Added/);
    assert.equal(listTasks(store).length,2);
    createTask(store,'review the car controller');
    const c=await answer(store,'I finished the car controller task',()=>({}));assert.match(c.content,/Which task/);
    assert.equal(listTasks(store).length,3);
    await answer(store,'Mark task 2 done',()=>({}));assert.equal(listTasks(store).length,2);
    assert.equal(store.db.prepare('SELECT status FROM tasks WHERE id=2').get().status,'done');
  }finally{store.db.close();}
});
test('live filename search works without an index and stays inside approved roots',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'jarvis-live-'));
  try{
    await mkdir(path.join(root,'Assets'));await writeFile(path.join(root,'Assets','FoamController.cs'),'class Foam {}');await writeFile(path.join(root,'.env'),'hidden');
    const result=await liveSearch('find foam',[root]);assert.equal(result.matches[0].name,'FoamController.cs');
    assert.equal((await liveSearch('env',[root])).matches.length,0);
    assert.throws(()=>validateStep({type:'open_installed',id:'C:\\evil.exe'}));
  }finally{await rm(root,{recursive:true,force:true});}
});
test('polite task requests and unambiguous pronouns cause real state changes',async()=>{
  const store=createStore(':memory:');
  try{
    await answer(store,'Could you add a task to review the build',()=>({}));
    assert.equal(listTasks(store)[0].title,'review the build');
    const r=await answer(store,'Can you mark it done?',()=>({}));
    assert.match(r.content,/complete/);assert.equal(listTasks(store).length,0);
  }finally{store.db.close();}
});
test('voice input rejects invalid or oversized audio before invoking recognition',()=>{
  assert.throws(()=>validateWav(Buffer.from('not audio')));
  assert.throws(()=>validateWav(Buffer.alloc(2000001)));
});
