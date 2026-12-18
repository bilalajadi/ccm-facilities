// CCM Facilities — app logic. Plain JS, no build step.
// Screens: login → cleaner (Today, Checklist, Jobs, Hours) or manager (Overview, Jobs, Timesheets, Checklist, Team).

const SHIFTS = [
  { name: 'Morning', from: 8, to: 13 },
  { name: 'Afternoon', from: 13, to: 18 },
  { name: 'Evening', from: 18, to: 22 },
];
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const weekdayIdx = key => (new Date(key + 'T12:00').getDay() + 6) % 7; // Mon=0
const fmtTime = t => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const fmtDate = t => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const fmtWhen = t => fmtDate(t) + ', ' + fmtTime(t);
const hours = ms => (ms / 3600000).toFixed(2);
function dur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}h ${pad(m)}m` : `${m}m ${pad(s % 60)}s`;
}
function clockDur(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
}
const currentShift = (h = new Date().getHours()) => SHIFTS.find(s => h >= s.from && h < s.to);
const initials = n => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function weekStart(offset = 0) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7); return d.getTime();
}
const shiftMs = s => (s.end || Date.now()) - s.start;

const ICON = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  job: '<path d="M4 7h16v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.4-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.7 3 2.5 3.5 5.2"/>',
};
const icon = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

const ui = { user: null, tab: 'today', day: dayKey(), shift: (currentShift() || SHIFTS[0]).name, jobFilter: 'open', week: 0, showJobForm: false };

// ---------------------------------------------------------------- login
function renderLogin() {
  $('#app').innerHTML = `<div class="login"><div class="login-card">
    <img class="emblem" src="assets/emblem.png" alt="">
    <img src="assets/logo.png" alt="Cambridge Central Mosque">
    <h1>Facilities</h1>
    <p class="muted">Sign in to continue</p>
    <form onsubmit="tryLogin(event)" style="margin-top:18px">
      <label class="field">Username<input id="login-user" name="username" required autocomplete="username" autocapitalize="none" spellcheck="false"></label>
      <label class="field">Password<input name="password" type="password" required autocomplete="current-password"></label>
      <div class="err" id="loginerr" role="alert"></div>
      <button class="btn primary block">Sign in</button>
    </form>
    <div class="demo-note">Cambridge Central Mosque · staff only</div>
  </div></div>`;
  $('#login-user').focus();
}
async function tryLogin(e) {
  e.preventDefault();
  const f = e.target.elements, btn = e.target.querySelector('button');
  btn.disabled = true; btn.textContent = 'Signing in…'; $('#loginerr').textContent = '';
  let u;
  try { u = await Store.signIn(f.username.value, f.password.value) }
  catch (err) {
    btn.disabled = false; btn.textContent = 'Sign in';
    $('#loginerr').textContent = err.message;
    f.password.value = ''; f.password.focus(); return;
  }
  ui.user = u.id; ui.tab = u.role === 'manager' ? 'overview' : 'today';
  render();
}
async function logout() { await Store.signOut(); ui.user = null; render() }

// ---------------------------------------------------------------- shell
function me() { return Store.user(ui.user) }
function tabsFor(u) {
  if (u.role === 'manager') return [
    ['overview', 'Overview', 'home'], ['jobs', 'Jobs', 'job'], ['timesheets', 'Timesheets', 'clock'],
    ['checklist', 'Checklist', 'list'], ['team', 'Team', 'team']];
  const unread = Store.jobs().filter(j => j.assigneeId === u.id && j.status === 'new').length;
  return [['today', 'Today', 'home'], ['checklist', 'Checklist', 'list'], ['jobs', 'Jobs', 'job', unread], ['hours', 'My hours', 'clock']];
}
function render() {
  const u = ui.user && Store.user(ui.user);
  if (!u) { ui.user = null; return renderLogin() }
  const tabs = tabsFor(u);
  if (!tabs.some(t => t[0] === ui.tab)) ui.tab = tabs[0][0];
  const nav = tabs.map(([k, label, ic, badge]) => `<button class="${ui.tab === k ? 'on' : ''}" onclick="go('${k}')">${icon(ic)}<span>${label}</span>${badge ? `<span class="dot">${badge}</span>` : ''}</button>`).join('');
  const scrollY = window.scrollY, focusId = document.activeElement?.id;
  $('#app').innerHTML = `
    <header class="topbar"><img src="assets/logo-inverse.png" alt="Cambridge Central Mosque">
      <div class="who"><b>${esc(u.name)}</b>${u.role === 'manager' ? 'Manager' : 'Cleaner'}</div>
      <button onclick="logout()">Sign out</button></header>
    <div class="layout"><nav class="sidenav">${nav}</nav><main id="view"></main></div>
    <nav class="tabbar">${nav}</nav>`;
  const screens = { today: Today, checklist: Checklist, jobs: Jobs, hours: Hours, overview: Overview, timesheets: Timesheets, team: Team };
  $('#view').innerHTML = screens[ui.tab](u);
  window.scrollTo(0, scrollY);
  if (focusId) document.getElementById(focusId)?.focus();
  tick();
}
function go(tab) { ui.tab = tab; ui.showJobForm = false; render(); window.scrollTo(0, 0) }
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.append(t);
  setTimeout(() => t.remove(), 2400);
}

// ---------------------------------------------------------------- shared bits
function checklistStats(day, shiftName) {
  const rows = ROTA.filter(t => t.shift === shiftName && t.days[weekdayIdx(day)]);
  return { rows, done: rows.filter(t => Store.check(day, t.id)).length };
}
function dueLabel(j) {
  if (j.status === 'done') return j.doneAt > j.due ? `<span class="late">Completed late · ${fmtWhen(j.doneAt)}</span>` : `<span class="good">Completed on time · ${fmtWhen(j.doneAt)}</span>`;
  return `<span data-due="${j.id}"></span>`;
}
const STATUS = { new: ['Not yet seen', ''], read: ['Seen by cleaner', 'gold'], started: ['In progress', 'live'], done: ['Completed', 'ok'] };

function jobCard(j, viewer) {
  const isMgr = viewer.role === 'manager', a = Store.user(j.assigneeId);
  const [label, cls] = STATUS[j.status];
  let actions = '';
  if (!isMgr) {
    if (j.status === 'new') actions = `<button class="btn primary" onclick="jobAct('${j.id}','read')">Got it</button>`;
    else if (j.status === 'read') actions = `<button class="btn primary" onclick="jobAct('${j.id}','start')" ${j.start > Date.now() ? 'disabled title="Not started yet"' : ''}>Start job</button>`;
    else if (j.status === 'started') actions = `<button class="btn primary" onclick="jobAct('${j.id}','done')">Mark complete</button>`;
    else actions = `<button class="btn sm" onclick="jobAct('${j.id}','reopen')">Reopen</button>`;
  } else actions = `<button class="btn sm danger" onclick="jobAct('${j.id}','delete')">Delete</button>`;
  return `<article class="card ${j.status === 'new' && !isMgr ? 'alert' : 'accent'}">
    <div class="spread"><span class="chip ${esc(j.priority)}">${esc(j.priority)}</span><span class="chip ${cls}">${label}</span></div>
    <h3 style="margin-top:10px">${esc(j.title)}</h3>
    ${isMgr ? `<small>Assigned to <b>${esc(a?.name || 'Removed user')}</b></small>` : ''}
    ${j.notes ? `<p style="white-space:pre-wrap;margin:8px 0">${esc(j.notes)}</p>` : ''}
    ${j.photos?.length ? `<div class="thumbs">${j.photos.map(p => `<a href="${p}" target="_blank" rel="noopener"><img src="${p}" alt="Job reference photo"></a>`).join('')}</div>` : ''}
    <div class="timeline">
      ${j.start ? `<div>Starts · ${fmtWhen(j.start)}</div>` : ''}
      <div>Due · ${fmtWhen(j.due)} — ${dueLabel(j)}</div>
      ${j.startedAt ? `<div>Started · ${fmtWhen(j.startedAt)}${j.status === 'started' ? ` · <span data-since="${j.startedAt}"></span> so far` : ''}</div>` : ''}
      ${j.doneAt && j.startedAt ? `<div>Time on job · ${dur(j.doneAt - j.startedAt)}</div>` : ''}
      ${j.doneNote ? `<div>Cleaner note · “${esc(j.doneNote)}”</div>` : ''}
    </div>
    <div class="row" style="margin-top:12px">${actions}</div>
  </article>`;
}
function jobAct(id, act) {
  const j = Store.job(id), now = Date.now();
  if (act === 'read') Store.updateJob(id, { status: 'read', readAt: now });
  if (act === 'start') Store.updateJob(id, { status: 'started', readAt: j.readAt || now, startedAt: now });
  if (act === 'done') {
    const note = prompt('Anything the manager should know? (optional)') ?? null;
    if (note === null) return;
    Store.updateJob(id, { status: 'done', doneAt: now, doneNote: note.trim() }); toast('Job marked complete');
  }
  if (act === 'reopen') Store.updateJob(id, { status: 'started', doneAt: 0 });
  if (act === 'delete' && confirm(`Delete “${j.title}”? This cannot be undone.`)) Store.deleteJob(id);
}

// ---------------------------------------------------------------- cleaner screens
function Today(u) {
  const open = Store.openShift(u.id), now = new Date();
  const sh = currentShift() || SHIFTS.find(s => s.name === u.defaultShift) || SHIFTS[0];
  const { rows, done } = checklistStats(dayKey(), sh.name);
  const newJobs = Store.jobs().filter(j => j.assigneeId === u.id && j.status === 'new');
  const activeJobs = Store.jobs().filter(j => j.assigneeId === u.id && (j.status === 'read' || j.status === 'started'));
  const todayMs = Store.shiftsFor(u.id).filter(s => s.start >= new Date().setHours(0, 0, 0, 0)).reduce((a, s) => a + shiftMs(s), 0);
  return `
    <div class="eyebrow">${now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
    <h1>Assalamu alaikum, ${esc(u.name.split(' ')[0])}</h1>
    ${newJobs.map(j => `<button class="card alert" style="width:100%;text-align:left;cursor:pointer" onclick="go('jobs')">
        <div class="eyebrow">New job from the manager</div><h3 style="margin:6px 0">${esc(j.title)}</h3>
        <small>Due ${fmtWhen(j.due)} · ${esc(j.priority)} priority</small><div style="margin-top:8px;font-weight:600;color:var(--gold-dark)">View job →</div></button>`).join('')}
    <section class="card accent">
      ${open ? `
        <div class="spread"><span class="chip live">On shift · ${esc(open.type)}</span><small>since ${fmtTime(open.start)}</small></div>
        <div class="big-clock" data-clock="${open.start}">00:00:00</div>
        <button class="btn dark block" onclick="clockOut()">Clock out</button>`
    : `
        <h2>You're clocked out</h2>
        <p class="muted" style="margin-top:0">Choose what you're doing, then clock in.</p>
        <div class="seg" id="kind" style="margin-bottom:12px">
          <button class="on" data-v="Cleaning" onclick="pickKind(this)">Cleaning</button>
          <button data-v="Training" onclick="pickKind(this)">Training</button></div>
        <button class="btn primary block" onclick="clockIn()">Clock in</button>`}
      <small style="display:block;margin-top:10px">Worked today · <b ${open ? `data-since="${Date.now() - todayMs}"` : ''}>${dur(todayMs)}</b></small>
    </section>
    <section class="card">
      <div class="spread"><h3 style="margin:0">${sh.name} checklist</h3><small>${pad(sh.from)}:00–${pad(sh.to)}:00</small></div>
      <p style="margin:6px 0"><b>${done}</b> of ${rows.length} tasks done</p>
      <progress value="${done}" max="${rows.length || 1}"></progress>
      <button class="btn block" style="margin-top:12px" onclick="ui.day=dayKey();ui.shift='${sh.name}';go('checklist')">Open checklist →</button>
    </section>
    ${activeJobs.length ? `<div class="group-title">Your open jobs</div>${activeJobs.map(j => jobCard(j, u)).join('')}` : ''}`;
}
function pickKind(b) { b.parentNode.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)) }
function clockIn() { const k = $('#kind .on')?.dataset.v || 'Cleaning'; Store.clockIn(ui.user, k); toast(`Clocked in · ${k}`) }
function clockOut() { if (confirm('Clock out now?')) { Store.clockOut(ui.user); toast('Clocked out — thank you') } }

function Checklist(u) {
  const isMgr = u.role === 'manager', today = ui.day === dayKey();
  const { rows, done } = checklistStats(ui.day, ui.shift);
  const onShift = !!Store.openShift(u.id);
  const locked = !isMgr && (!onShift || !today);
  const areas = [...new Set(rows.map(r => r.area))];
  return `
    <h1>Checklist</h1>
    <div class="row" style="margin-bottom:10px">
      <input type="date" value="${ui.day}" max="${dayKey()}" onchange="if(this.value){ui.day=this.value;render()}" style="padding:9px;border:1px solid var(--line);border-radius:10px">
      ${today ? '' : `<button class="btn sm" onclick="ui.day=dayKey();render()">Today</button>`}
    </div>
    <div class="seg">${SHIFTS.map(s => `<button class="${s.name === ui.shift ? 'on' : ''}" onclick="ui.shift='${s.name}';render()">${s.name}</button>`).join('')}</div>
    ${locked ? `<div class="card alert">${today ? 'Clock in on the Today tab to start ticking off tasks.' : 'Past days are read-only.'}</div>` : ''}
    ${isMgr ? `<p class="muted">Manager view · read-only. Ticks show who did each task and when.</p>` : ''}
    <section class="card">
      <div class="spread"><b>${done} of ${rows.length} completed</b><small>${rows.length ? Math.round(done / rows.length * 100) : 0}%</small></div>
      <progress value="${done}" max="${rows.length || 1}"></progress>
      ${rows.length ? '' : '<div class="empty">No tasks scheduled for this shift.</div>'}
      ${areas.map(a => `<div class="group-title">${esc(a)}</div>` + rows.filter(r => r.area === a).map(t => {
    const c = Store.check(ui.day, t.id), by = c && Store.user(c.userId);
    return `<label class="check ${c ? 'done' : ''}">
          <input type="checkbox" ${c ? 'checked' : ''} ${isMgr || locked ? 'disabled' : ''} onchange="Store.toggleCheck(ui.day,'${t.id}',ui.user)">
          <div><b>${esc(t.title)}</b>${t.days[weekdayIdx(ui.day)] === 2 ? '<span class="extra">EXTRA FOCUS TODAY</span>' : ''}
          ${t.kit ? `<small>Kit · ${esc(t.kit)}</small>` : ''}
          ${c ? `<small class="good">✓ ${esc(by?.name || 'Someone')} · ${fmtTime(c.at)}</small>` : ''}</div></label>`;
  }).join('')).join('')}
    </section>`;
}

function Hours(u) {
  const from = weekStart(ui.week), to = from + 7 * 864e5;
  const list = Store.shiftsFor(u.id).filter(s => s.start >= from && s.start < to).sort((a, b) => b.start - a.start);
  const sum = k => list.filter(s => s.type === k).reduce((a, s) => a + shiftMs(s), 0);
  return `<h1>My hours</h1>${weekPicker(from)}
    <div class="grid2"><div class="stat"><span>Cleaning (paid)</span><b>${hours(sum('Cleaning'))} h</b></div>
    <div class="stat"><span>Training</span><b>${hours(sum('Training'))} h</b></div></div>
    <section class="card">${shiftTable(list, false)}</section>`;
}
function weekPicker(from) {
  return `<div class="spread" style="margin:6px 0 12px">
    <button class="btn sm" onclick="ui.week--;render()">← Previous</button>
    <b>Week of ${new Date(from).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</b>
    <button class="btn sm" onclick="ui.week++;render()" ${ui.week >= 0 ? 'disabled' : ''}>Next →</button></div>`;
}
function shiftTable(list, withName) {
  if (!list.length) return '<div class="empty">No shifts recorded this week.</div>';
  return `<table><thead><tr>${withName ? '<th>Cleaner</th>' : ''}<th>Day</th><th>Type</th><th>In – Out</th><th class="num">Hours</th></tr></thead><tbody>
    ${list.map(s => `<tr>${withName ? `<td>${esc(Store.user(s.userId)?.name || '—')}</td>` : ''}<td>${fmtDate(s.start)}</td><td>${s.type}</td>
      <td>${fmtTime(s.start)} – ${s.end ? fmtTime(s.end) : '<span class="chip live">now</span>'}</td><td class="num">${hours(shiftMs(s))}</td></tr>`).join('')}
    </tbody></table>`;
}

// ---------------------------------------------------------------- jobs (both roles)
function Jobs(u) {
  const isMgr = u.role === 'manager', now = Date.now();
  let list = Store.jobs().filter(j => isMgr || j.assigneeId === u.id);
  const filters = { open: j => j.status !== 'done', overdue: j => j.status !== 'done' && j.due < now, done: j => j.status === 'done', all: () => true };
  const counts = Object.fromEntries(Object.entries(filters).map(([k, f]) => [k, list.filter(f).length]));
  list = list.filter(filters[ui.jobFilter]).sort((a, b) => (a.status === 'done') - (b.status === 'done') || a.due - b.due);
  return `<div class="spread"><h1>${isMgr ? 'Jobs' : 'My jobs'}</h1>
      ${isMgr ? `<button class="btn primary" onclick="ui.showJobForm=!ui.showJobForm;render()">${ui.showJobForm ? 'Cancel' : '+ New job'}</button>` : ''}</div>
    ${isMgr && ui.showJobForm ? jobForm() : ''}
    <div class="seg" style="margin:8px 0">${[['open', 'Open'], ['overdue', 'Overdue'], ['done', 'Done'], ['all', 'All']].map(([k, l]) =>
    `<button class="${ui.jobFilter === k ? 'on' : ''}" onclick="ui.jobFilter='${k}';render()">${l} (${counts[k]})</button>`).join('')}</div>
    ${list.map(j => jobCard(j, u)).join('') || '<div class="card empty">Nothing here.</div>'}`;
}
let pendingPhotos = [];
function jobForm() {
  const local = t => { const d = new Date(t - new Date().getTimezoneOffset() * 6e4); return d.toISOString().slice(0, 16) };
  return `<form class="card accent" id="jobform" onsubmit="submitJob(event)">
    <label class="field">Job title<input id="jf-title" name="title" required maxlength="120" placeholder="e.g. Mop the atrium after the event"></label>
    <label class="field">Assign to<select name="assignee" required>${Store.cleaners().map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
    <label class="field">Details (optional)<textarea name="notes" rows="3" placeholder="Where to go and what needs doing"></textarea></label>
    <div class="grid2">
      <label class="field">Start (optional)<input type="datetime-local" name="start"></label>
      <label class="field">Complete by<input type="datetime-local" name="due" required value="${local(Date.now() + 2 * 3600e3)}"></label></div>
    <label class="field">Priority<select name="priority"><option>Normal</option><option>High</option><option>Urgent</option></select></label>
    <label class="field">Reference photos (optional)<input type="file" accept="image/*" multiple onchange="addPhotos(this)"></label>
    <div class="thumbs" id="jf-thumbs">${pendingPhotos.map((p, i) => `<img src="${p}" alt="Photo ${i + 1}" title="Tap to remove" onclick="pendingPhotos.splice(${i},1);render()">`).join('')}</div>
    <div class="err" id="jf-err" role="alert"></div>
    <button class="btn primary block">Assign job</button></form>`;
}
async function addPhotos(input) {
  for (const f of input.files) {
    try { pendingPhotos.push(await shrink(f)) } catch { alert(`Couldn't open ${f.name}. Try a JPEG or PNG.`) }
  }
  $('#jf-thumbs').innerHTML = pendingPhotos.map((p, i) => `<img src="${p}" alt="Photo ${i + 1}" title="Tap to remove" onclick="pendingPhotos.splice(${i},1);this.remove()">`).join('');
}
function shrink(file, max = 900) { // resize so photos fit in device storage
  return new Promise((ok, fail) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail() };
    img.src = url;
  });
}
async function submitJob(e) {
  e.preventDefault();
  const f = e.target.elements, start = Date.parse(f.start.value) || 0, due = Date.parse(f.due.value);
  if (!f.assignee.value) { $('#jf-err').textContent = 'Add a cleaner on the Team tab first.'; return }
  if (!(due > Math.max(start, Date.now()))) { $('#jf-err').textContent = 'The deadline must be in the future and after the start time.'; return }
  const btn = e.target.querySelector('button.primary'); btn.disabled = true; btn.textContent = 'Sending…';
  try {
    await Store.addJob({ title: f.title.value.trim(), assigneeId: f.assignee.value, notes: f.notes.value.trim(), start, due, priority: f.priority.value, photos: pendingPhotos, createdBy: ui.user });
  } catch (err) {
    btn.disabled = false; btn.textContent = 'Assign job';
    $('#jf-err').textContent = 'Could not send the job: ' + err.message; return;
  }
  pendingPhotos = []; ui.showJobForm = false; ui.jobFilter = 'open';
  toast(`Sent to ${Store.user(f.assignee.value).name}`); render();
}

// ---------------------------------------------------------------- manager screens
function Overview() {
  const now = Date.now(), open = Store.shiftsFor().filter(s => !s.end);
  const jobs = Store.jobs(), active = jobs.filter(j => j.status !== 'done'), overdue = active.filter(j => j.due < now);
  const today = dayKey(), cur = currentShift();
  const doneToday = jobs.filter(j => j.doneAt >= new Date().setHours(0, 0, 0, 0)).length;
  return `<div class="eyebrow">${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
    <h1>Today at the mosque</h1>
    <div class="grid3">
      <div class="stat"><span>On shift now</span><b>${open.length}</b></div>
      <div class="stat"><span>Open jobs</span><b>${active.length}</b></div>
      <div class="stat"><span>Overdue</span><b class="${overdue.length ? 'late' : ''}">${overdue.length}</b></div></div>
    <section class="card accent"><h3>Who's on shift</h3>
      ${open.length ? open.map(s => { const c = Store.user(s.userId); return `<div class="spread" style="padding:8px 0;border-top:1px solid var(--line)">
        <div class="row"><span class="avatar">${esc(initials(c?.name || '?'))}</span><div><b>${esc(c?.name || '—')}</b><br><small>${s.type} · since ${fmtTime(s.start)}</small></div></div>
        <span class="chip live" data-since="${s.start}"></span></div>` }).join('') : '<div class="empty">Nobody is clocked in.</div>'}
    </section>
    <section class="card"><h3>Checklists today</h3>
      ${SHIFTS.map(s => { const { rows, done } = checklistStats(today, s.name); return `<div style="padding:8px 0">
        <div class="spread"><b>${s.name}${cur?.name === s.name ? ' <span class="chip gold">now</span>' : ''}</b><small>${done}/${rows.length}</small></div>
        <progress value="${done}" max="${rows.length || 1}"></progress></div>` }).join('')}
      <button class="btn block" style="margin-top:8px" onclick="ui.day=dayKey();go('checklist')">See checklist detail →</button></section>
    <section class="card"><div class="spread"><h3 style="margin:0">Jobs needing attention</h3><small>${doneToday} completed today</small></div>
      ${active.sort((a, b) => a.due - b.due).slice(0, 4).map(j => `<div class="spread" style="padding:10px 0;border-top:1px solid var(--line)">
        <div><b>${esc(j.title)}</b><br><small>${esc(Store.user(j.assigneeId)?.name || '—')} · ${STATUS[j.status][0]}</small></div>
        <small data-due="${j.id}"></small></div>`).join('') || '<div class="empty">All jobs are done.</div>'}
      <button class="btn primary block" style="margin-top:8px" onclick="go('jobs');ui.showJobForm=true;render()">+ Assign a new job</button></section>`;
}
function Timesheets() {
  const from = weekStart(ui.week), to = from + 7 * 864e5;
  const list = Store.shiftsFor().filter(s => s.start >= from && s.start < to).sort((a, b) => b.start - a.start);
  const rows = Store.cleaners().map(c => {
    const mine = list.filter(s => s.userId === c.id), sum = k => mine.filter(s => s.type === k).reduce((a, s) => a + shiftMs(s), 0);
    return { c, clean: sum('Cleaning'), train: sum('Training'), n: mine.length };
  });
  return `<div class="spread"><h1>Timesheets</h1><button class="btn sm" onclick="exportCsv()">Export CSV</button></div>${weekPicker(from)}
    <section class="card"><table><thead><tr><th>Cleaner</th><th class="num">Shifts</th><th class="num">Cleaning h</th><th class="num">Training h</th><th class="num">Total</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b>${esc(r.c.name)}</b></td><td class="num">${r.n}</td><td class="num">${hours(r.clean)}</td><td class="num">${hours(r.train)}</td><td class="num"><b>${hours(r.clean + r.train)}</b></td></tr>`).join('')}
    </tbody></table><small style="display:block;margin-top:8px">Cleaning hours are billable; training hours are tracked separately.</small></section>
    <div class="group-title">All shifts this week</div><section class="card">${shiftTable(list, true)}</section>`;
}
function exportCsv() {
  const from = weekStart(ui.week), to = from + 7 * 864e5;
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [['Cleaner', 'Date', 'Type', 'Clock in', 'Clock out', 'Hours']].concat(
    Store.shiftsFor().filter(s => s.start >= from && s.start < to).sort((a, b) => a.start - b.start)
      .map(s => [Store.user(s.userId)?.name || '', dayKey(new Date(s.start)), s.type, fmtTime(s.start), s.end ? fmtTime(s.end) : 'still on shift', hours(shiftMs(s))]));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `ccm-timesheet-${dayKey(new Date(from))}.csv`; a.click();
}
function Team(u) {
  return `<h1>Team</h1>
    <section class="card">${Store.users().map(p => `<div class="spread" style="padding:10px 0;border-top:1px solid var(--line)">
      <div class="row"><span class="avatar ${p.role === 'manager' ? 'mgr' : ''}">${esc(initials(p.name))}</span>
      <div><b>${esc(p.name)}</b> <small>@${esc(p.username)}</small><br><small>${p.role === 'manager' ? 'Manager' : 'Cleaner · ' + (p.defaultShift || 'any') + ' shift'}${Store.openShift(p.id) ? ' · <span class="good">on shift</span>' : ''}</small></div></div>
      ${p.id !== u.id ? `<button class="btn sm danger" onclick="removeUser('${p.id}')">Remove</button>` : ''}</div>`).join('')}</section>
    <form class="card accent" onsubmit="addUser(event)"><h3>Add a team member</h3>
      <label class="field">Name<input name="name" required maxlength="40"></label>
      <div class="grid2"><label class="field">Role<select name="role"><option value="cleaner">Cleaner</option><option value="manager">Manager</option></select></label>
      <label class="field">Usual shift<select name="shift">${SHIFTS.map(s => `<option>${s.name}</option>`).join('')}</select></label></div>
      <div class="grid2"><label class="field">Username<input name="username" required maxlength="40" autocapitalize="none" spellcheck="false" placeholder="e.g. amina.cleaner"></label>
      <label class="field">Password<input name="password" required type="password" autocomplete="new-password"></label></div>
      <div class="err" id="team-err" role="alert"></div>
      <button class="btn primary block">Add</button></form>`;
}
async function addUser(e) {
  e.preventDefault(); const f = e.target.elements, btn = e.target.querySelector('button.primary');
  const username = f.username.value.trim().toLowerCase();
  if (Store.data.users.some(x => x.username === username)) { $('#team-err').textContent = 'That username is already taken.'; return }
  btn.disabled = true; btn.textContent = 'Adding…';
  try {
    await Store.addUser({ name: f.name.value.trim(), username, role: f.role.value, password: f.password.value, defaultShift: f.role.value === 'cleaner' ? f.shift.value : undefined });
  } catch (err) {
    btn.disabled = false; btn.textContent = 'Add'; $('#team-err').textContent = err.message; return;
  }
  toast(`${f.name.value.trim()} can now sign in as ${username}`); render();
}
function removeUser(id) {
  const p = Store.user(id);
  if (confirm(`Remove ${p.name}? Their past shifts stay in the timesheets.`)) Store.removeUser(id);
}

// ---------------------------------------------------------------- live timers
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-clock]').forEach(el => el.textContent = clockDur(now - el.dataset.clock));
  document.querySelectorAll('[data-since]').forEach(el => el.textContent = dur(now - el.dataset.since));
  document.querySelectorAll('[data-due]').forEach(el => {
    const j = Store.job(el.dataset.due); if (!j) return;
    const left = j.due - now;
    el.className = left < 0 ? 'late' : left < 3600e3 ? 'warn' : '';
    el.textContent = left < 0 ? `overdue by ${dur(-left)}` : `${dur(left)} left`;
  });
}

// ---------------------------------------------------------------- boot
function splash(msg) {
  $('#app').innerHTML = `<div class="login"><div class="login-card" style="text-align:center">
    <img src="assets/logo.png" alt="Cambridge Central Mosque"><p class="muted">${msg}</p></div></div>`;
}
(async function boot() {
  if (!Store.configured()) return splash('Not connected yet: add the Supabase URL and key to <code>config.js</code>.');
  if (!window.supabase) return splash('Could not load the app. Check your internet connection and reload the page.');
  splash('Loading…');
  try { Store.init() } catch (e) { return splash('Could not start: ' + esc(e.message)) }
  // Re-render on live changes, but never while someone is typing in a form.
  Store.onChange(() => { if (ui.user && !document.activeElement?.closest('form')) render() });
  // Picking up a saved login must never block the sign-in screen for more than a few seconds.
  const u = await withTimeout(Store.restore(), 8000).catch(() => null);
  if (u) { ui.user = u.id; ui.tab = u.role === 'manager' ? 'overview' : 'today' }
  render();
})();
setInterval(tick, 1000);
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js');
