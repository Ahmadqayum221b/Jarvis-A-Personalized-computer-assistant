export function createTask(store, title, dueAt = null) {
  if (typeof title !== 'string' || !title.trim() || title.length > 1000) throw new Error('Give the task a title, up to 1,000 characters.');
  if (dueAt && (!Number.isFinite(Date.parse(dueAt)) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(dueAt))) throw new Error('Reminder time must include a timezone.');
  const due = dueAt ? new Date(dueAt).toISOString() : null;
  const id = Number(store.db.prepare('INSERT INTO tasks(title,due_at) VALUES (?,?)').run(title.trim(),due).lastInsertRowid);
  store.event(due ? 'reminder.created' : 'task.created', { id, title, due_at: due });
  return store.db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
}
export function listTasks(store, includeDone = false) {
  return store.db.prepare(`SELECT * FROM tasks ${includeDone ? '' : "WHERE status='open'"} ORDER BY status,CASE WHEN due_at IS NULL THEN 1 ELSE 0 END,due_at,id DESC LIMIT 100`).all();
}
export function completeTask(store, id) {
  const result = store.db.prepare("UPDATE tasks SET status='done' WHERE id=? AND status='open'").run(Number(id));
  if (!result.changes) throw new Error('That open task was not found.');
  store.event('task.completed',{id:Number(id)}); return {completed:Number(id)};
}
export function matchTask(store, description) {
  const tasks=listTasks(store);
  if(/^(?:it|this|that|the task)$/i.test(String(description).trim()))return tasks.length===1?tasks[0]:null;
  const id=String(description).match(/^(?:task\s*)?#?(\d+)$/i);
  if(id)return tasks.find(t=>t.id===Number(id[1]))||null;
  const words=text=>(String(text).toLowerCase().match(/[a-z0-9]+/g)||[]).filter(w=>!['the','my','a','an','task','tasks','to','please','as','done','completed','complete'].includes(w));
  const query=words(description);if(!query.length)return null;
  const candidates=tasks.filter(t=>{const title=words(t.title);return query.every(w=>title.includes(w));});
  return candidates.length===1?candidates[0]:null;
}
export function claimDueTasks(store, now = new Date()) {
  store.db.exec('BEGIN IMMEDIATE');
  try {
    const rows = store.db.prepare("SELECT * FROM tasks WHERE status='open' AND due_at<=? AND notified_at IS NULL ORDER BY due_at LIMIT 10").all(now.toISOString());
    for (const row of rows) store.db.prepare('UPDATE tasks SET notified_at=? WHERE id=?').run(now.toISOString(),row.id);
    store.db.exec('COMMIT'); return rows;
  } catch (e) {store.db.exec('ROLLBACK');throw e;}
}
export function parseReminder(text, now = new Date(), timezone = 'Asia/Karachi') {
  const relative = text.match(/^remind me (?:in\s+)?(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\s+(?:to\s+|about\s+)?(.+)$/i)
    || text.match(/^remind me (?:to\s+)?(.+?)\s+in\s+(\d+(?:\.\d+)?)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)$/i)?.map((v,i,a)=>i===1?a[2]:i===2?a[3]:i===3?a[1]:v);
  if (relative) {
    const factor = /^s/i.test(relative[2])?1000:/^m/i.test(relative[2])?60000:/^h/i.test(relative[2])?3600000:86400000;
    const delay = Number(relative[1])*factor;
    if (delay <= 0 || delay > 365*86400000) throw new Error('Choose a reminder from one second to one year from now.');
    return {title:relative[3].trim(),dueAt:new Date(now.getTime()+delay).toISOString()};
  }
  const at=text.match(/^remind me\s+(?:to\s+)?(.+?)\s+(?:(tomorrow|today)\s+)?at\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?[.!?]?$/i);
  if (!at) return null;
  let hour=Number(at[3]);const minute=Number(at[4]||0);
  if (minute>59 || hour>23 || (at[5]&&(hour<1||hour>12))) throw new Error('Use a valid time, such as tomorrow at 9 am.');
  if (at[5]) hour=hour%12+(/pm/i.test(at[5])?12:0);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(now).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
  let target=Date.UTC(parts.year,parts.month-1,parts.day+(at[2]?.toLowerCase()==='tomorrow'?1:0),hour,minute);
  // Resolve the timezone's offset at the target date rather than assuming the host timezone.
  let utc=target;
  for(let i=0;i<3;i++) {const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(utc)).filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));utc=target-(Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second)-utc);}
  if (utc<=now.getTime()) {if(at[2]?.toLowerCase()==='today')throw new Error('That time has already passed today.');utc+=86400000;}
  return {title:at[1].trim(),dueAt:new Date(utc).toISOString()};
}
