const icons = {
  overview:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  assistant:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5Z"/>',
  memory:'<path d="M9 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M9 10h6m-6 4h6"/>',
  workflows:'<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="15" width="6" height="6" rx="1"/><path d="M9 6h6a3 3 0 0 1 3 3v6M6 9v9h9"/>',
  data:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0"/>',
  settings:'<path d="m9 3-1 3-3 1-2 3 2 2v3l3 1 1 3h5l1-3 3-1 2-3-2-2V7l-3-1-1-3Z"/><circle cx="11.5" cy="11" r="3"/>',
  cpu:'<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4m6-4v4m-6 12v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/><rect x="9" y="9" width="6" height="6" rx="1"/>',
  ram:'<rect x="3" y="6" width="18" height="11" rx="2"/><path d="M7 10v3m5-3v3m5-3v3M6 17v3m4-3v3m4-3v3m4-3v3"/>',
  activity:'<path d="M2 12h5l3-8 4 16 3-8h5"/>',
  arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
  send:'<path d="M12 19V5m-5 5 5-5 5 5"/>',
  mic:'<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',
  folder:'<path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v11H3Z"/>',
  search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6v14h12V6M10 10v6m4-6v6"/>',
  play:'<path d="m8 4 12 8-12 8Z"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  git:'<circle cx="6" cy="5" r="3"/><circle cx="18" cy="5" r="3"/><circle cx="6" cy="19" r="3"/><path d="M6 8v8m12-8c0 5-12 2-12 7"/>',
  shield:'<path d="m12 2 8 3v7c0 5-8 10-8 10S4 17 4 12V5Z"/><path d="m8 12 3 3 5-6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.activity}</svg>`;
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formatReply = text => esc(text).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/`([^`]+)`/g,'<code>$1</code>');
const $ = s => document.querySelector(s);
const labels = {assistant:'Assistant', today:'Tasks & reminders', apps:'My apps', overview:'PC overview', memory:'Memory', workflows:'Workflows', data:'Data lab', settings:'Settings'};
let token, settings, state, currentPage, model, sending = false, messages = [], events = [], memories = [], workflows = [];
let workflowSteps = [{ type: 'open_app', app: 'vscode' }];
let audioSession=null, replyAudio=null, voiceBusy=false, lastReminderIds=new Set();
let toastTimer;
function toast(text) { $('#toast').textContent = text; $('#toast').style.display = 'block'; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').style.display = 'none', 5500); }
async function api(route, data, retry = true) {
  const r = await fetch('/api/' + route, { method: data === undefined ? 'GET' : 'POST', headers: { 'X-Jarvis-Token': token || '', ...(data === undefined ? {} : {'Content-Type':'application/json'}) }, ...(data === undefined ? {} : {body:JSON.stringify(data)}) });
  if(r.status===403&&route!=='bootstrap'&&retry){const b=await api('bootstrap',undefined,false);token=b.token;settings=b.settings;return api(route,data,false);}
  const b = await r.json(); if (!r.ok) throw new Error(b.error || 'Request failed'); if(route==='approvals'&&b.settings)settings=b.settings; return b;
}
function timeAgo(value) { const seconds = Math.max(0, Math.floor((Date.now()-Date.parse(value))/1000)); return seconds<60?'Just now':seconds<3600?`${Math.floor(seconds/60)}m ago`:seconds<86400?`${Math.floor(seconds/3600)}h ago`:`${Math.floor(seconds/86400)}d ago`; }
function heading(title, description, right = '', eyebrow = 'YOUR PERSONAL COMMAND CENTER') { return `<div class="page-heading"><div><div class="eyebrow">${eyebrow}</div><h1>${title}</h1><p class="subtext">${description}</p></div>${right}</div>`; }
function empty(text, name = 'memory') { return `<div class="empty">${icon(name)}<p>${text}</p></div>`; }
function button(text, action, name = '', cls = '') { return `<button class="button ${cls}" data-action="${action}">${name?icon(name):''}${text}</button>`; }
function sparkline(key, color = '#b69ae5') {
  const values = (state?.history || []).slice(-24).map(x => x[key]);
  if (values.length < 2) return '';
  const points = values.map((v,i)=>`${i/(values.length-1)*88},${29-v/100*28}`).join(' ');
  return `<svg class="metric-chart" viewBox="0 0 88 30" aria-hidden="true"><polyline points="${points}" fill="none" stroke="${color}" stroke-width="1.4"/></svg>`;
}
function metricCards() {
  const s = state.metrics;
  return `<div class="metric"><div class="metric-title">${icon('cpu')}CPU usage</div><span class="metric-note">LIVE</span><div class="metric-value">${s.cpu.toFixed(1)}<small>%</small></div><div class="metric-foot">Across all processor cores</div>${sparkline('cpu')}</div><div class="metric"><div class="metric-title">${icon('ram')}Memory usage</div><span class="metric-note">LIVE</span><div class="metric-value">${s.used_gb.toFixed(1)}<small>/ ${s.total_gb.toFixed(0)} GB</small></div><div class="metric-foot">${s.memory.toFixed(1)}% of physical memory</div>${sparkline('memory','#8ac5af')}</div><div class="metric"><div class="metric-title">${icon('data')}Knowledge indexed</div><span class="metric-note">LOCAL</span><div class="metric-value">${state.counts.documents.toLocaleString()}<small>files</small></div><div class="metric-foot">${state.counts.memories} saved memories · SQLite storage</div></div>`;
}
function commandForm(id = 'command') { return `<form class="command-form" id="${id}">${icon('assistant')}<input name="prompt" aria-label="Message JARVIS" placeholder="Talk to me naturally. What do you need?" autocomplete="off" maxlength="6000" required><button type="button" class="voice-button" data-action="voice" aria-label="Talk to JARVIS" title="Talk to JARVIS — offline voice">${icon('mic')}</button><button class="send-button" type="submit" aria-label="Send message">${icon('send')}</button></form>`; }
function taskRows(tasks=state.tasks||[],limit=5){
  return tasks.length?tasks.slice(0,limit).map(t=>`<div class="task-row"><button class="task-check" data-complete-task="${t.id}" aria-label="Complete ${esc(t.title)}">${icon('check')}</button><div><span>${esc(t.title)}</span><small class="${t.due_at&&Date.parse(t.due_at)<Date.now()?'warning':'muted'}">${t.due_at?new Date(t.due_at).toLocaleString('en-GB',{timeZone:settings.timezone,dateStyle:'medium',timeStyle:'short'}):'No due date'}</small></div></div>`).join(''):empty('Nothing on your list yet.<br>Tell me what you need to get done.','check');
}
async function todayPage(){
  const tasks=await api('tasks');if(currentPage!=='today')return;
  $('#main').innerHTML=heading('Let’s make room for your day.','Tasks and reminders that you can add naturally in conversation.','','YOUR DAY')+`<div class="content-grid"><section class="panel"><div class="panel-header"><h2>On your list</h2><span class="chip">${tasks.filter(t=>t.status==='open').length} OPEN</span></div><div class="panel-body">${taskRows(tasks.filter(t=>t.status==='open'),100)}</div>${tasks.some(t=>t.status==='done')?`<details class="panel-body"><summary class="muted">Completed tasks</summary>${tasks.filter(t=>t.status==='done').map(t=>`<p class="completed-task">✓ ${esc(t.title)}</p>`).join('')}</details>`:''}</section><section class="panel"><div class="panel-header"><h2>Add something</h2></div><form class="panel-body" id="task-form"><div class="field"><label for="task-title">Task or reminder</label><input id="task-title" name="title" placeholder="Push the game build to GitHub" maxlength="1000" required></div><div class="field"><label for="task-due">Remind me at (optional)</label><input id="task-due" name="due" type="datetime-local"><small>Uses this browser’s local timezone. Chat reminders use ${esc(settings.timezone)}.</small></div><button class="button primary" type="submit">${icon('plus')} Add to my list</button><p class="subtext section-space">With the tray companion running, reminder alerts appear even when the browser is closed. Overdue reminders stay on this list.</p><button class="button section-space" data-action="notifications" type="button">Enable desktop alerts</button></form></section></div>`;
}
async function appsPage(){
  const apps=await api('apps');if(currentPage!=='apps')return;
  $('#main').innerHTML=heading('Your tools, within reach.','Apps discovered from your Windows Start menu. Launch them here or just ask.','','MY APPS')+`<input class="search-input" id="app-filter" placeholder="Find an installed app…" aria-label="Filter apps"><div class="app-grid section-space">${apps.map(a=>`<button class="panel app-tile" data-launch-app="${a.id}" data-app-name="${esc(a.name.toLowerCase())}"><span class="app-letter">${esc(a.name[0])}</span><span>${esc(a.name)}</span>${icon('arrow')}</button>`).join('')||empty('No Start menu shortcuts were found. Built-in Notepad, Calculator, and Explorer commands remain available.','workflows')}</div>`;
}
function eventTitle(e) { return ({'assistant.response':'Assistant request completed','memory.created':'A new memory was saved','memory.deleted':'Memory removed','index.complete':'Knowledge index updated','index.failed':'Index needs attention','workflow.created':'Workflow created','action.proposed':'An action is ready for review','action.complete':'Desktop action launched','action.failed':'Desktop action could not launch','action.denied':'Action request declined','settings.updated':'Workspace preferences updated','tool.read_or_propose':'Assistant used a tool','chat.cleared':'Conversation cleared'})[e.kind] || e.kind; }
function activityList(limit = 4) {
  return events.length ? `<div class="activity-list">${events.slice(0,limit).map(e=>`<div class="activity-row"><span class="activity-icon">${icon(e.kind.startsWith('memory')?'memory':e.kind.startsWith('index')?'data':e.kind.startsWith('action')?'workflows':'assistant')}</span><div>${esc(eventTitle(e))}<span class="activity-detail">${esc(e.payload.provider || e.payload.name || e.payload.tool || (e.payload.files !== undefined ? `${e.payload.files} files · ${e.payload.skipped} skipped` : 'Local workspace'))}</span></div><small>${timeAgo(e.timestamp)}</small></div>`).join('')}</div>` : empty('Your activity will appear here as you use JARVIS.','activity');
}
function insights() {
  const a = state.anomalies;
  return `${a.alerts.map(x=>`<div class="insight"><span class="insight-marker"></span><div><div class="insight-title">Resource spike detected</div><p>${esc(x.message)} Current: ${x.value.toFixed(1)}% · Baseline: ${x.baseline.toFixed(1)}%.</p></div></div>`).join('')}${!a.alerts.length?`<div class="insight"><span class="insight-marker green"></span><div><div class="insight-title">${a.ready?'Your system is in view':'Learning your baseline'}</div><p>${a.ready?'No unusual CPU or memory spikes detected against your recent resource history.':`${a.samples} of ${a.required} samples collected. Anomaly detection starts after about 2½ minutes of monitoring.`}</p></div></div>`:''}<div class="insight"><span class="insight-marker"></span><div><div class="insight-title">${model?.ready && settings.aiEnabled?'Local AI is connected':'Make room for a bigger brain'}</div><p>${model?.ready && settings.aiEnabled?`Using ${esc(model.selected)} through Ollama. Tool requests stay subject to your permissions.`:'Built-in commands are ready. Connect Ollama for conversation and AI tool planning.'}</p><a class="text-link" href="#settings">${model?.ready && settings.aiEnabled?'Model preferences':'Connect a model'} ↗</a></div></div>`;
}
function pendingBanner() { return state.approvals.length ? `<div class="approval-banner">${icon('shield')} ${state.approvals.length} action request${state.approvals.length>1?'s':''} awaiting your review<button class="button" data-review="${esc(state.approvals[0].id)}">Review request ${icon('arrow')}</button></div>` : ''; }
async function overview() {
  [events,memories] = await Promise.all([api('events'),api('memories')]);
  if (currentPage !== 'overview') return;
  const hour = new Date().getHours();
  $('#main').innerHTML = heading(`${hour<12?'Good morning':hour<18?'Good afternoon':'Good evening'}, Ahmad.`, 'A little less busywork. A little more possibility.', `<span class="date-pill">${icon('clock')}${new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'})}</span>`) + `<div id="pending">${pendingBanner()}</div><div class="metrics" id="metrics">${metricCards()}</div><div class="overview-grid"><section class="panel assistant-panel"><div class="panel-header"><div class="label-with-dot"><span class="online-dot"></span> Your assistant is ready</div><span class="chip">${settings.aiEnabled&&model?.ready?'LOCAL AI':'COMMAND MODE'}</span></div><div class="orb-stage"><div class="orb"></div></div><div class="hero-copy"><h2>What shall we work on?</h2><p>Your ideas. Your tools. One place to bring them together.</p></div>${commandForm()}<div class="suggestions"><button data-prompt="What is using RAM?">${icon('cpu')} Check my PC</button><button data-prompt="Find project">${icon('search')} Find a file</button><button data-prompt="What do you remember?">${icon('memory')} Recall a memory</button></div></section><div class="right-stack"><section class="panel"><div class="panel-header"><h2 class="section-icon">${icon('assistant')} A little ahead of you</h2><span class="chip">INSIGHTS</span></div><div id="insights">${insights()}</div></section><section class="panel"><div class="panel-header"><h2>Quick actions</h2><span class="muted">↗</span></div><div class="quick-actions"><button class="quick-action" data-prompt="Open vscode">${icon('workflows')} Open VS Code</button><button class="quick-action" data-prompt="Check git status">${icon('git')} Git status</button><a class="quick-action" href="#memory">${icon('plus')} Save a memory</a><a class="quick-action" href="#data">${icon('folder')} Index my files</a></div></section></div></div><div class="lower-grid"><section class="panel"><div class="panel-header"><h2>Recent activity</h2><a class="text-link" href="#data">View all ↗</a></div><div id="recent-activity">${activityList()}</div></section><section class="panel"><div class="panel-header"><h2>On your mind</h2><a class="text-link" href="#memory">${icon('plus')}</a></div>${memories.length?`<div class="memory-preview"><span class="tag">${esc(memories[0].category)}</span><p>${esc(memories[0].text)}</p><small class="muted">Saved ${timeAgo(memories[0].created_at)}</small></div>`:empty('Give your next session a head start.<br>Save a task, project, or preference.')}</section></div>`;
}
function renderMessages() {
  const box = $('#chat-messages'); if (!box) return;
  box.innerHTML = messages.length ? messages.map(m=>`<div class="chat-message ${m.role==='user'?'user':''}"><div class="message-avatar">${m.role==='user'?'A':icon('assistant')}</div><div><div class="bubble">${m.role==='user'?esc(m.content):formatReply(m.content)}</div>${m.provider?`<div class="message-meta">${esc(m.provider)}</div>`:''}${m.trace?.length?`<details class="trace"><summary>${m.trace.length} action${m.trace.length>1?'s':''} · details</summary>${m.trace.map(t=>`<strong>${esc(t.tool)}</strong><pre>${esc(JSON.stringify(t.result,null,2))}</pre>`).join('')}</details>`:''}${m.approvals?.length?m.approvals.filter(a=>state.approvals.some(p=>p.id===a.id)).map(a=>`<div class="inline-approval"><strong>${esc(a.title)}</strong><div>${a.steps.map(s=>`<small>${esc(s.app||s.path||s.url||'Installed Windows app')}</small>`).join('')}</div><button class="button primary" data-inline-approve="${esc(a.id)}">${icon('play')} Approve & continue</button></div>`).join(''):''}</div></div>`).join('') : `<div class="chat-intro"><div class="orb"></div><h2>What can I take off your hands?</h2><p>Make a plan, open an app, find something, or just talk.</p><div class="starter-prompts"><button data-prompt="Help me plan a productive afternoon working on my game">Help me plan my day</button><button data-prompt="Remind me in 30 minutes to take a break">Remind me to take a break</button><button data-prompt="Which apps can you open on my PC?">Open my tools</button><button data-prompt="Can you help me think through a game idea?">Think something through</button></div></div>`;
  if (sending) box.insertAdjacentHTML('beforeend','<div class="assistant-working"><span></span>Thinking on your PC…</div>');
  box.scrollTop = box.scrollHeight;
}
async function assistant() {
  if (!messages.length) messages = await api('messages');
  if (currentPage !== 'assistant') return;
  $('#main').innerHTML = heading('Here for your everyday.','Talk naturally. I’ll help you think, remember, and get things done.',button('Clear chat','clear-chat','trash'),'YOUR PERSONAL ASSISTANT')+`<div id="pending">${pendingBanner()}</div><div class="assistant-workspace"><section class="panel chat-panel"><div class="panel-header"><h2 class="section-icon">${icon('assistant')} JARVIS</h2><div class="form-row"><button class="voice-toggle" data-action="toggle-speech" aria-label="Toggle spoken replies">${localStorage.getItem('jarvis-speak')==='true'?'Voice replies on':'Voice replies off'}</button><span class="chip">${settings.aiEnabled&&model?.ready?'LOCAL AI':'AI DISCONNECTED'}</span></div></div><div class="chat-messages" id="chat-messages" aria-live="polite"></div><div id="voice-status" class="voice-status" role="status" aria-live="polite"></div>${commandForm('chat-form')}<p class="composer-hint">${settings.aiEnabled&&model?.ready?'AI and voice run on this PC.':'Connect your local model in Settings for natural conversation.'} <span>Ctrl + Space to focus</span></p></section><aside class="assistant-context"><section class="panel"><div class="panel-header"><h2>Your next steps</h2><a class="text-link" href="#today">View all ↗</a></div><div class="panel-body" id="assistant-tasks">${taskRows()}</div></section><section class="panel"><div class="panel-header"><h2>Make it yours</h2>${icon('memory')}</div><div class="panel-body"><p class="subtext">Tell me about your projects, routines, and preferences. Say “Remember that…” and I’ll keep it for next time.</p><a href="#memory" class="text-link section-space">Your saved memories ↗</a></div></section><section class="panel"><div class="panel-body"><span class="online-dot"></span> <span class="subtext">${model?.ready?'Local model connected':'Local model not connected'}</span><p class="subtext section-space">${model?.ready?`Running ${esc(model.selected)}. Your conversations stay on your PC.`:'Ollama needs a running model before I can have a natural conversation.'}</p><a class="text-link section-space" href="#settings">Connection & folders ↗</a></div></section></aside></div>`;
  renderMessages();
}
async function send(text) {
  if (sending) return toast('A request is already running.');
  text = text.trim(); if (!text) return;
  sending = true;
  if (currentPage !== 'assistant') { location.hash = '#assistant'; await renderPage('assistant'); }
  messages.push({role:'user',content:text}); renderMessages();
  const input = $('#chat-form input'); if (input) input.value = '';
  try {
    const result = await api('chat',{text}); messages.push({role:'assistant', ...result});
    if (localStorage.getItem('jarvis-speak')==='true') speakReply(result.content).catch(e=>toast(e.message));
    state = await api('state'); const pending = $('#pending'); if (pending) pending.innerHTML = pendingBanner();
  } catch (e) { messages.push({role:'assistant',content:`Request could not complete: ${e.message}`}); }
  finally { sending = false; renderMessages(); }
}
async function memoryPage() {
  memories = await api('memories');
  if (currentPage !== 'memory') return;
  $('#main').innerHTML = heading('A memory that stays.', 'Your projects, preferences, and next steps. Saved locally, ready when you need them.', '', 'LONG-TERM MEMORY') + `<div class="content-grid"><div class="card-list">${memories.length?memories.map(m=>`<article class="panel note-card"><span class="tag">${esc(m.category)}</span><p>${esc(m.text)}</p><div class="meta"><span>${new Date(m.created_at).toLocaleString()}</span><button class="icon-button" data-delete-memory="${m.id}" aria-label="Delete memory">${icon('trash')}</button></div></article>`).join(''):`<section class="panel">${empty('Your memory starts here.<br>Save something you want JARVIS to remember.')}</section>`}</div><section class="panel"><div class="panel-header"><h2>Leave a note for later</h2>${icon('memory')}</div><form id="memory-form" class="panel-body"><div class="field"><label for="note-text">What should I remember?</label><textarea id="note-text" name="text" placeholder="My Unity project is called Redline Rush. Next: fix the vehicle controller." maxlength="4000" required></textarea></div><div class="field"><label for="note-category">Category</label><select id="note-category" name="category"><option value="note">Note</option><option value="project">Project</option><option value="preference">Preference</option><option value="task">Task</option></select></div><button class="button primary" type="submit">${icon('plus')} Save memory</button><p class="subtext section-space">You can also say “Remember that…” in the assistant. Notes become context for your local AI.</p></form></section></div>`;
}
const appOptions = selected => settings.apps.map(a=>`<option value="${a}" ${a===selected?'selected':''}>${a==='vscode'?'VS Code':a==='unity'?'Unity Hub':a[0].toUpperCase()+a.slice(1)}</option>`).join('');
function stepsEditor() {
  $('#steps-editor').innerHTML = workflowSteps.map((s,i)=>`<div class="workflow-step"><select aria-label="Step ${i+1} type" data-step-type="${i}"><option value="open_app" ${s.type==='open_app'?'selected':''}>Open app</option><option value="open_url" ${s.type==='open_url'?'selected':''}>Open website</option></select>${s.type==='open_app'?`<select aria-label="Step ${i+1} app" data-step-value="${i}">${appOptions(s.app)}</select>`:`<input type="url" aria-label="Step ${i+1} URL" data-step-value="${i}" placeholder="https://github.com/…" value="${esc(s.url||'')}" required>`}<button type="button" class="icon-button" data-remove-step="${i}" aria-label="Remove step">${icon('close')}</button></div>`).join('');
}
async function workflowsPage() {
  workflows = await api('workflows');
  if (currentPage !== 'workflows') return;
  $('#main').innerHTML = heading('One request. A running start.', 'Bundle your everyday apps and websites into a workspace you can launch together.', '', 'WORKFLOWS') + `<div id="pending">${pendingBanner()}</div><div class="content-grid"><div class="card-list">${workflows.length?workflows.map(w=>`<section class="panel note-card"><div class="form-row"><h2>${esc(w.name)}</h2><span class="chip">${w.steps.length} STEPS</span></div><ol class="step-list">${w.steps.map((s,i)=>`<li><span>0${i+1}</span> ${esc(s.app||s.path||s.url||s.id)}</li>`).join('')}</ol><div class="form-row"><button class="button primary" data-run-workflow="${w.id}">${icon('play')} Preview & run</button><button class="icon-button" data-delete-workflow="${w.id}" aria-label="Delete workflow">${icon('trash')}</button></div></section>`).join(''):`<section class="panel">${empty('Build your first workflow.<br>Try VS Code + your GitHub repository.','workflows')}</section>`}</div><section class="panel"><div class="panel-header"><h2>Create a workflow</h2>${icon('workflows')}</div><form class="panel-body" id="workflow-form"><div class="field"><label for="workflow-name">Workflow name</label><input id="workflow-name" name="name" placeholder="Developer mode" maxlength="100" required></div><div class="field"><label>Launch steps</label><div id="steps-editor"></div></div><div class="form-row">${button('Add step','add-step','plus')}<button class="button primary" type="submit">Save workflow</button></div><p class="subtext section-space">Every run shows the exact launch steps for your approval. Apps must already be installed in their usual locations.</p></form></section></div>`; stepsEditor();
}
function chartSvg(rows) {
  if (rows.length < 2) return empty('Collecting chart data. Check back in a few seconds.','activity');
  const points = k => rows.map((r,i)=>`${i/(rows.length-1)*700},${140-r[k]/100*130}`).join(' ');
  return `<svg class="chart" viewBox="0 0 700 150" role="img" aria-label="CPU and memory percentages over the last ten minutes" preserveAspectRatio="none"><path d="M0 10H700M0 75H700M0 140H700" stroke="#302a38" stroke-width="1" stroke-dasharray="3 5"/><polyline points="${points('memory')}" stroke="#87bdad" stroke-width="2" fill="none"/><polyline points="${points('cpu')}" stroke="#b69ae5" stroke-width="2" fill="none"/></svg><div class="chart-legend"><span>CPU usage</span><span>Memory usage</span><small class="muted">0–100% · Last ${Math.round(rows.length*5/60)} min · ${rows.length} samples</small></div>`;
}
async function dataPage() {
  const [analytics,activity] = await Promise.all([api('analytics'),api('events')]); events = activity;
  if (currentPage !== 'data') return;
  const a = analytics, summary = a.summary;
  $('#main').innerHTML = heading('Your data, put to work.', 'A live pipeline from PC signals to searchable knowledge and useful insights.', button(state.indexing?'Indexing…':'Run file indexer','index','play','primary'), 'DATA ENGINEERING & MACHINE LEARNING') + `<div class="stat-row"><div class="stat-box"><strong>${state.counts.samples.toLocaleString()}</strong><span>Telemetry samples · 7-day retention</span></div><div class="stat-box"><strong>${state.counts.documents}</strong><span>Indexed text files</span></div><div class="stat-box"><strong>${summary.avg_cpu?.toFixed(1)??'—'}%</strong><span>Average CPU usage</span></div><div class="stat-box"><strong>${summary.peak_memory?.toFixed(1)??'—'}%</strong><span>Peak memory usage</span></div></div><section class="panel"><div class="panel-header"><h2>The local data pipeline</h2><span class="chip">SQLITE + ETL</span></div><div class="panel-body"><div class="pipeline"><div class="pipeline-step">01 · Collect<br>PC metrics + files</div><span class="pipeline-arrow">→</span><div class="pipeline-step">02 · Transform<br>Clean + tokenize</div><span class="pipeline-arrow">→</span><div class="pipeline-step">03 · Store<br>SQLite + audit log</div><span class="pipeline-arrow">→</span><div class="pipeline-step">04 · Understand<br>Retrieve + detect</div></div><p class="subtext section-space">Telemetry every 5 seconds. Explicit file indexing, up to 5,000 text files / 256 KB each. Credentials, generated folders, and symlinks are excluded.</p></div></section><div class="content-grid section-space"><section class="panel"><div class="panel-header"><h2>Resource history</h2>${button('Export CSV','export','download')}</div><div class="panel-body" id="history-chart">${chartSvg(state.history)}</div></section><section class="panel"><div class="panel-header"><h2>ML model card</h2><span class="chip">LOCAL TRAINING</span></div><div class="panel-body"><h3>${esc(a.evaluation.algorithm)}</h3><p class="subtext section-space">${a.evaluation.total} labeled commands · 7 intent classes · Laplace smoothing.</p><p class="subtext section-space">${a.evaluation.correct}/${a.evaluation.total} correct (${(a.evaluation.accuracy*100).toFixed(1)}%) in leave-one-out validation on bundled examples. This small dataset is educational; it is not a real-world accuracy estimate.</p><p class="subtext section-space">File retrieval: TF-IDF cosine similarity. Anomalies: rolling median + median absolute deviation, threshold 3.5 with a minimum 30-sample baseline.</p></div></section></div><div class="content-grid section-space"><section class="panel"><div class="panel-header"><h2>Knowledge search</h2><span class="chip">TF-IDF</span></div><div class="panel-body"><form id="search-form" class="form-row"><input class="search-input" name="query" placeholder="Search your indexed scripts and notes…" aria-label="Search indexed files" required><button class="button" type="submit">${icon('search')} Search</button></form><div id="search-results"></div></div></section><section class="panel"><div class="panel-header"><h2>Pipeline runs</h2></div>${a.jobs.length?`<div class="panel-body"><table class="table"><thead><tr><th>Status</th><th>Files</th><th>Skipped</th><th>Started</th></tr></thead><tbody>${a.jobs.map(j=>`<tr><td>${esc(j.status)}${j.error?`<br>${esc(j.error)}`:''}</td><td>${j.files}</td><td>${j.skipped}</td><td>${new Date(j.started_at).toLocaleTimeString()}</td></tr>`).join('')}</tbody></table></div>`:empty('No index jobs yet. Choose your folders in Settings, then run the indexer.','data')}</section></div><section class="panel section-space"><div class="panel-header"><h2>Activity & audit trail</h2><span class="subtext">Latest 20 events</span></div>${activityList(20)}</section>`;
}
async function settingsPage() {
  model = await api('model');
  if (currentPage !== 'settings') return;
  $('#main').innerHTML = heading('Make yourself at home.', 'Choose what JARVIS can see and how it thinks.', '', 'PREFERENCES') + `<div class="content-grid"><section class="panel"><div class="panel-header"><h2>Workspace & intelligence</h2>${icon('settings')}</div><form id="settings-form" class="panel-body"><div class="field"><label for="roots">Approved folders</label><textarea id="roots" name="roots" spellcheck="false" required>${esc(settings.roots.join('\n'))}</textarea><small>One absolute folder per line. File search and Git reads stay inside these folders. Changing folders clears the old file index.</small></div><label class="check-row"><input type="checkbox" name="monitoring" ${settings.monitoring?'checked':''}><span>Record PC resource history<small>CPU and memory sampled every 5 seconds; automatically deleted after 7 days. Live metrics remain available when recording is off.</small></span></label><label class="check-row"><input type="checkbox" name="aiEnabled" ${settings.aiEnabled?'checked':''}><span>Enable local AI with Ollama<small>Chat, matching file excerpts, and saved memories are sent to your Ollama service on 127.0.0.1:11434. Use a locally installed model for offline inference.</small></span></label><div class="field"><label for="model">Installed model</label><select name="model" id="model"><option value="">Choose an installed model…</option>${model.models.map(m=>`<option value="${esc(m)}" ${m===settings.model?'selected':''}>${esc(m)}</option>`).join('')}${settings.model&&!model.models.includes(settings.model)?`<option selected value="${esc(settings.model)}">${esc(settings.model)} (unavailable)</option>`:''}</select><small>${model.online?`${model.models.length} model(s) found on Ollama.`:'Ollama is not reachable. Built-in commands work without it.'}</small></div><div class="form-row"><button type="submit" class="button primary">${icon('check')} Save preferences</button>${button('Refresh models','refresh-models')}</div></form></section><div class="card-list"><section class="panel"><div class="panel-header"><h2>Connect your local brain</h2><span class="chip">OPTIONAL</span></div><div class="panel-body"><p class="subtext">Install Ollama from its official website, then pull a tool-capable model that fits your PC. For example:</p><pre class="code-block section-space">ollama pull qwen3:4b-instruct</pre><p class="subtext section-space">Start Ollama, refresh the model list, choose the model, and enable local AI. Model downloads can be several gigabytes.</p><a class="text-link section-space" href="https://ollama.com/download/windows" target="_blank" rel="noopener noreferrer">Get Ollama ↗</a></div></section><section class="panel"><div class="panel-header"><h2>Permission boundaries</h2>${icon('shield')}</div><div class="panel-body"><p class="subtext">Read: PC metrics, approved text files, saved memory, and Git status.</p><p class="subtext section-space">Review before launch: allowlisted apps and HTTP(S) websites. Approvals expire after 15 minutes and can only run once.</p><p class="subtext section-space">This version does not execute arbitrary shell commands, delete files, edit your code, watch the screen, or control your mouse.</p></div></section><section class="panel"><div class="panel-header"><h2>Voice & shortcuts</h2></div><div class="panel-body"><p class="subtext">The tray companion makes Ctrl + Space available across your apps unless another app reserves it. Without the tray, the shortcut works while this dashboard is active. The microphone records only while you use Talk to JARVIS. Whisper transcribes speech on this PC; pause to send. Windows generates spoken replies locally.</p><label class="check-row"><input type="checkbox" id="speak-replies"><span>Read replies aloud<small>Uses the installed offline Windows voice.</small></span></label></div></section></div></div>`;
  $('#speak-replies').checked = localStorage.getItem('jarvis-speak') === 'true';
}
async function review(id) {
  state = await api('state'); const row = state.approvals.find(a=>a.id===id);
  if (!row) return toast('This request is no longer pending.');
  $('#approval-content').innerHTML = `<span class="chip">ACTION REVIEW</span><h2>${esc(row.plan.title)}</h2><p class="subtext">Review these exact actions. Folder access lets JARVIS search that directory; app and website actions launch on this PC.</p><ol class="step-list">${row.plan.steps.map((s,i)=>`<li><span>${i+1}</span> ${s.type==='approve_folder'?'Allow folder access':s.type==='open_unity_project'?'Open Unity project':s.type==='open_path'?'Open folder':s.type==='open_url'?'Open website':'Open app'}<br><strong>${esc(s.app||s.path||s.url||row.plan.title.replace(/^Open /,''))}</strong></li>`).join('')}</ol><p class="subtext">Requested ${timeAgo(row.created_at)} · Expires after 15 minutes</p><div class="dialog-actions"><button class="button" data-decide="${esc(id)}" data-approve="no">Decline</button><button class="button primary" data-decide="${esc(id)}" data-approve="yes">${icon('play')} Approve & continue</button></div>`;
  $('#approval-dialog').showModal();
}
const pages = { overview, assistant, today:todayPage, apps:appsPage, memory:memoryPage, workflows:workflowsPage, data:dataPage, settings:settingsPage };
async function renderPage(page) {
  if (!pages[page]) page = 'overview';
  currentPage = page;
  $('#nav').innerHTML = Object.entries(labels).map(([key,label])=>`<a href="#${key}" aria-label="${label}" title="${label}" class="${key===page?'active':''}" ${key===page?'aria-current="page"':''}>${icon(key)}<span class="nav-text">${label}</span>${key==='assistant'?'<span class="nav-count">AI</span>':''}</a>`).join('');
  $('#breadcrumbs').innerHTML = `Workspace <span>/</span> ${labels[page]}`;
  try { await pages[page](); } catch (e) { $('#main').innerHTML = `<div class="panel error-panel">${esc(e.message)}<br>Refresh the page to reconnect.</div>`; }
}
async function refresh() {
  try {
    const before = state?.indexing;
    state = await api('state');
    $('#host-name').textContent = state.host;
    $('#footer-status').textContent = state.monitoring?'System connected · Monitoring every 5s':'System connected · History recording paused';
    $('#metrics') && ($('#metrics').innerHTML = metricCards());
    $('#insights') && ($('#insights').innerHTML = insights());
    $('#pending') && ($('#pending').innerHTML = pendingBanner());
    $('#history-chart') && ($('#history-chart').innerHTML = chartSvg(state.history));
    $('#assistant-tasks') && ($('#assistant-tasks').innerHTML=taskRows());
    const due=document.visibilityState==='visible'&&document.hasFocus()?await api('tasks/due',{}):[];
    for(const task of due){toast(`Reminder: ${task.title}`);if(window.Notification?.permission==='granted')new Notification('JARVIS reminder',{body:task.title,tag:'jarvis-'+task.id});if(localStorage.getItem('jarvis-speak')==='true')speakReply(`Reminder: ${task.title}`).catch(()=>{});}
    if (before && !state.indexing) { toast('Index job finished. Check Data lab for the results.'); if (currentPage==='data') await renderPage('data'); }
  } catch { $('#footer-status').textContent = 'Connection interrupted · Trying again…'; }
}
document.addEventListener('submit', async e => {
  e.preventDefault(); const form = e.target, data = new FormData(form);
  try {
    if (form.id==='command'||form.id==='chat-form') return await send(String(data.get('prompt')));
    if (form.id==='memory-form') { await api('memories',Object.fromEntries(data)); toast('Memory saved on this PC.'); await refresh(); await renderPage('memory'); }
    if(form.id==='task-form'){await api('tasks',{title:data.get('title'),due_at:data.get('due')?new Date(data.get('due')).toISOString():null});toast('Added to your list.');await refresh();await renderPage('today');}
    if (form.id==='settings-form') { settings=await api('settings',{roots:String(data.get('roots')).split(/\r?\n/).map(x=>x.trim()).filter(Boolean),model:data.get('model'),aiEnabled:data.has('aiEnabled'),monitoring:data.has('monitoring')}); model=await api('model'); toast('Preferences saved.'); await refresh(); }
    if (form.id==='workflow-form') { await api('workflows',{name:data.get('name'),steps:workflowSteps}); toast('Workflow saved.'); workflowSteps=[{type:'open_app',app:'vscode'}]; await renderPage('workflows'); }
    if (form.id==='search-form') { const rows=await api('search?q='+encodeURIComponent(data.get('query'))); $('#search-results').innerHTML=rows.length?`<div class="search-results">${rows.map(r=>`<article class="result"><strong>${esc(r.name)}</strong><small>${esc(r.path)} · Similarity ${(r.score*100).toFixed(1)}%</small><pre>${esc(r.excerpt)}</pre></article>`).join('')}</div>`:empty('No matches. Run the indexer first, or try different terms.','search'); }
  } catch (err) { toast(err.message); }
});
document.addEventListener('input', e => {
  if(e.target.id==='app-filter'){const query=e.target.value.toLowerCase();document.querySelectorAll('[data-app-name]').forEach(el=>el.hidden=!el.dataset.appName.includes(query));}
  if (e.target.hasAttribute('data-step-value')) { const i=Number(e.target.dataset.stepValue); workflowSteps[i][workflowSteps[i].type==='open_app'?'app':'url']=e.target.value; }
});
document.addEventListener('change', e => {
  if (e.target.hasAttribute('data-step-type')) { const i=Number(e.target.dataset.stepType); workflowSteps[i]=e.target.value==='open_app'?{type:'open_app',app:'vscode'}:{type:'open_url',url:''}; stepsEditor(); }
  if (e.target.id==='speak-replies') localStorage.setItem('jarvis-speak',String(e.target.checked));
});
document.addEventListener('click', async e => {
  const target=e.target.closest('button,[data-prompt]'); if (!target) return;
  try {
    if(target.dataset.completeTask){await api('tasks/complete',{id:Number(target.dataset.completeTask)});await refresh();if(currentPage==='today')await renderPage('today');return;}
    if(target.dataset.launchApp){const plan=await api('apps/launch',{id:target.dataset.launchApp});return await review(plan.id);}
    if(target.dataset.inlineApprove){target.disabled=true;const r=await api('approvals',{id:target.dataset.inlineApprove,approve:true});target.closest('.inline-approval').innerHTML=`<span>${r.status==='complete'?'✓ Opened':esc(r.results?.find(x=>x.error)?.error||r.status)}</span>`;if(r.message)messages.push({role:'assistant',content:r.message});await refresh();renderMessages();return;}
    if (target.dataset.prompt) return await send(target.dataset.prompt);
    if (target.dataset.review) return await review(target.dataset.review);
    if (target.dataset.decide) {
      target.disabled=true;
      const r=await api('approvals',{id:target.dataset.decide,approve:target.dataset.approve==='yes'});
      $('#approval-dialog').close(); toast(r.status==='complete'?'Launch request sent to Windows.':r.status==='failed'?`Launch failed: ${r.results.find(x=>x.error)?.error}`:'Request declined.'); if(r.message)messages.push({role:'assistant',content:r.message});await refresh();renderMessages();return;
    }
    if (target.dataset.deleteMemory) { await api('memories/delete',{id:Number(target.dataset.deleteMemory)}); toast('Memory deleted.'); await refresh(); return await renderPage('memory'); }
    if (target.dataset.deleteWorkflow) { await api('workflows/delete',{id:Number(target.dataset.deleteWorkflow)}); return await renderPage('workflows'); }
    if (target.dataset.runWorkflow) { const r=await api('workflows/run',{id:Number(target.dataset.runWorkflow)}); return await review(r.id); }
    if (target.hasAttribute('data-remove-step')) { workflowSteps.splice(Number(target.dataset.removeStep),1); return stepsEditor(); }
    switch(target.dataset.action) {
      case 'add-step': if (workflowSteps.length>=12) return toast('A workflow supports up to 12 steps.'); workflowSteps.push({type:'open_app',app:'notepad'}); stepsEditor(); break;
      case 'index': await api('index',{}); state.indexing=true; toast('Indexing approved folders in the background.'); await renderPage('data'); break;
      case 'refresh-models': await renderPage('settings'); toast('Model list refreshed.'); break;
      case 'clear-chat': if (sending) return toast('Wait for the current reply first.'); await api('history/clear',{}); messages=[]; renderMessages(); break;
      case 'voice': startVoice(); break;
      case 'voice-stop': stopVoice(false); break;
      case 'voice-finish': stopVoice(true); break;
      case 'toggle-speech': {const enabled=localStorage.getItem('jarvis-speak')!=='true';localStorage.setItem('jarvis-speak',String(enabled));target.textContent=enabled?'Voice replies on':'Voice replies off';if(!enabled)replyAudio?.pause();break;}
      case 'notifications': if(!window.Notification)return toast('Desktop notifications are unavailable in this browser.');toast((await Notification.requestPermission())==='granted'?'Desktop reminder alerts enabled.':'In-app reminders remain enabled.');break;
      case 'export': { const r=await fetch('/api/export',{headers:{'X-Jarvis-Token':token}}); if(!r.ok)throw new Error('Export failed.'); const url=URL.createObjectURL(await r.blob()); const a=document.createElement('a');a.href=url;a.download='jarvis-telemetry.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000); break; }
    }
  } catch(err) { toast(err.message); target.disabled=false; }
});
function voiceState(text,recording=false){const el=$('#voice-status');if(el)el.innerHTML=text?`<span class="${recording?'listening-dot':''}"></span>${esc(text)}${recording?'<button type="button" data-action="voice-finish">Send now</button><button type="button" data-action="voice-stop">Cancel</button>':''}`:'';}
async function speakReply(text){
  replyAudio?.pause();
  const r=await fetch('/api/voice/speak',{method:'POST',headers:{'X-Jarvis-Token':token,'Content-Type':'application/json'},body:JSON.stringify({text:text.slice(0,3000)})});
  if(!r.ok){const e=await r.json();throw new Error(e.error||'Voice output failed.');}
  const url=URL.createObjectURL(await r.blob());const audio=new Audio(url);replyAudio=audio;
  audio.onended=()=>{URL.revokeObjectURL(url);voiceState('');};audio.onerror=()=>URL.revokeObjectURL(url);
  await audio.play().catch(()=>{URL.revokeObjectURL(url);throw new Error('Your browser blocked audio playback. Use the voice button to enable sound.');});
}
async function startVoice(){
  if(audioSession)return stopVoice(true);
  if(voiceBusy||sending)return toast('Wait for the current request to finish.');
  if(!navigator.mediaDevices?.getUserMedia)return toast('Microphone access is unavailable. Open JARVIS in Chrome or Edge on this PC.');
  if(currentPage!=='assistant'){location.hash='#assistant';await renderPage('assistant');}
  voiceBusy=true;
  try{
    const status=await api('voice/status');if(!status.ready)throw new Error(status.error);
    replyAudio?.pause();
    const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    const AudioCtx=window.AudioContext||window.webkitAudioContext;let ctx;
    try{ctx=new AudioCtx({sampleRate:16000});await ctx.resume();}catch(e){stream.getTracks().forEach(t=>t.stop());throw e;}
    const source=ctx.createMediaStreamSource(stream),processor=ctx.createScriptProcessor(4096,1,1),mute=ctx.createGain();mute.gain.value=0;
    audioSession={ctx,stream,source,processor,mute,chunks:[],started:Date.now(),lastSpeech:0,speech:false,timer:null};
    source.connect(processor);processor.connect(mute);mute.connect(ctx.destination);
    processor.onaudioprocess=e=>{
      const session=audioSession;if(!session)return;
      const chunk=new Float32Array(e.inputBuffer.getChannelData(0));session.chunks.push(chunk);
      const rms=Math.sqrt(chunk.reduce((s,v)=>s+v*v,0)/chunk.length);
      if(rms>.012){session.lastSpeech=Date.now();session.speech=true;}
      if(session.speech&&Date.now()-session.lastSpeech>1600)stopVoice(true);
    };
    audioSession.timer=setTimeout(()=>stopVoice(true),30000);
    localStorage.setItem('jarvis-speak','true');const toggle=$('[data-action="toggle-speech"]');if(toggle)toggle.textContent='Voice replies on';
    voiceState('Listening on this PC… pause when you’re done.',true);
  }catch(e){toast(e.name==='NotAllowedError'?'Microphone access was declined. Allow it in your browser to use voice.':e.message);voiceState('');}
  finally{voiceBusy=false;}
}
async function stopVoice(submit){
  const session=audioSession;if(!session)return;audioSession=null;clearTimeout(session.timer);session.processor.onaudioprocess=null;
  session.stream.getTracks().forEach(t=>t.stop());session.source.disconnect();session.processor.disconnect();session.mute.disconnect();await session.ctx.close();
  if(!submit){voiceState('');return;}
  if(!session.speech){voiceState('');return toast('I didn’t hear speech. Try again closer to your microphone.');}
  voiceBusy=true;voiceState('Transcribing locally with Whisper…');
  try{
    const total=session.chunks.reduce((n,c)=>n+c.length,0),samples=new Float32Array(total);let offset=0;for(const c of session.chunks){samples.set(c,offset);offset+=c.length;}
    const ratio=session.ctx.sampleRate/16000,n=Math.floor(samples.length/ratio),buffer=new ArrayBuffer(44+n*2),view=new DataView(buffer);
    const chars=(pos,text)=>{for(let i=0;i<text.length;i++)view.setUint8(pos+i,text.charCodeAt(i));};
    chars(0,'RIFF');view.setUint32(4,36+n*2,true);chars(8,'WAVE');chars(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);chars(36,'data');view.setUint32(40,n*2,true);
    for(let i=0;i<n;i++){const x=Math.max(-1,Math.min(1,samples[Math.floor(i*ratio)]||0));view.setInt16(44+i*2,x<0?x*32768:x*32767,true);}
    const bytes=new Uint8Array(buffer);let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    const result=await api('voice/transcribe',{audio:btoa(binary)});voiceState('Heard: '+result.text);await send(result.text);voiceState('');
  }catch(e){toast(e.message);voiceState('');}finally{voiceBusy=false;}
}
document.addEventListener('keydown', async e => {if (e.ctrlKey && e.code==='Space'){e.preventDefault();if(currentPage!=='assistant'){location.hash='#assistant';await renderPage('assistant');}$('.command-form input')?.focus();}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(audioSession)stopVoice(false);replyAudio?.pause();voiceState('');}});
$('#shortcut').onclick=()=>{location.hash='#assistant';};
window.addEventListener('hashchange',()=>{if(audioSession)stopVoice(false);const p=location.hash.slice(1)||'assistant';if(p!==currentPage)renderPage(p);});
window.addEventListener('pagehide',()=>{if(audioSession)stopVoice(false);replyAudio?.pause();});
async function init() {
  try { const b=await api('bootstrap');token=b.token;settings=b.settings;[state,model]=await Promise.all([api('state'),api('model')]);await renderPage(location.hash.slice(1)||'assistant');await refresh();setInterval(refresh,5000); }
  catch(e){$('#main').innerHTML=`<div class="panel error-panel">Unable to connect: ${esc(e.message)}</div>`;}
}
init();
