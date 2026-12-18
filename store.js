// Data layer backed by Supabase (shared, live across every phone).
// app.js reads from Store.data synchronously; writes update it straight away (so taps feel
// instant) and are then saved to Supabase. Any change from another device triggers a reload.

const EMAIL_DOMAIN = '@staff.example.com'; // must match create_staff() in supabase/setup.sql
// Never let a slow network leave the app spinning forever.
const withTimeout = (p, ms, msg = 'The connection is too slow or offline. Check signal or Wi-Fi and try again.') =>
  Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
const ms = t => (t ? Date.parse(t) : 0);
const iso = t => (t ? new Date(t).toISOString() : null);

const fromDb = {
  user: r => ({ id: r.id, name: r.name, username: r.username, role: r.role, defaultShift: r.default_shift, active: r.active }),
  shift: r => ({ id: r.id, userId: r.user_id, type: r.type, start: ms(r.started_at), end: ms(r.ended_at) || null }),
  job: r => ({
    id: r.id, title: r.title, notes: r.notes, assigneeId: r.assignee_id, createdBy: r.created_by, priority: r.priority,
    start: ms(r.start_at), due: ms(r.due_at), photos: r.photos || [], status: r.status, createdAt: ms(r.created_at),
    readAt: ms(r.read_at), startedAt: ms(r.started_at), doneAt: ms(r.done_at), doneNote: r.done_note || '',
  }),
};
const jobPatchToDb = p => {
  const map = { status: 'status', doneNote: 'done_note', readAt: 'read_at', startedAt: 'started_at', doneAt: 'done_at' }, out = {};
  for (const [k, v] of Object.entries(p)) out[map[k]] = k.endsWith('At') ? iso(v) : v;
  return out;
};

const Store = {
  sb: null,
  me: null,           // signed-in user's profile
  data: { users: [], shifts: [], checks: {}, jobs: [] },
  listeners: new Set(),
  configured: () => !!(window.CCM_CONFIG?.supabaseUrl && window.CCM_CONFIG?.supabaseKey),

  init() {
    this.sb = supabase.createClient(CCM_CONFIG.supabaseUrl, CCM_CONFIG.supabaseKey, {
      // The default cross-tab lock can stall sign-in on some phones after the app is
      // backgrounded; this app only needs one tab, so run auth steps directly.
      auth: { persistSession: true, autoRefreshToken: true, lock: (_name, _timeout, fn) => fn() },
    });
    // When a phone wakes the app back up, fetch anything missed while it slept.
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.me) this.reload() });
  },
  onChange(fn) { this.listeners.add(fn) },
  emit() { this.listeners.forEach(fn => fn()) },
  fail(err) {
    console.error(err);
    alert('Could not save: ' + (err.message || err) + '\nCheck your connection and try again.');
    this.reload();
  },
  async run(q) { const { data, error } = await q; if (error) throw error; return data },

  // ------------------------------------------------ auth
  async restore() {
    const { data } = await this.sb.auth.getSession();
    if (!data.session) return null;
    return this.afterSignIn(data.session.user.id);
  },
  // Returns the profile, or throws with a message that says what went wrong.
  async signIn(username, password) {
    const email = username.trim().toLowerCase().replace(/\s+/g, '') + EMAIL_DOMAIN;
    const { data, error } = await withTimeout(this.sb.auth.signInWithPassword({ email, password }), 15000);
    if (error) throw new Error(/invalid/i.test(error.message) ? 'Username or password is not right. Try again.' : error.message);
    const me = await withTimeout(this.afterSignIn(data.user.id), 15000);
    if (!me) throw new Error('This account has been switched off. Ask the manager.');
    return me;
  },
  async afterSignIn(uid) {
    const { data: p } = await this.sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    if (!p || !p.active) { await this.sb.auth.signOut(); return null }
    this.me = fromDb.user(p);
    await this.reload();
    this.subscribe();
    return this.me;
  },
  async signOut() {
    this.channel && this.sb.removeChannel(this.channel); this.channel = null;
    this.me = null; this.data = { users: [], shifts: [], checks: {}, jobs: [] };
    await this.sb.auth.signOut();
  },
  subscribe() {
    if (this.channel) return;
    let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => this.reload(), 300) };
    this.channel = this.sb.channel('ccm-live');
    ['profiles', 'shifts', 'checks', 'jobs'].forEach(t =>
      this.channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, later));
    this.channel.subscribe();
  },
  async reload() {
    if (!this.me) return;
    const since = new Date(Date.now() - 120 * 864e5).toISOString();
    const checkSince = new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10);
    try {
      const [users, shifts, checks, jobs] = await Promise.all([
        this.run(this.sb.from('profiles').select('*').order('name')),
        this.run(this.sb.from('shifts').select('*').gte('started_at', since).order('started_at')),
        this.run(this.sb.from('checks').select('*').gte('day', checkSince)),
        this.run(this.sb.from('jobs').select('*').order('due_at')),
      ]);
      this.data = {
        users: users.map(fromDb.user),
        shifts: shifts.map(fromDb.shift),
        checks: Object.fromEntries(checks.map(c => [c.day + '|' + c.task_id, { userId: c.user_id, at: ms(c.checked_at) }])),
        jobs: jobs.map(fromDb.job),
      };
      this.emit();
    } catch (e) { console.error('reload failed', e) }
  },

  // ------------------------------------------------ users
  users() { return this.data.users.filter(u => u.active) },
  user(id) { return this.data.users.find(u => u.id === id) },
  cleaners() { return this.users().filter(u => u.role === 'cleaner') },
  async addUser(u) {
    await this.run(this.sb.rpc('create_staff', { p_username: u.username, p_password: u.password, p_name: u.name, p_role: u.role, p_shift: u.defaultShift || null }));
    await this.reload();
  },
  async removeUser(id) {
    try { await this.run(this.sb.rpc('deactivate_staff', { p_id: id })); await this.reload() } catch (e) { this.fail(e) }
  },

  // ------------------------------------------------ attendance
  openShift(userId) { return this.data.shifts.find(s => s.userId === userId && !s.end) },
  shiftsFor(userId) { return this.data.shifts.filter(s => !userId || s.userId === userId) },
  async clockIn(userId, type) {
    if (this.openShift(userId)) return;
    const temp = { id: 'tmp', userId, type, start: Date.now(), end: null };
    this.data.shifts.push(temp); this.emit();
    try { await this.run(this.sb.from('shifts').insert({ user_id: userId, type })); await this.reload() }
    catch (e) { this.fail(e) }
  },
  async clockOut(userId) {
    const s = this.openShift(userId); if (!s) return;
    s.end = Date.now(); this.emit();
    try { await this.run(this.sb.from('shifts').update({ ended_at: iso(s.end) }).eq('id', s.id)) } catch (e) { this.fail(e) }
  },

  // ------------------------------------------------ checklist
  check(day, taskId) { return this.data.checks[day + '|' + taskId] },
  async toggleCheck(day, taskId, userId) {
    const k = day + '|' + taskId, had = this.data.checks[k];
    if (had) delete this.data.checks[k]; else this.data.checks[k] = { userId, at: Date.now() };
    this.emit();
    try {
      if (had) await this.run(this.sb.from('checks').delete().eq('day', day).eq('task_id', taskId));
      else await this.run(this.sb.from('checks').insert({ day, task_id: taskId, user_id: userId }));
    } catch (e) { this.fail(e) }
  },

  // ------------------------------------------------ jobs
  jobs() { return this.data.jobs },
  job(id) { return this.data.jobs.find(j => j.id === id) },
  async addJob(j) {
    await this.run(this.sb.from('jobs').insert({
      title: j.title, notes: j.notes, assignee_id: j.assigneeId, created_by: j.createdBy, priority: j.priority,
      start_at: iso(j.start), due_at: iso(j.due), photos: j.photos,
    }));
    await this.reload();
  },
  async updateJob(id, patch) {
    Object.assign(this.job(id), patch); this.emit();
    try { await this.run(this.sb.from('jobs').update(jobPatchToDb(patch)).eq('id', id)) } catch (e) { this.fail(e) }
  },
  async deleteJob(id) {
    this.data.jobs = this.data.jobs.filter(j => j.id !== id); this.emit();
    try { await this.run(this.sb.from('jobs').delete().eq('id', id)) } catch (e) { this.fail(e) }
  },
};
