import { api as server, mode } from './api.js';
import { payslipPdf, earnings, cuts } from './payslip.js';
import { textPdf } from './pdf.js';
import { LETTERS, ADDRESS, draft } from './letters.js';
import { themeFor, celebrate } from './themes.js';
import { journey } from './journey.js';

const $ = s => document.querySelector(s);
const app = $('#app'), dialog = $('#dialog'), loader = $('#loader');

// ---------- Loading sign: the L logo and dots, once something has taken 0.3 seconds ----------
let waiting = 0, showTimer, hideTimer, quiet = false;
function showLoader(on) {
  loader.classList.toggle('on', on);
  if (!on) loader.classList.remove('first');
  try { loader[on ? 'showPopover' : 'hidePopover'](); } catch { /* older phones: it still shows, but under an open pop-up */ }
}
function wait(promise) {
  if (quiet) return promise; // loading ahead in the background
  waiting++; clearTimeout(hideTimer); showTimer ??= setTimeout(showLoader, 300, true);
  const done = () => { if (--waiting) return; hideTimer = setTimeout(() => { clearTimeout(showTimer); showTimer = undefined; showLoader(false); }, 60); };
  promise.then(done, done);
  return promise;
}
// Every request to the server goes through wait(), so no page or button has to remember to.
const READS = ['uid', 'list', 'fileUrl', 'fileUrls', 'employee_wall', 'outside_report', 'rpcAll', 'open_app', 'leave_balance', 'my_missed_days', 'my_payslips', 'my_salary', 'invitation', 'invitations', 'payroll', 'month_plan', 'salary_history', 'get_pay_details', 'report_key_info'];
const api = server && Object.fromEntries(Object.entries(server).map(([k, f]) => [k, (...a) => {
  const p = Promise.resolve(f(...a));
  if (!READS.includes(k === 'rpc' ? a[0] : k)) { forget(); p.then(forget, forget); } // something was saved, so pages kept ready are out of date
  return wait(p);
}]));

// ---------- Safe HTML: every value is escaped unless it is itself made by html`` ----------
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null || v === false ? ''
  : String(v).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const html = (parts, ...vals) => new Safe(parts.reduce((out, p, i) => out + esc(vals[i - 1]) + p));

// ---------- State and dates ----------
let me, settings, people = [], holidays = [], leaveTypes = [], opening;
let month, teamTab = 'today', planMonth, planWho = '', leaveDay, payMonth, histWho = '', histYear;
const isHr = () => ['admin', 'hr'].includes(me.role);
const leads = () => isHr() || people.some(p => p.manager_id === me.id);
const tz = () => settings.timezone;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: tz() });
const time = t => t ? new Date(t).toLocaleTimeString('en-IN', { timeZone: tz(), hour: 'numeric', minute: '2-digit' }) : '–';
const time24 = t => t ? new Date(t).toLocaleTimeString('en-GB', { timeZone: tz(), hour: '2-digit', minute: '2-digit' }) : '';
const date = (d, o = { day: 'numeric', month: 'short', weekday: 'short' }) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { ...o, timeZone: 'UTC' });
const monthEnd = m => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5), 0)).toISOString().slice(0, 10);
const range = (a, b) => a === b ? date(a) : `${date(a)} to ${date(b)}`;
const nameOf = id => people.find(p => p.id === id)?.name ?? 'Unknown';
const num = n => Number(n);
const rs = n => (num(n) < 0 ? '-' : '') + '₹' + Math.abs(n).toLocaleString('en-IN');
const monthName = m => date(m.slice(0, 7) + '-01', { month: 'long', year: 'numeric' });
const STATUS = {
  T: ['Test', 'muted'],
  P: ['Present', 'good'], HD: ['Half day', 'warn'], A: ['Absent', 'bad'], MP: ['No clock-out', 'warn'], IN: ['Working', 'good'], L: ['Leave', ''],
  HL: ['Half-day leave', ''], HA: ['Half leave, half absent', 'bad'], H: ['Holiday', 'muted'], WO: ['W/O', 'muted'], '': ['Not in yet', 'muted'],
};
const tag = r => html`<span class="tag ${r.late ? '' : STATUS[r.status][1]}">${STATUS[r.status][0]}${r.leave_code ? ` (${r.leave_code})` : ''}</span>${r.late ? html` <span class="tag warn">Late</span>` : ''}`;
// Clock-ins made before attendance starts are only tests, so they are never called absent or late.
// outs: clock-ins and clock-outs made away from the office, put with the day they belong to.
const markTests = (rows, outs) => rows.map(r => ({ ...r, ...(r.in_at && r.day < settings.attendance_from ? { status: 'T', late: false } : {}), outside: outs.filter(o => o.employee_id === r.employee_id && o.day === r.day) }));
const outsideOffice = (from, to) => api.rpcAll('outside_report', { p_from: from, p_to: to });
const report = async (from, to) => markTests(...await Promise.all([api.rpcAll('attendance_report', { p_from: from, p_to: to }), outsideOffice(from, to)]));
// Everyone whose department is Sales may clock in away from the office, with a remark and approval. The server has the same rule.
const canWorkOutside = p => /\bsales\b/i.test(p.department ?? '');
const WAITING = { pending: ['waiting for approval', 'warn'], approved: ['approved', 'good'], rejected: ['rejected', 'bad'] };
const outsideLines = r => r.outside.map(o => html`<p class="small">${o.kind === 'in' ? 'In' : 'Out'} ${time(o.at)} outside the office: <b class="${WAITING[o.status][1]}">${WAITING[o.status][0]}</b>. ${o.note}${o.reply ? html` <span class="muted">Reply: ${o.reply}</span>` : ''}</p>`);

function toast(text) { $('#toast').textContent = text; clearTimeout(toast.t); toast.t = setTimeout(() => $('#toast').textContent = '', 5000); }
function open(content) { dialog.innerHTML = content; if (!dialog.open) dialog.showModal(); }
const closeBtn = html`<button type="button" class="btn" data-do="close">Close</button>`;

// ---------- Screens ----------
function loginScreen() {
  app.innerHTML = html`<form class="login" data-form="login">
    <img src="./icon-192.png" alt=""><div><h1>LSR HRMS</h1><p class="muted">Sign in with the email HR registered for you.</p></div>
    <label>Email<input name="email" type="email" autocomplete="username" required></label>
    <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
    <button class="btn main">Sign in</button>
    <p class="small muted">Forgot your password? Ask HR to reset it.</p>
    ${mode === 'demo' ? html`<p class="small muted">Demo: admin@demo.test, hr@demo.test, manager@demo.test or sales1@demo.test. Password: demo1234</p>` : ''}
  </form>`;
}

// Opened from the link in an invitation email.
async function joinScreen(token) {
  const [who] = await api.rpc('invitation', { p_token: token });
  app.innerHTML = who ? html`<form class="login" data-form="join" data-token="${token}"><img src="./icon-192.png" alt=""><div><h1>Welcome, ${who.name}</h1>
    <p class="muted">Choose a password for LSR HRMS. You will sign in with <b>${who.email}</b>.</p></div>
    <input type="email" name="email" value="${who.email}" autocomplete="username" readonly hidden>
    <label>New password (at least 10 characters)<input name="password" type="password" minlength="10" maxlength="72" autocomplete="new-password" required></label>
    <label>Type it again<input name="again" type="password" minlength="10" maxlength="72" autocomplete="new-password" required></label>
    <button class="btn main">Save and open the portal</button></form>`
    : html`<div class="login"><img src="./icon-192.png" alt=""><h1>This link no longer works</h1><p>It works once, for 7 days, and a newer invitation replaces it. If you have already chosen a password, sign in. If not, ask HR to send a new invitation.</p>
      <button class="btn main" data-do="leaveJoin">Go to sign in</button></div>`;
}

function passwordScreen() {
  app.innerHTML = html`<form class="login" data-form="password"><div><h1>Choose your own password</h1>
    <p class="muted">The one HR gave you is temporary. Use at least 10 characters.</p></div>
    <label>New password<input name="password" type="password" minlength="10" autocomplete="new-password" required></label>
    <label>Type it again<input name="again" type="password" minlength="10" autocomplete="new-password" required></label>
    <button class="btn main">Save password</button></form>`;
}

const pages = {
  async home() {
    if (me.office_account) {
      opening = null;
      return html`<div><h1>Hello, ${me.name}</h1><p class="muted">${date(today(), { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
        <section class="card stack"><p><b>This is an office account.</b> It has no attendance, leave or salary of its own.</p>${isHr() ? html`<div class="row"><a class="btn" href="#team">Team</a><a class="btn" href="#staff">Staff</a><a class="btn" href="#payroll">Payroll</a></div>` : ''}</section>`;
    }
    const d = today();
    const ready = opening; opening = null; // came with the first request
    const [missed, found, balance, requests, outs] = ready ? [ready.missed, ready.rows, ready.balance, ready.requests, ready.outside] : await Promise.all([
      api.rpc('my_missed_days', {}), api.rpcAll('attendance_report', { p_from: d, p_to: d }), api.rpc('leave_balance', { p_employee: me.id }), leads() ? api.list('leave_requests', 'created_at', true) : [], outsideOffice(leads() ? dayAfter(d, -92) : d, d)]);
    const rows = markTests(found, outs);
    const mine = rows.find(r => r.employee_id === me.id);
    const team = rows.filter(r => r.employee_id !== me.id);
    const waiting = [...requests, ...outs].filter(r => r.status === 'pending' && r.employee_id !== me.id).length;
    const n = s => team.filter(r => s.includes(r.status)).length, started = d >= settings.attendance_from;
    return html`<div><h1>Hello, ${me.name}</h1><p class="muted">${date(d, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
      ${me.no_attendance ? '' : html`<section class="card punch stack">
        ${started ? '' : html`<p><b>Test now, it does not count.</b> Attendance starts on ${date(settings.attendance_from, { weekday: 'long', day: 'numeric', month: 'long' })}. Until then, clock-ins are erased every night and do not change salary.</p>`}
        <div class="row"><div class="grow"><p class="muted small">Clock in</p><time>${time(mine?.in_at)}</time></div>
          <div class="grow"><p class="muted small">Clock out</p><time>${time(mine?.out_at)}</time></div></div>
        ${mine?.out_at && !started ? html`<p>Test done: clock in and clock out both work.</p><button class="btn gold big" data-do="punch" data-kind="in">Test again</button>`
          : mine?.out_at ? html`<p>Done for today. You worked ${num(mine.hours).toFixed(1)} hours.</p>`
          : html`<button class="btn gold big" data-do="punch" data-kind="${mine?.in_at ? 'out' : 'in'}">${mine?.in_at ? 'Clock out' : 'Clock in'}</button>
          <p class="muted small">Takes ${settings.office_lat == null ? 'a selfie and ' : ''}your location at this moment only.${settings.office_lat == null ? '' : canWorkOutside(me) ? ` Farther than ${settings.office_radius} m from the office, it needs a selfie and your manager's approval.` : ` Works within ${settings.office_radius} m of the office.`}</p>`}
        ${mine ? outsideLines(mine) : ''}
      </section>`}
      ${missedNote(missed)}
      ${leads() ? html`<section class="stack"><h2>Team today</h2><div class="stats">
        <div><b>${team.filter(r => r.in_at).length}</b><span>Came in</span></div><div><b>${team.filter(r => r.late).length}</b><span>Late</span></div>
        <div><b>${n(['L', 'HL', 'HA'])}</b><span>On leave</span></div><div><b>${n([''])}</b><span>Not in yet</span></div></div>
        ${waiting ? html`<a class="btn" href="#team" data-do="approvals">${waiting} request${waiting > 1 ? 's' : ''} waiting for you</a>` : ''}</section>` : ''}
      <section class="stack"><h2>Leave balance</h2>${balanceTiles(balance)}</section>
      <a class="btn" href="#slips">My salary and slips</a>
      ${installed() ? '' : html`<section class="card row"><p class="grow">Add this app to your home screen to open it in one tap.</p><button class="btn" data-do="install">Show me how</button></section>`}`;
  },

  async attendance() {
    const rows = (await report(month + '-01', monthEnd(month))).filter(r => r.employee_id === me.id && r.day <= today());
    return html`<div class="row"><h1 class="grow">My attendance</h1>${monthPicker()}</div>${tiles(rows)}
      ${rows.length ? html`<ul class="list">${rows.toReversed().map(r => dayRow(r, date(r.day)))}</ul>` : html`<p class="muted">Nothing recorded for this month.</p>`}
      <p class="muted small">Something wrong? Tell HR the date and the correct time.</p>`;
  },

  async leave() {
    let balance, all; [balance, all, holidays] = await Promise.all([
      api.rpc('leave_balance', { p_employee: me.id }), api.list('leave_requests', 'from_day', true), api.list('holidays', 'day')]);
    const mine = all.filter(r => r.employee_id === me.id), next = holidays.filter(h => h.day >= today());
    return html`<div class="row"><h1 class="grow">Leave</h1><a class="btn" href="#history">Leave history</a><button class="btn main" data-do="applyLeave">Apply for leave</button></div>
      ${balanceTiles(balance)}
      <section class="stack"><h2>My requests</h2>${mine.length ? html`<ul class="list">${mine.map(r => html`<li class="row"><div class="grow">
        <b>${range(r.from_day, r.to_day)}</b><p class="small muted">${r.code}, ${num(r.days)} day(s). ${r.reason}${r.decision_note ? `. Reply: ${r.decision_note}` : ''}</p></div>
        ${leaveTag(r)}${r.status === 'pending' ? html`<button class="btn" data-do="cancelLeave" data-id="${r.id}">Withdraw</button>` : ''}</li>`)}</ul>`
        : html`<p class="muted">You have not applied for any leave yet.</p>`}</section>
      <section class="stack"><h2>Upcoming holidays</h2>${next.length ? html`<ul class="list">${next.map(h => html`<li class="row"><span class="grow">${h.name}</span><span class="muted">${date(h.day, { day: 'numeric', month: 'short', year: 'numeric', weekday: 'short' })}</span></li>`)}</ul>`
        : html`<p class="muted">HR has not added upcoming holidays yet.</p>`}</section>`;
  },

  async team() {
    const tabs = html`<div class="row">${[['today', 'Today'], ['approvals', 'Approvals'], ['month', 'Monthly report']].map(([k, t]) =>
      html`<button class="btn ${teamTab === k ? 'main' : ''}" data-do="tab" data-tab="${k}" aria-pressed="${teamTab === k}">${t}</button>`)}</div>`;
    const others = p => p.employee_id !== me.id || me.role === 'admin';
    if (teamTab === 'today') {
      const rows = await report(today(), today());
      return html`<h1>Team</h1>${tabs}<ul class="list">${rows.map(r => dayRow(r, r.name))}</ul>`;
    }
    if (teamTab === 'approvals') {
      const [leaves, outs] = await Promise.all([api.list('leave_requests', 'from_day', true), outsideOffice(dayAfter(today(), -92), today())]), all = leaves.filter(others);
      const away = outs.filter(others).toReversed(), awayWait = away.filter(o => o.status === 'pending'), awayDone = away.filter(o => o.status !== 'pending').slice(0, 50);
      const awayLine = o => html`<b>${nameOf(o.employee_id)}</b><p class="small">${o.kind === 'in' ? 'Clock in' : 'Clock out'}: ${date(o.day)}, ${time(o.at)}${o.practice ? ' (test)' : ''}</p><p class="small">Remark: ${o.note}</p>
        <p class="small muted">${metres(o.metres)} from the office. ${place(o.lat, o.lng, o.accuracy)}${o.reply ? `. Reply: ${o.reply}` : ''}</p>`;
      const selfie = o => o.selfie ? html`<button class="btn" data-do="selfie" data-path="${o.selfie}" data-name="${nameOf(o.employee_id)}">Selfie</button>` : '';
      const wait = all.filter(r => r.status === 'pending'), done = all.filter(r => r.status !== 'pending').slice(0, 50);
      const line = r => html`<b>${nameOf(r.employee_id)}</b><p class="small">${range(r.from_day, r.to_day)}: ${r.code}, ${num(r.days)} day(s)${r.half_day ? ', half day' : ''}</p><p class="small muted">${r.reason}</p>`;
      return html`<h1>Team</h1>${tabs}${awayWait.length ? html`<section class="stack"><h2>Clock-ins outside the office</h2><p class="small muted">These count as worked until you decide. Rejecting one removes it from the attendance.</p><ul class="list">${awayWait.map(o => html`<li class="row ask"><div class="grow">${awayLine(o)}</div>${selfie(o)}
        <button class="btn" data-do="decideOutside" data-id="${o.id}" data-yes="">Reject</button><button class="btn main" data-do="decideOutside" data-id="${o.id}" data-yes="1">Approve</button></li>`)}</ul></section>` : ''}
        <section class="stack"><h2>Leave waiting for a decision</h2>${wait.length ? html`<ul class="list">${wait.map(r => html`<li class="row"><div class="grow">${line(r)}</div>
        <button class="btn" data-do="decide" data-id="${r.id}" data-yes="">Reject</button><button class="btn main" data-do="decide" data-id="${r.id}" data-yes="1">Approve</button></li>`)}</ul>` : html`<p class="muted">No requests are waiting.</p>`}</section>
        ${done.length ? html`<section class="stack"><h2>Leave decided</h2><ul class="list">${done.map(r => html`<li class="row"><div class="grow">${line(r)}</div>${leaveTag(r)}
        ${isHr() && r.status === 'approved' ? html`<button class="btn" data-do="cancelLeave" data-id="${r.id}">Cancel leave</button>` : ''}</li>`)}</ul></section>` : ''}
        ${awayDone.length ? html`<section class="stack"><h2>Outside clock-ins decided</h2><ul class="list">${awayDone.map(o => html`<li class="row ask"><div class="grow">${awayLine(o)}</div>${selfie(o)}<span class="tag ${WAITING[o.status][1]}">${o.status === 'approved' ? 'Approved' : 'Rejected'}</span></li>`)}</ul></section>` : ''}`;
    }
    const sums = summarise(await report(month + '-01', monthEnd(month)));
    return html`<h1>Team</h1>${tabs}<div class="row">${monthPicker()}<button class="btn main" data-do="excel">Download Excel</button></div>
      <div class="scroll"><table><thead><tr><th>Name</th>${COLS.map(c => html`<th class="n">${c[0]}</th>`)}</tr></thead><tbody>${sums.map(s => html`<tr>
      <th><button class="btn" data-do="person" data-id="${s.id}">${s.name}</button></th>${COLS.map(c => html`<td class="n">${c[1](s)}</td>`)}</tr>`)}</tbody></table></div>
      <p class="muted small">Choose a name to see each day.</p>`;
  },

  async wall() {
    wall = await api.rpc('employee_wall', {});
    await wallPhotos();
    return html`<h1>Employee wall</h1>
      <label>Search<input type="search" data-input="findWall" placeholder="Name, designation or department" autocomplete="off"></label>
      <div id="wall" aria-live="polite">${wallCards('')}</div>`;
  },
  async staff() {
    invites = await api.rpc('invitations', {});
    const n = canInvite().length;
    return html`<div class="row"><h1 class="grow">Staff</h1><a class="btn" href="#payroll">Payroll</a><a class="btn" href="#history">Leave history</a><a class="btn" href="#calendar">Off days</a><a class="btn" href="#settings">Settings</a><button class="btn main" data-do="editStaff">Add employee</button></div>
      ${n ? html`<section class="card row"><p class="grow"><b>${n} ${n > 1 ? 'employees have' : 'employee has'} not been invited yet.</b> Email them a private link to choose their own password.</p><button class="btn" data-do="inviteAll">Send invitations</button></section>` : ''}
      <label>Search an employee to see their journey<input type="search" data-input="findStaff" placeholder="Name, employee code or designation" autocomplete="off"></label>
      <div id="found" class="stack" aria-live="polite">${staffList('')}</div>`;
  },

  async history() {
    histYear ??= today().slice(0, 4);
    const all = await api.rpcAll('leave_history', {}), hr = isHr(), who = hr ? histWho : me.id; // the server sends others only their own
    const rows = history = all.filter(r => (!who || r.employee_id === who) && (histYear === 'all' || r.from_day.startsWith(histYear)));
    const years = [...new Set([today().slice(0, 4), ...all.map(r => r.from_day.slice(0, 4))])].sort().reverse(), taken = {};
    for (const r of rows) if (r.status === 'approved') taken[r.code] = (taken[r.code] ?? 0) + num(r.days);
    const full = d => date(d, { day: 'numeric', month: 'short', year: 'numeric' });
    const by = r => r.decided_by_name && r.status !== 'pending' ? `${{ approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled', corrected: 'Corrected' }[r.status]} by ${r.decided_by_name}${r.decision_note ? `: ${r.decision_note}` : ''}` : '';
    return html`<div class="row"><h1 class="grow">${hr ? 'Leave history' : 'My leave history'}</h1>${rows.length ? html`<button class="btn main" data-do="historyExcel">Download Excel</button>` : ''}</div>
      <div class="fields">${hr ? html`<label>Employee<select data-change="histWho"><option value="">Everyone</option>${people.filter(p => !p.office_account).map(p => html`<option value="${p.id}" ${p.id === histWho ? 'selected' : ''}>${p.name}${p.active ? '' : ' (left)'}</option>`)}</select></label>` : ''}
        <label>Year<select data-change="histYear">${[...years, 'all'].map(y => html`<option value="${y}" ${y === histYear ? 'selected' : ''}>${y === 'all' ? 'All years' : y}</option>`)}</select></label></div>
      <div class="stats">${LEAVE_NAMES.map(([c, n]) => html`<div><b>${taken[c] ?? 0}</b><span>${n} days approved</span></div>`)}</div>
      ${rows.length ? html`<ul class="list">${rows.map(r => html`<li class="row"><div class="grow"><b>${hr ? r.name : leaveName(r.code)}</b>
        <p class="small">${hr ? `${leaveName(r.code)}, ` : ''}${full(r.from_day)}${r.to_day === r.from_day ? '' : ` to ${full(r.to_day)}`}: ${r.status === 'corrected' && num(r.days) > 0 ? '+' : ''}${num(r.days)} day(s)${r.half_day ? ', half day' : ''}</p>
        <p class="small muted">${r.reason}</p>${by(r) ? html`<p class="small muted">${by(r)}</p>` : ''}</div>${leaveTag(r)}</li>`)}</ul>` : html`<p class="muted">No leave was recorded for this choice.</p>`}`;
  },

  async slips() {
    const [mine, [pay]] = await Promise.all([api.rpc('my_payslips', {}), api.rpc('my_salary', {})]); mine.forEach(r => slips.set(r.employee_id + r.month, r));
    const parts = pay ? [['Basic Salary', pay.basic], ['House Rent Allowance (HRA)', pay.hra], ['Conveyance', pay.conveyance], ['Other Allowance', pay.other]].filter(p => num(p[1])) : [], total = parts.reduce((t, p) => t + num(p[1]), 0);
    const cuts = pay ? [pay.pf && 'PF', pay.esi && 'ESI', num(pay.tds) && `TDS of ${rs(pay.tds)}`].filter(Boolean).join(', ') : '';
    return html`<h1>My salary</h1><section class="card stack pay"><h2>Salary structure</h2>${pay ? html`<table><thead><tr><th>Part</th><th class="n">Every month</th></tr></thead><tbody>
      ${parts.map(p => html`<tr><td>${p[0]}</td><td class="n">${rs(p[1])}</td></tr>`)}
      <tr><th>Total</th><th class="n">${rs(total)}</th></tr></tbody></table>
      <p class="small muted">${rs(total * 12)} a year. In force from ${date(pay.effective_from, { day: 'numeric', month: 'long', year: 'numeric' })}. This is before any cut for unpaid days${cuts ? `, and before ${cuts}` : ''}. Only you, HR and admins can see it here.</p>`
      : html`<p class="muted">Your salary has not been entered yet. Please ask HR.</p>`}</section>
      <h2>Salary slips</h2>${mine.length ? html`<ul class="list">${mine.map(r => html`<li class="row"><div class="grow"><b>${monthName(r.month)}</b>
      <p class="small muted">${num(r.paid_days)} of ${r.days} days paid</p></div><b>${rs(r.net)}</b><button class="btn" data-do="slip" data-key="${r.employee_id + r.month}">Open</button></li>`)}</ul>`
      : html`<p class="muted">Your slip appears here on the 7th of the next month.</p>`}`;
  },

  async payroll() {
    payMonth ??= today().slice(0, 7);
    const m = payMonth + '-01', [rows, runs, outs] = await Promise.all([api.rpc('payroll', { p_month: m }), api.list('payroll_runs', 'month'), outsideOffice(m, monthEnd(payMonth))]);
    const undecided = id => outs.filter(o => o.employee_id === id && o.status === 'pending' && !o.practice).length;
    const final = rows[0]?.finalised_at, run = runs.find(r => r.month === m), next = n => dayAfter(monthEnd(payMonth), n), ended = today() > next(1);
    const auto = !run?.by_hand && next(1) >= today().slice(0, 7) + '-01' && payMonth >= dayAfter(settings.attendance_from, -1).slice(0, 7), on = d => date(d, { day: 'numeric', month: 'long' });
    rows.forEach(r => slips.set(r.employee_id + r.month, r));
    const sum = k => rows.reduce((t, r) => t + num(r[k]), 0);
    const without = people.filter(p => p.active && !p.office_account && p.joining_date <= monthEnd(payMonth) && !rows.some(r => r.employee_id === p.id));
    const notes = r => [num(r.net) < 0 && 'Deductions are more than the salary', !r.account_number && 'No bank account', !final && undecided(r.employee_id) && `${undecided(r.employee_id)} clock-in(s) outside the office not approved yet, counted as worked`, num(r.held_days) && `${num(r.held_days)} day(s) paid while leave is waiting for a decision`, !final && r.no_clock_out && `${r.no_clock_out} day(s) without clock-out, counted as worked`].filter(Boolean).join('. ');
    return html`<div class="row"><h1 class="grow">Payroll</h1><label>Month<input type="month" data-change="payMonth" value="${payMonth}" max="${today().slice(0, 7)}"></label></div>
      <p>${final ? html`<span class="good">Finalised on ${date(new Date(final).toLocaleDateString('en-CA', { timeZone: tz() }), { day: 'numeric', month: 'short', year: 'numeric' })}${rows[0].finalised_by ? '' : ' automatically'}.</span> Employees can see their slips.`
        : `Draft. Employees cannot see it yet. ${ended ? '' : `They can apply for leave until ${on(next(1))}. `}${auto ? `Slips are made automatically ${today() >= next(7) ? 'tonight' : `on ${on(next(7))}`}.` : 'Check each person, then finalise.'}`}</p>
      ${!final && run?.problem ? html`<p class="warn">The slips could not be made automatically. ${run.problem}. Correct this and they will be made tonight, or finalise now.</p>` : ''}
      ${!final && settings.attendance_from > m ? html`<p class="warn">Attendance is counted from ${date(settings.attendance_from, { day: 'numeric', month: 'short', year: 'numeric' })}. Earlier days are paid in full.</p>` : ''}
      <div class="stats money"><div><b>${rows.length}</b><span>Employees</span></div><div><b>${rs(sum('net'))}</b><span>Net pay</span></div><div><b>${rs(sum('total_deductions'))}</b><span>Deductions</span></div></div>
      ${rows.length || without.length ? html`<ul class="list">${rows.map(r => html`<li class="row"><div class="grow"><b>${r.name}</b><p class="small muted">${num(r.paid_days)} of ${r.days} days paid</p>${notes(r) ? html`<p class="small warn">${notes(r)}</p>` : ''}</div>
        <b>${rs(r.net)}</b><button class="btn" data-do="slip" data-key="${r.employee_id + r.month}">Open</button></li>`)}
        ${without.map(p => html`<li class="row"><div class="grow"><b>${p.name}</b><p class="small warn">No salary set, so ${final ? 'no slip was made' : 'not included'}</p></div><button class="btn" data-do="salary" data-id="${p.id}">Set salary</button></li>`)}</ul>` : ''}
      <div class="row">${rows.length ? html`<button class="btn" data-do="payExcel">Payroll Excel</button>` : ''}${final ? html`<button class="btn main" data-do="bankExcel">Bank transfer Excel</button>` : ''}
        ${!final && ended && rows.length ? html`<button class="btn main" data-do="finalise">Finalise ${monthName(m)} now</button>` : ''}
        ${final && me.role === 'admin' ? html`<button class="btn danger" data-do="reopen">Reopen month</button>` : ''}</div>`;
  },

  async calendar() {
    planMonth ??= today().slice(0, 7);
    const days = await api.rpc('month_plan', { p_employee: planWho || null, p_from: planMonth + '-01', p_to: monthEnd(planMonth) });
    plan = new Map(days.map(d => [d.day, d]));
    const word = d => d.leave_id && d.kind === 'W' ? d.leave_code : { WO: 'W/O', H: 'Holiday', W: '' }[d.kind];
    const lead = new Date(planMonth + '-01T00:00:00Z').getUTCDay(), off = days.filter(d => d.kind !== 'W').length;
    return html`<div class="row"><h1 class="grow">Off days</h1>${planWho ? html`<button class="btn main" data-do="addLeave">Add leave</button>` : ''}</div>
      <div class="fields"><label>For<select data-change="planWho"><option value="">Everyone</option>${people.filter(p => p.active && !p.office_account).map(p => html`<option value="${p.id}" ${p.id === planWho ? 'selected' : ''}>${p.name}</option>`)}</select></label>
        <label>Month<input type="month" data-change="planMonth" value="${planMonth}"></label></div>
      <p>${planWho ? html`Normal week off: ${offText(people.find(p => p.id === planWho))}.` : 'Changes here apply to every employee, unless someone has their own change on that day.'}</p>
      <div class="cal"><div class="cal-head" aria-hidden="true">${DAYS.map(d => html`<span>${d.slice(0, 3)}</span>`)}</div>
        <div class="cal-days">${Array.from({ length: lead }, () => html`<span></span>`)}${days.map(d => html`<button class="${d.kind !== 'W' ? 'off' : d.leave_id ? 'leave' : ''}" data-do="planDay" data-day="${d.day}"
          aria-label="${date(d.day)}: ${word(d) || 'Working day'}${d.changed ? ', changed' : ''}"><b>${+d.day.slice(8)}</b><span>${word(d)}</span>${d.changed ? html`<i>Edited</i>` : ''}</button>`)}</div></div>
      <p class="muted small">${off} days off and ${days.length - off} working days this month. Choose a date to change it.</p>`;
  },

  async settings() {
    let types, rates, keys; [types, holidays, rates, keys] = await Promise.all([api.list('leave_types', 'code'), api.list('holidays', 'day'), api.list('leave_rates', 'from_month'), me.role === 'admin' ? api.rpc('report_key_info', {}) : []]);
    const type = c => types.find(t => t.code === c), rate = rates.at(-1);
    const s = settings;
    return html`<h1>Settings</h1>
      <form class="card stack" data-form="settings"><h2>Working hours</h2><div class="fields">
        <label>Office start<input type="time" name="shift_start" value="${s.shift_start.slice(0, 5)}" required></label>
        <label>Late after (minutes)<input type="number" name="grace_minutes" min="0" max="240" value="${s.grace_minutes}" required></label>
        <label>Hours for a full day<input type="number" step="0.25" min="1" max="16" name="full_day_hours" value="${s.full_day_hours}" required></label>
        <label>Hours for a half day<input type="number" step="0.25" min="0.5" max="12" name="half_day_hours" value="${s.half_day_hours}" required></label>
        <label>Count attendance from<input type="date" name="attendance_from" value="${s.attendance_from}" required></label>
        <label>Weekly off<select name="week_off">${weekdays(s.week_off)}</select></label>
        <label>Delete selfies after (days)<input type="number" min="30" name="selfie_days" value="${s.selfie_days}" required></label></div>
        <p class="small muted">Working less than the half-day hours counts as absent. Changes also apply to past months, so download old reports first.</p>
        <button class="btn main">Save hours</button></form>
      <form class="card stack" data-form="officePlace"><h2>Clock-in location</h2><div class="fields">
        <label>Latitude<input name="office_lat" inputmode="decimal" value="${s.office_lat}"></label><label>Longitude<input name="office_lng" inputmode="decimal" value="${s.office_lng}"></label>
        <label>Allowed distance (metres)<input type="number" name="office_radius" min="20" max="5000" value="${s.office_radius}" required></label></div>
        <p class="small muted">Employees can clock in and out only this close to the office. People in the Sales department can do it from farther away, with a remark and their manager's approval. Leave latitude and longitude empty to allow it anywhere.</p>
        <button class="btn main">Save location</button></form>
      <form class="card stack" data-form="paySettings"><h2>Salary slips and letters</h2><div class="fields">
        <label>Company address<input name="company_address" maxlength="100" value="${s.company_address}"></label>
        <label>Who signs letters<input name="signatory_name" maxlength="80" value="${s.signatory_name}"></label><label>Their title<input name="signatory_title" maxlength="80" value="${s.signatory_title}"></label>
        <label>Usual place of work<input name="work_place" maxlength="100" value="${s.work_place}"></label>
        <label>Usual probation (months, 0 for none)<input type="number" min="0" max="24" name="probation_months" value="${s.probation_months}"></label>
        <label>Usual notice period (days)<input type="number" min="0" max="180" name="notice_days" value="${s.notice_days}"></label></div>
        <button class="btn main">Save</button></form>
      ${me.role === 'admin' ? html`<section class="card stack"><h2>Emails and backup</h2>
        <p class="small muted">On the 2nd of every month, a Google script emails last month's full salary report. It also sends the staff invitations, and saves a backup of the HRMS data to Google Drive every Sunday. It needs a key from here.</p>
        <p>${keys[0] ? `Key made on ${date(keys[0].made_at.slice(0, 10), { day: 'numeric', month: 'short', year: 'numeric' })}. ${keys[0].used_at ? `Last report read on ${new Date(keys[0].used_at).toLocaleString('en-IN', { timeZone: tz(), day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'Not used yet.'}` : 'No key yet, so no report can be read.'}</p>
        <div class="row"><button class="btn main" data-do="reportKey" data-old="${keys[0] ? 1 : ''}">${keys[0] ? 'Make a new key' : 'Make a key'}</button>${keys[0] ? html`<button class="btn danger" data-do="stopReportKey">Turn off</button>` : ''}</div></section>` : ''}
      <form class="card stack" data-form="leaveTypes"><h2>Leave</h2><div class="fields">
        <label>Sick Leave days earned each month<input type="number" step="0.25" min="0" max="10" name="sl" value="${num(rate.monthly_days)}" required></label>
        <label>This number applies from<input type="month" name="from" value="${rate.from_month.slice(0, 7)}" required></label>
        <label>Earned Leave days on each joining anniversary<input type="number" step="0.5" min="0" name="el" value="${num(type('EL').yearly_days)}" required></label></div>
        <label class="check"><input type="checkbox" name="slCarry" ${type('SL').carry_forward ? 'checked' : ''}>Unused Sick Leave carries forward after 31 December</label>
        <label class="check"><input type="checkbox" name="elCarry" ${type('EL').carry_forward ? 'checked' : ''}>Unused Earned Leave carries forward to the next year</label>
        <p class="small muted">Sick Leave so far: ${rates.map((r, i) => `${num(r.monthly_days)} a month ${i ? `from ${monthName(r.from_month)}` : 'at first'}`).join(', ')}. To correct one person's balance, open them in Staff.</p>
        <button class="btn main">Save leave</button></form>
      <section class="card stack"><h2>Holidays</h2><form class="fields" data-form="holiday"><label>Date<input type="date" name="day" required></label>
        <label>Name<input name="name" maxlength="80" required></label><button class="btn main">Add holiday</button></form>
        ${holidays.map(h => html`<div class="row"><span class="grow">${h.name}</span><span class="muted">${date(h.day, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        <button class="btn" data-do="removeHoliday" data-id="${h.day}" aria-label="Remove ${h.name}">Remove</button></div>`)}</section>`;
  },
};

// ---------- Shared pieces ----------
const LEAVE_NAMES = [['SL', 'Sick Leave'], ['EL', 'Earned Leave'], ['LWP', 'Unpaid Leave']], leaveName = c => LEAVE_NAMES.find(n => n[0] === c)?.[1] ?? c;
let history = []; // the rows shown on the Leave history page
const COLS = [['Present', s => s.P], ['Half day', s => s.HD], ['Absent', s => s.A], ['Leave', s => s.L], ['Late', s => s.late], ['No clock-out', s => s.MP], ['Holiday', s => s.H], ['W/O', s => s.WO], ['Hours', s => s.hours.toFixed(1)]];
function summarise(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.employee_id)) by.set(r.employee_id, { id: r.employee_id, code: r.emp_code, name: r.name, department: r.department, P: 0, HD: 0, A: 0, L: 0, MP: 0, H: 0, WO: 0, late: 0, hours: 0 });
    const s = by.get(r.employee_id);
    if (r.status === 'HL') { s.L += .5; s.P += .5; } else if (r.status === 'HA') { s.L += .5; s.A += .5; } else if (r.status in s) s[r.status]++;
    if (r.late) s.late++;
    s.hours += num(r.hours ?? 0);
  }
  return [...by.values()];
}
const tiles = rows => { const s = summarise(rows)[0]; return s ? html`<div class="stats">${COLS.slice(0, 6).map(c => html`<div><b>${c[1](s)}</b><span>${c[0]}</span></div>`)}</div>` : ''; };
const balanceTiles = b => html`<div class="stats">${b.filter(x => x.has_balance).map(x => html`<div><b>${num(x.allowed) - num(x.used)}</b><span>${x.name}${num(x.pending) ? ` (${num(x.pending)} waiting)` : ''}</span></div>`)}</div>`;
const leaveTag = r => html`<span class="tag ${{ approved: 'good', rejected: 'bad', pending: 'warn' }[r.status] ?? 'muted'}">${r.status[0].toUpperCase() + r.status.slice(1)}</span>`;
const monthPicker = () => html`<label>Month<input type="month" data-change="month" value="${month}" max="${today().slice(0, 7)}"></label>`;
const weekdays = (v, blank) => html`${blank ? html`<option value="">${blank}</option>` : ''}${DAYS.map((d, i) => html`<option value="${i}" ${v === i ? 'selected' : ''}>${d}</option>`)}`;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const offText = p => `every ${DAYS[p.week_off ?? settings.week_off]}${p.extra_off_day == null ? '' : `, and ${p.extra_off_weeks.map(w => ['1st', '2nd', '3rd', '4th', '5th'][w - 1]).join(' and ')} ${DAYS[p.extra_off_day]}`}`;
const seen = new Map(); // rows shown on screen, so the details dialog need not fetch again
function dayRow(r, title) {
  const key = r.employee_id + r.day; seen.set(key, r);
  const came = !r.in_at || r.status === 'T' || r.outside.some(o => o.kind === 'in' && o.status === 'pending') ? '' : r.late ? 'late' : 'ontime';
  return html`<li class="row ${came} ${r.outside.length ? 'ask' : ''}"><div class="grow"><b>${title}</b><p class="small muted">${r.in_at ? html`<span class="in">${time(r.in_at)}</span>${` to ${time(r.out_at)}${r.hours ? `, ${num(r.hours).toFixed(1)} h` : ''}`}` : ''}${r.edited ? ' Corrected by HR' : ''}</p>${outsideLines(r)}</div>${tag(r)}
    ${r.in_at || isHr() ? html`<button class="btn" data-do="day" data-key="${key}">Details</button>` : ''}</li>`;
}
const place = (la, ln, acc) => la == null ? 'No location' : html`<a href="https://maps.google.com/?q=${la},${ln}" target="_blank" rel="noreferrer">Open map</a> (within ${Math.round(acc ?? 0)} m)`;

async function jpeg(source, w, h, max, quality) {
  const k = Math.min(1, max / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return new Promise(done => c.toBlob(done, 'image/jpeg', quality));
}

async function loadExcel() {
  if (!window.XLSX) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = './vendor/xlsx.js'; s.onload = ok; s.onerror = () => no(new Error('Could not load the Excel tool')); document.head.append(s); });
  return window.XLSX;
}
async function saveSheet(file, name, data) {
  const X = await wait(loadExcel()), book = X.utils.book_new(), sheet = X.utils.aoa_to_sheet(data);
  sheet['!cols'] = data[0].map((_, i) => ({ wch: Math.max(...data.map(r => String(r[i] ?? '').length)) + 2 }));
  X.utils.book_append_sheet(book, sheet, name); X.writeFile(book, file);
}

async function excel() {
  const rows = await report(month + '-01', monthEnd(month)), sums = summarise(rows);
  const X = await wait(loadExcel()), book = X.utils.book_new();
  const add = (name, data, widths) => { const s = X.utils.aoa_to_sheet(data); s['!cols'] = widths.map(wch => ({ wch })); X.utils.book_append_sheet(book, s, name); };
  const days = Array.from({ length: +monthEnd(month).slice(8) }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
  const at = new Map(rows.map(r => [r.employee_id + r.day, r]));
  add('Summary', [['Code', 'Name', 'Department', ...COLS.map(c => c[0])], ...sums.map(s => [s.code, s.name, s.department, ...COLS.map(c => +c[1](s))])], [10, 24, 16, ...COLS.map(() => 12)]);
  add('Register', [['Code', 'Name', ...days.map(d => +d.slice(8))], ...sums.map(s => [s.code, s.name, ...days.map(d => { const r = at.get(s.id + d); return r ? (r.status === 'WO' ? 'W/O' : r.status) + (r.late ? ' late' : '') : ''; })]),
    [], ['Key', Object.entries(STATUS).filter(([k]) => k && k !== 'T').map(([k, v]) => `${k === 'WO' ? 'W/O' : k} = ${k === 'WO' ? 'Week off' : v[0]}`).join(', ')]], [10, 24, ...days.map(() => 7)]);
  add('Daily log', [['Date', 'Code', 'Name', 'Status', 'Late', 'In', 'Out', 'Hours', 'Leave', 'HR note', 'Outside office'], ...rows.filter(r => r.day <= today()).map(r =>
    [r.day, r.emp_code, r.name, STATUS[r.status][0], r.late ? 'Yes' : '', time24(r.in_at), time24(r.out_at), r.hours == null ? '' : num(r.hours), r.leave_code ?? '', r.note ?? '', r.outside.map(o => `${o.kind === 'in' ? 'In' : 'Out'} ${time24(o.at)}, ${WAITING[o.status][0]}: ${o.note}`).join('; ')])], [12, 10, 24, 16, 7, 8, 8, 8, 8, 30, 50]);
  X.writeFile(book, `Attendance-${month}.xlsx`);
}

let plan = new Map(); // the month shown on the Off days page

// ---------- Punch ----------
let stream;
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; }
dialog.addEventListener('close', stopCamera);
// Metres from the office, or null when HR has not set a location and clock-in works anywhere. The server checks this again.
function away({ latitude, longitude }) {
  if (settings.office_lat == null) return null;
  const r = Math.PI / 180, h = Math.sin((latitude - settings.office_lat) * r / 2) ** 2
    + Math.cos(settings.office_lat * r) * Math.cos(latitude * r) * Math.sin((longitude - settings.office_lng) * r / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const metres = m => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`;
// The first reading is often rough, so keep listening for up to 20 seconds until one is near the office or precise.
const locate = () => new Promise((ok, no) => {
  let best;
  const finish = e => {
    clearTimeout(timer); navigator.geolocation.clearWatch(id);
    if (best && e?.code !== 1) return ok(best);
    no(new Error(e?.code === 1 ? 'Location is blocked. Allow location for this app in your phone settings, then try again.' : 'Could not find your location. Turn on GPS, move near a window and try again.'));
  };
  const timer = setTimeout(finish, 20000);
  const id = navigator.geolocation.watchPosition(({ coords }) => {
    const near = away(coords) <= settings.office_radius; // also true when there is no office location
    if (near || !best || coords.accuracy < best.accuracy) best = coords;
    if (near || best.accuracy <= 25) finish();
  }, finish, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});

let punchAt; // the location found for the clock-in on screen
async function punchDialog(kind) {
  if (!me.consent_at) {
    return open(html`<div class="stack"><h1>Before your first punch</h1>
      <p>Each time you clock in or out, this app records the time and your location at that moment. ${settings.office_lat == null ? 'It also takes one selfie.' : 'At the office no selfie is taken.'} It does not track you in between.${settings.office_lat == null ? '' : ` Clocking in and out works within ${settings.office_radius} m of the office.${canWorkOutside(me) ? ' Farther away, you must take a selfie and write a remark, and your manager approves it.' : ''}`}</p>
      <p>Your manager and HR can see these. Selfies are deleted after ${settings.selfie_days} days. The attendance times are kept as work records.</p>
      <div class="row">${closeBtn}<button class="btn main" data-do="accept" data-kind="${kind}">I understand and agree</button></div></div>`);
  }
  const verb = kind === 'in' ? 'clock in' : 'clock out';
  open(html`<div class="stack"><h1>${kind === 'in' ? 'Clock in' : 'Clock out'}</h1><p id="gps" class="small muted" aria-live="polite">Finding your location…</p>
    <div class="row">${closeBtn}<button class="btn gold grow" id="snap" data-do="snap" data-kind="${kind}" disabled>${kind === 'in' ? 'Clock in' : 'Clock out'}</button></div></div>`);
  const gps = $('#gps'), button = $('#snap');
  try {
    const pos = await locate();
    if (!gps.isConnected || !dialog.open) return;
    const outside = away(pos) > settings.office_radius;
    if (outside && !canWorkOutside(me)) throw new Error(`You are about ${metres(away(pos))} from the office. Clock in and out within ${settings.office_radius} m of it.${pos.accuracy > settings.office_radius ? ` Your location is only accurate to ${metres(pos.accuracy)}, so turn on GPS and precise location, move near a window and try again.` : ''}`);
    punchAt = pos;
    if (outside || settings.office_lat == null) { // at the office no selfie is taken; the server has the same rule
      gps.textContent = 'Opening the camera…';
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera. Use Chrome on Android or Safari on iPhone.');
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } }, audio: false })
        .catch(e => { throw new Error(e.name === 'NotAllowedError' ? 'Camera is blocked. Allow camera for this app in your phone settings, then try again.' : 'Could not open the camera. Close other apps using it and try again.'); });
      if (!gps.isConnected || !dialog.open) { s.getTracks().forEach(t => t.stop()); return; }
      gps.insertAdjacentHTML('beforebegin', '<video autoplay playsinline muted></video>');
      stream = s; dialog.querySelector('video').srcObject = s;
      button.textContent = `Take selfie and ${outside ? 'send for approval' : verb}`;
    }
    gps.textContent = outside ? `You are about ${metres(away(pos))} from the office, so your manager must approve this.` : settings.office_lat == null ? `Location found, accurate to ${Math.round(pos.accuracy)} m.` : 'You are at the office.';
    if (outside) gps.insertAdjacentHTML('afterend', html`<label>Remark: why are you ${kind === 'in' ? 'clocking in' : 'clocking out'} outside the office?<textarea id="remark" rows="2" maxlength="300" placeholder="For example: site visit with a client, project name"></textarea></label>`);
    button.disabled = false;
  } catch (e) {
    if (gps.isConnected) { stopCamera(); gps.className = 'bad'; gps.textContent = e.message; button.dataset.do = 'punch'; button.textContent = 'Try again'; button.disabled = false; }
  }
}

// ---------- Staff ----------
const KINDS = ['PAN', 'Aadhaar', 'Bank proof', 'Education proof', ...Object.values(LETTERS), 'Other'];
// ---------- Employee wall: what everyone may see of a colleague ----------
let wall = [];
const pics = new Map(); // photo links last an hour; reusing them saves downloading the photos again
async function wallPhotos() {
  const need = wall.map(p => p.photo_path).filter(x => x && !(pics.get(x)?.until > Date.now()));
  if (!need.length) return;
  const urls = await api.fileUrls('photos', need).catch(() => ({})); // the wall still works without photos
  for (const [path, url] of Object.entries(urls)) pics.set(path, { url, until: Date.now() + 50 * 60e3 });
}
const face = (p, big) => {
  const url = pics.get(p.photo_path)?.url, letters = p.name.trim().split(/\s+/).map(w => w[0]);
  return url ? html`<img class="face ${big ? 'big' : ''}" src="${url}" alt="${big ? `Photo of ${p.name}` : ''}">` : html`<span class="face ${big ? 'big' : ''}" aria-hidden="true">${(letters[0] + (letters.length > 1 ? letters.at(-1) : '')).toUpperCase()}</span>`;
};
function wallCards(search) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = wall.filter(p => { const all = [p.name, p.designation, p.department].join(' ').toLowerCase(); return words.every(w => all.includes(w)); });
  if (!found.length) return html`<p class="muted">No employee matches "${search.trim()}".</p>`;
  return html`<ul class="wall">${found.map(p => { const n = journey(p.joining_date, null, today()).done.length;
    return html`<li><button data-do="wallPerson" data-id="${p.id}">${face(p)}<b>${p.name}</b><span class="small muted">${p.designation}</span>${n ? html`<span class="years">★ ${n} year${n > 1 ? 's' : ''}</span>` : ''}</button></li>`; })}</ul>`;
}

let invites = [];
// People who do not clock in are left out here, and invited one at a time from their own page.
// HR staff and admins can only be invited by an admin. The server has the same rule.
// Someone whose invitation still works is left out too, because a new one would stop the link they already have.
const canInvite = () => people.filter(p => !['sent', 'sending'].includes(inviteState(p.id)?.[2]) && p.active && !p.user_id && !p.office_account && !p.no_attendance && (me.role === 'admin' || !['admin', 'hr'].includes(p.role)));
function inviteState(id) {
  const i = invites.find(x => x.employee_id === id), short = t => date(localDay(t), { day: 'numeric', month: 'short' });
  if (!i) return null;
  if (new Date(i.expires_at) < new Date()) return ['Invitation expired', `The invitation expired on ${short(i.expires_at)}. Send a new one.`];
  if (i.sent_at) return [`Invited ${short(i.sent_at)}`, `Invitation emailed on ${short(i.sent_at)}. The link works until ${short(i.expires_at)}.`, 'sent'];
  return Date.now() - new Date(i.made_at) > 20 * 60000 ? ['Invitation not sent', 'The invitation email did not go out. Send it again. If this repeats, check the email key in Settings.'] : ['Sending invitation', 'The invitation email goes out within about 5 minutes.', 'sending'];
}
async function inviteDialog(list) {
  open(html`<form class="stack" data-form="invite" data-ids="${list.map(p => p.id).join()}"><h1>Send ${list.length > 1 ? `${list.length} invitations` : 'invitation'}</h1>
    <p>Each person gets an email with a private link to choose their own password, and steps to add the portal to the home screen. The link works once, for 7 days.</p>
    <ul class="list">${list.map(p => html`<li><b>${p.name}</b><br><span class="small muted">${p.email}</span></li>`)}</ul>
    <p>Check that each email address is right: whoever opens the link gets that person's login.</p>
    <div class="row">${closeBtn}<button class="btn main">Send</button></div></form>`);
}

// Everyone in a short list, or the journey of each person who matches the search.
function staffList(search) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean), sorted = people.toSorted((a, b) => b.active - a.active || a.name.localeCompare(b.name));
  const found = sorted.filter(p => { const all = [p.name, p.emp_code, p.designation, p.department].join(' ').toLowerCase(); return words.every(w => all.includes(w)); });
  const status = p => p.office_account && p.active && p.user_id ? html`<span class="tag muted">Office account</span>` : !p.active ? html`<span class="tag muted">Inactive</span>` : !p.user_id ? html`<span class="tag warn">${inviteState(p.id)?.[0] ?? 'No login yet'}</span>` : '';
  const open = p => html`<button class="btn" data-do="viewStaff" data-id="${p.id}">Open</button>`;
  if (!found.length) return html`<p class="muted">No employee matches "${search.trim()}".</p>`;
  if (words.length) return found.map(p => html`<section class="card stack"><div class="row"><div class="grow"><h2>${p.name}</h2><p class="muted">${p.designation || 'No designation yet'}</p></div>${status(p)}${open(p)}</div>${p.office_account ? html`<p class="small muted">Office account, not a person.</p>` : journeyView(p)}</section>`).join('');
  return html`<ul class="list">${sorted.map(p => html`<li class="row"><div class="grow"><b>${p.name}</b> <span class="muted small">${p.emp_code}</span>
        <p class="small muted">${[p.designation, p.department].filter(Boolean).join(', ')}</p></div>${status(p)}${open(p)}</li>`)}</ul>`;
}
function journeyView(p) {
  const { done, next, gone } = journey(p.joining_date, p.exit_date, today()), full = d => date(d, { day: 'numeric', month: 'long', year: 'numeric' }), years = n => `${n} year${n > 1 ? 's' : ''}`;
  const step = (kind, title, day) => html`<li class="${kind}"><b>${title}</b><span>${full(day)}</span></li>`;
  return html`<ol class="journey">${step('', p.joining_date > today() ? 'Joining date' : `Joined ${settings.company_name}`, p.joining_date)}${done.map(m => step('done', `${years(m.years)} completed`, m.day))}${gone ? step('', 'Last working day', p.exit_date) : ''}${next ? step('next', `Next: ${years(next.years)}`, next.day) : ''}</ol>`;
}

async function staffDialog(id) {
  const p = people.find(x => x.id === id), asOn = leaveDay ?? today();
  const [docs, balance, photo] = await Promise.all([api.list('documents', 'created_at'), api.rpc('leave_balance', { p_employee: id, p_day: asOn }),
    p.photo_path ? api.fileUrl('photos', p.photo_path).catch(() => null) : null]);
  const locked = me.role !== 'admin' && (p.role === 'admin' || (p.role === 'hr' && p.id !== me.id));
  open(html`<div class="stack"><div class="row">${photo ? html`<img class="photo" src="${photo}" alt="Photo of ${p.name}">` : ''}<div class="grow"><h1>${p.name}</h1>
      <p class="muted">${p.emp_code}. ${p.designation ?? ''}</p><p class="small">${p.email}<br>${p.mobile ?? ''}</p>
      <p class="small muted">Joined ${date(p.joining_date, { day: 'numeric', month: 'short', year: 'numeric' })}. Reports to ${p.manager_id ? nameOf(p.manager_id) : 'no one'}.</p><p class="small muted">Week off: ${offText(p)}${p.no_attendance ? '. Does not clock in' : canWorkOutside(p) ? '. Sales: can clock in outside the office with the manager\'s approval' : ''}</p></div></div>
    <div class="row"><button class="btn" data-do="editStaff" data-id="${id}">Edit details</button>${p.office_account ? '' : html`<button class="btn" data-do="salary" data-id="${id}">Salary</button>`}${editPay(id) && !p.office_account ? html`<button class="btn" data-do="letters" data-id="${id}">Letters</button>` : ''}
      ${p.active && !locked && !p.user_id ? html`<button class="btn main" data-do="inviteOne" data-id="${id}">Send invitation</button>` : ''}${p.active && !locked && id !== me.id ? html`<button class="btn" data-do="staffLogin" data-id="${id}">${p.user_id ? 'Reset password' : 'Create login'}</button>` : ''}
      <label class="btn">${photo ? 'Change photo' : 'Add photo'} (up to 1 MB)<input type="file" accept="image/*" hidden data-change="photo" data-id="${id}"></label></div>
    ${!p.user_id && inviteState(id) ? html`<p>${inviteState(id)[1]}</p>` : ''}
    ${p.office_account ? html`<p><b>Office account.</b> It is left out of the Wall, attendance, leave and payroll.</p>` : html`<section class="stack"><h2>Journey</h2>${journeyView(p)}</section>`}
    <section class="stack"><h2>Documents and letters (HR only)</h2>${docs.filter(d => d.employee_id === id).map(d => html`<div class="row"><span class="grow">${d.kind}</span>
        <button class="btn" data-do="openDoc" data-path="${d.path}">Open</button><button class="btn danger" data-do="deleteDoc" data-id="${d.id}" data-path="${d.path}" data-emp="${id}" data-kind="${d.kind}">Delete</button></div>`)}
      <form class="fields" data-form="doc" data-id="${id}"><label>Type<select name="kind">${KINDS.map(k => html`<option>${k}</option>`)}</select></label>
        <label>File (PDF or photo, up to 5 MB)<input type="file" name="file" accept="application/pdf,image/jpeg,image/png" required></label><button class="btn">Upload</button></form></section>
    ${!p.office_account && (id !== me.id || me.role === 'admin') ? html`<form class="stack" data-form="leaveBalance" data-id="${id}"><h2>Leave balance</h2><div class="fields"><label>Balance on<input type="date" name="day" max="${today()}" value="${asOn}" data-change="leaveDay" data-id="${id}" required></label>${balance.filter(b => b.has_balance).map(b =>
      html`<label>${b.name} left (days)<input type="number" step="0.5" min="0" name="${b.code}" value="${num(b.allowed) - num(b.used)}" data-was="${num(b.allowed) - num(b.used)}" required></label>`)}
      <label>Reason for the correction<input name="note" maxlength="200" required></label></div><p class="small muted">This is worked out from leave earned and approved leave. Change it only to correct it, for example for leave taken before this app.</p><button class="btn">Correct balance</button></form>` : ''}
    ${closeBtn}</div>`);
}

function staffForm(id) {
  const p = people.find(x => x.id === id) ?? { role: 'employee', active: true, joining_date: today() };
  const roles = me.role === 'admin' || ['admin', 'hr'].includes(p.role) ? ['employee', 'manager', 'hr', 'admin'] : ['employee', 'manager'];
  open(html`<form class="stack" data-form="staff" data-id="${id ?? ''}"><h1>${id ? 'Edit details' : 'Add employee'}</h1><div class="fields">
    <label>Full name<input name="name" value="${p.name}" required></label><label>Employee code<input name="emp_code" value="${p.emp_code}" required></label>
    <label>Email (used to sign in)<input type="email" name="email" value="${p.email}" ${p.user_id ? 'readonly' : ''} required></label><label>Mobile<input type="tel" name="mobile" value="${p.mobile}"></label>
    <label>Designation<input name="designation" value="${p.designation}"></label><label>Department<input name="department" value="${p.department}"></label>
    <label>Joining date<input type="date" name="joining_date" value="${p.joining_date}" required></label>
    <label>Reports to<select name="manager_id"><option value="">No one</option>${people.filter(x => x.active && x.id !== id).map(x => html`<option value="${x.id}" ${x.id === p.manager_id ? 'selected' : ''}>${x.name}</option>`)}</select></label>
    <label>Weekly off<select name="week_off">${weekdays(p.week_off, 'Same as company')}</select></label>
    <label>Extra day off<select name="extra_off_day">${weekdays(p.extra_off_day, 'None')}</select></label>
    <fieldset><legend>Extra day off applies to</legend>${['1st', '2nd', '3rd', '4th', '5th'].map((t, i) => html`<label class="check"><input type="checkbox" name="extra_week" value="${i + 1}" ${p.extra_off_weeks?.includes(i + 1) ? 'checked' : ''}>${t}</label>`)}</fieldset>
    <label>Access<select name="role">${roles.map(r => html`<option value="${r}" ${r === p.role ? 'selected' : ''}>${{ employee: 'Employee', manager: 'Manager', hr: 'HR', admin: 'Admin' }[r]}</option>`)}</select></label>
    ${id ? html`<label>Last working day<input type="date" name="exit_date" value="${p.exit_date}"></label>` : ''}</div>
    ${id && id !== me.id ? html`<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}>Can use the app (untick when someone leaves)</label>` : ''}
    <label class="check"><input type="checkbox" name="office_account" ${p.office_account ? 'checked' : ''}>Office account, not a person (left out of the Wall, attendance, leave and payroll)</label>
    <label class="check"><input type="checkbox" name="no_attendance" ${p.no_attendance ? 'checked' : ''}>Does not clock in (never marked absent, paid in full)</label>
    <div class="row">${closeBtn}<button class="btn main">Save</button></div></form>`);
}

// ---------- Pay ----------
// LSR's salary structure: 50% basic, 33% other allowance, and HRA is whatever is left (17%). No PF, ESI or LWF.
const split = total => { const basic = Math.round(total * .5), other = Math.round(total * .33); return { basic, hra: total - basic - other, other }; };
const splitText = total => { if (!(total > 0)) return 'Basic 50%, HRA 17%, Other Allowance 33%.'; const s = split(total); return `Basic ${rs(s.basic)}, HRA ${rs(s.hra)}, Other Allowance ${rs(s.other)}.`; };
const dayAfter = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const dayList = list => list.map(c => `${date(c.day, { day: 'numeric', month: 'short' })}${num(c.cut) < 1 ? ' (half)' : ''}`).join(', ');
// Days that will be cut from the salary, while there is still time to apply for leave.
function missedNote(missed) {
  const first = today().slice(0, 8) + '01', part = (list, until) => list.length ? html`<p>${dayList(list)}. Apply by <b>${date(until, { day: 'numeric', month: 'long' })}</b>, or this is cut from your salary.</p>` : '';
  return missed.length ? html`<section class="card stack"><h2>Days without leave</h2>${part(missed.filter(d => d.day < first), first)}${part(missed.filter(d => d.day >= first), dayAfter(monthEnd(first.slice(0, 7)), 1))}
    <a class="btn" href="#leave">Apply for leave</a></section>` : '';
}
const slips = new Map(); // slips shown on screen
const localDay = t => t ? new Date(t).toLocaleDateString('en-CA', { timeZone: tz() }) : '';
const canShare = () => navigator.canShare?.({ files: [new File([''], 'a.pdf', { type: 'application/pdf' })] });
const shareFile = f => navigator.share({ files: [f] }).catch(e => { if (e.name !== 'AbortError') throw e; });
function saveFile(f) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const slipFile = s => new File([payslipPdf(s, settings, monthName(s.month))], `Salary-slip-${s.month.slice(0, 7)}-${s.name.replace(/[^\w]+/g, '-')}.pdf`, { type: 'application/pdf' });
const editPay = id => isHr() && (me.role === 'admin' || (id !== me.id && people.find(p => p.id === id)?.role !== 'admin'));
function slipDialog(s) {
  const rows = list => list.map(([k, v]) => html`<tr><td>${k}</td><td class="n">${rs(v)}</td></tr>`);
  const items = [...s.additions, ...s.deductions.map(i => ({ ...i, amount: -i.amount }))], edit = !s.finalised_at && editPay(s.employee_id), e = earnings(s), c = cuts(s);
  open(html`<div class="stack"><div><h1>${s.name}</h1><p class="muted">${monthName(s.month)}${s.finalised_at ? '' : ' (draft)'}</p></div>
    <p>${num(s.paid_days)} of ${s.days} days paid${num(s.unpaid_days) ? `, ${num(s.unpaid_days)} unpaid` : ''}. Full monthly salary ${rs(s.monthly)}.</p>
    ${s.cut_days.length ? html`<p>Days cut: ${[...new Set(s.cut_days.map(c => c.why))].map(w => `${w}: ${dayList(s.cut_days.filter(c => c.why === w))}`).join('. ')}.</p>` : ''}
    <div class="scroll"><table><tbody>${rows(e)}<tr><th>Total earnings</th><th class="n">${rs(num(s.net) + num(s.total_deductions))}</th></tr>${rows(c)}<tr><th>Total deductions</th><th class="n">${rs(s.total_deductions)}</th></tr><tr><th>Net pay</th><th class="n">${rs(s.net)}</th></tr></tbody></table></div>
    <p>Joining Date: ${date(s.joining_date, { day: 'numeric', month: 'short', year: 'numeric' })}.</p>
    ${edit ? html`${items.map(i => html`<div class="row"><span class="grow">${i.label}: ${rs(i.amount)}</span><button class="btn" data-do="removeItem" data-id="${i.id}" data-key="${s.employee_id + s.month}">Remove</button></div>`)}
      <form class="stack" data-form="payItem" data-emp="${s.employee_id}" data-month="${s.month}"><h2>Add to this month only</h2><div class="fields"><label>Type<select name="sign"><option value="1">Addition (incentive, bonus)</option><option value="-1">Deduction (advance, loan)</option></select></label>
        <label>Name on the slip<input name="label" maxlength="40" required></label><label>Amount (₹)<input type="number" min="1" step="1" name="amount" required></label></div><button class="btn">Add</button></form>` : ''}
    <div class="row">${closeBtn}${isHr() ? html`<button class="btn" data-do="salary" data-id="${s.employee_id}">Salary and bank</button>` : ''}
      ${s.finalised_at ? html`${canShare() ? html`<button class="btn" data-do="shareSlip" data-key="${s.employee_id + s.month}">Share</button>` : ''}<button class="btn main" data-do="slipPdf" data-key="${s.employee_id + s.month}">Download PDF</button>` : ''}</div></div>`);
}
async function openSlip(emp, m) { // after a change: fetch the new figures
  for (const r of await api.rpc('payroll', { p_month: m })) slips.set(r.employee_id + r.month, r);
  slipDialog(slips.get(emp + m)); await render();
}
async function salaryDialog(id) {
  const [history, [bank = {}]] = await Promise.all([api.rpc('salary_history', { p_employee: id }), api.rpc('get_pay_details', { p_employee: id })]);
  const now = history[0], edit = editPay(id), p = people.find(x => x.id === id), total = h => num(h.basic) + num(h.hra) + num(h.conveyance) + num(h.other);
  open(html`<div class="stack"><div><h1>Salary: ${p.name}</h1><p class="muted">Only HR and Admin can see this.</p></div>
    ${history.map(h => html`<div class="row"><span class="grow"><b>${rs(total(h))}</b> a month from ${monthName(h.effective_from)}<br><span class="small muted">Basic ${rs(h.basic)}, HRA ${rs(h.hra)}, Other Allowance ${rs(h.other)}${num(h.tds) ? `. TDS ${rs(h.tds)}` : ''}</span></span>
      ${edit ? html`<button class="btn" data-do="removeSalary" data-id="${id}" data-from="${h.effective_from}">Remove</button>` : ''}</div>`)}
    ${edit ? html`<form class="stack" data-form="salary" data-id="${id}"><h2>${now ? 'Change salary' : 'Set salary'}</h2><div class="fields">
      <label>Applies from<input type="month" name="from" value="${now || p.joining_date > today() ? (now ? today() : p.joining_date).slice(0, 7) : [p.joining_date, settings.attendance_from].sort()[1].slice(0, 7)}" required></label>
      <label>Total salary a month (₹)<input type="number" min="1" step="1" name="total" data-input="total" value="${now ? total(now) : ''}" required></label>
      <label>TDS a month (₹)<input type="number" min="0" step="1" name="tds" value="${now ? num(now.tds) : 0}"></label></div>
      <p id="split" aria-live="polite">${splitText(now ? total(now) : 0)}</p>
      <p class="small muted">Leave TDS at 0 if none is due. For a raise, choose the month it starts and the older months stay as they were.</p><button class="btn main">Save salary</button></form>
    <form class="stack" data-form="payDetails" data-id="${id}"><h2>Bank details and PAN</h2><div class="fields">
      <label>Name on the account<input name="account_name" value="${bank.account_name}"></label><label>Account number<input name="account_number" inputmode="numeric" pattern="[0-9A-Za-z ]{6,24}" value="${bank.account_number}"></label>
      <label>IFSC (11 characters)<input name="ifsc" pattern="[A-Za-z]{4}0[A-Za-z0-9]{6}" value="${bank.ifsc}"></label><label>Bank name<input name="bank_name" value="${bank.bank_name}"></label>
      <label>PAN<input name="pan" pattern="[A-Za-z]{5}[0-9]{4}[A-Za-z]" value="${bank.pan}"></label></div><button class="btn">Save bank details</button></form>`
      : html`<p>${id === me.id ? 'Ask an admin to change your own pay.' : 'Only an admin can change this.'}</p>`}${closeBtn}</div>`);
}

// ---------- Letters ----------
let letter; // the letter being written: { id, kind, file }
async function letterForm(id, kind) {
  const p = people.find(x => x.id === id), s = settings, [salary] = await api.rpc('salary_history', { p_employee: id }), full = kind !== 'experience';
  const box = (name, label, value, more = 'required') => html`<label>${label}<input name="${name}" value="${value}" ${new Safe(more)}></label>`;
  letter = { id, kind };
  open(html`<form class="stack" data-form="letter"><div><h1>${LETTERS[kind]}</h1><p class="muted">For ${p.name}. You can edit the wording in the next step.</p></div><div class="fields">
    ${box('date', 'Letter date', today(), 'type="date" required')}${box('designation', 'Position', p.designation)}${box('department', 'Department', p.department, '')}${box('joining_date', 'Joining date', p.joining_date, 'type="date" required')}
    ${full ? html`${box('salary', 'Total salary a month (₹)', salary ? num(salary.basic) + num(salary.hra) + num(salary.conveyance) + num(salary.other) : '', 'type="number" min="1" step="1" required')}${box('work_place', 'Place of work', s.work_place)}${box('reports_to', 'Reports to', p.manager_id ? nameOf(p.manager_id) : '', '')}
      ${box('probation_months', 'Probation (months, 0 for none)', s.probation_months, 'type="number" min="0" max="24" required')}${box('notice_days', 'Notice period (days, 0 to leave out)', s.notice_days, 'type="number" min="0" max="180" required')}`
      : html`${box('exit_date', 'Last working day', p.exit_date, 'type="date" required')}<label>Write about them as<select name="address" required><option value="">Choose</option>${Object.entries(ADDRESS).map(([k, a]) => html`<option value="${k}">${a.label}</option>`)}</select></label>`}
    ${kind === 'offer' ? box('accept_by', 'Accept by', '', 'type="date" required') : ''}${full ? box('signatory_name', 'Signed by', s.signatory_name) : ''}${box('signatory_title', full ? 'Their title' : 'Signed as (title only)', s.signatory_title ?? (full ? '' : 'HR Manager'))}
    ${full ? '' : html`${box('contact_phone', 'Contact phone (optional)', '', 'type="tel" maxlength="20"')}${box('contact_email', 'Contact email (optional)', '', 'type="email"')}`}</div>
    <div class="row">${closeBtn}<button class="btn main">Write the letter</button></div></form>`);
}

async function leaveForm(who, day) {
  open(html`<form class="stack" data-form="leave" data-emp="${who}"><h1>${who ? `Add leave for ${nameOf(who)}` : 'Apply for leave'}</h1><div class="fields">
    <label>Type<select name="code">${leaveTypes.map(t => html`<option value="${t.code}">${t.name}</option>`)}</select></label>
    <label>From<input type="date" name="from" value="${day}" required></label><label>To<input type="date" name="to" value="${day}" required></label></div>
    <label class="check"><input type="checkbox" name="half">Half day only</label><label>Reason<textarea name="reason" rows="2" maxlength="500" required></textarea></label>
    <p class="small muted">Week offs and holidays inside these dates are not counted.${who ? ' This leave is approved at once.' : ''}</p>
    <div class="row">${closeBtn}<button class="btn main">${who ? 'Add leave' : 'Send request'}</button></div></form>`);
}

// ---------- Actions ----------
let installPrompt;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const refreshPeople = async () => { people = await api.list('employees', 'name'); me = people.find(p => p.id === me.id); };

const actions = {
  close: () => dialog.close(),
  approvals: () => { teamTab = 'approvals'; if (location.hash === '#team') return render(); location.hash = 'team'; },
  tab: b => { teamTab = b.tab; return render(); },
  punch: b => punchDialog(b.kind),
  async accept(b) { await api.rpc('accept_notice', {}); await refreshPeople(); await punchDialog(b.kind); },
  async snap(b) {
    const v = dialog.querySelector('video'); // only there when a selfie is needed
    if (v && !v.videoWidth) throw new Error('The camera is still starting. Try again in a second.');
    const remark = $('#remark'), note = remark?.value.trim() ?? null;
    if (remark && note.length < 3) { remark.focus(); throw new Error('Please write a remark for your manager'); }
    const { latitude, longitude, accuracy } = punchAt, path = v ? `${me.id}/${today().slice(0, 7)}/${crypto.randomUUID()}.jpg` : null;
    if (v) await api.upload('selfies', path, await jpeg(v, v.videoWidth, v.videoHeight, 480, .6));
    await api.rpc('punch', { p_lat: latitude, p_lng: longitude, p_accuracy: accuracy, p_selfie: path, p_note: note });
    dialog.close(); toast((b.kind === 'in' ? 'Clocked in' : 'Clocked out') + (remark ? '. Sent to your manager for approval' : '')); await render();
  },
  async day(b) {
    const r = seen.get(b.key);
    const pic = p => p ? api.fileUrl('selfies', p).catch(() => null) : null;
    const [i, o] = await Promise.all([pic(r.in_selfie), pic(r.out_selfie)]);
    const side = (t, at, img, loc) => html`<div class="stack grow"><h2>${t}: ${time(at)}</h2>${img ? html`<img class="photo" src="${img}" alt="${t} selfie">` : html`<p class="small muted">No selfie. It is not needed at the office.</p>`}<p class="small">${loc}</p></div>`;
    open(html`<div class="stack"><div><h1>${r.name}</h1><p class="muted">${date(r.day)}</p></div>${tag(r)}
      ${r.in_at ? html`<div class="row">${side('In', r.in_at, i, place(r.in_lat, r.in_lng, r.in_accuracy))}${r.out_at ? side('Out', r.out_at, o, place(r.out_lat, r.out_lng, r.out_accuracy)) : ''}</div>` : ''}
      ${outsideLines(r)}${r.note ? html`<p class="small">HR note: ${r.note}</p>` : ''}
      ${isHr() && (r.employee_id !== me.id || me.role === 'admin') ? html`<form class="stack" data-form="correct" data-emp="${r.employee_id}" data-day="${r.day}"><h2>Correct this day</h2><div class="fields">
        <label>In<input type="time" name="in" value="${time24(r.in_at)}" required></label><label>Out<input type="time" name="out" value="${time24(r.out_at)}"></label>
        <label>Reason<input name="note" value="${r.note}" required></label></div><button class="btn">Save correction</button></form>` : ''}${closeBtn}</div>`);
  },
  async person(b) {
    const rows = (await report(month + '-01', monthEnd(month))).filter(r => r.employee_id === b.id && r.day <= today());
    open(html`<div class="stack"><h1>${nameOf(b.id)}</h1>${tiles(rows)}<ul class="list">${rows.map(r => dayRow(r, date(r.day)))}</ul>${closeBtn}</div>`);
  },
  excel,
  applyLeave: () => leaveForm('', today()),
  async cancelLeave(b) { if (!confirm('Cancel this leave?')) return; await api.rpc('cancel_leave', { p_id: b.id }); dialog.close(); toast('Leave cancelled'); await render(); },
  async selfie(b) { const url = await api.fileUrl('selfies', b.path); open(html`<div class="stack"><h1>${b.name}</h1><img class="selfie" src="${url}" alt="Selfie of ${b.name}">${closeBtn}</div>`); },
  async decideOutside(b) {
    const note = b.yes ? '' : prompt('Reason for rejecting (the employee will see this)');
    if (note === null) return;
    if (!b.yes && !note.trim()) throw new Error('Please write a reason');
    await api.rpc('decide_outside', { p_id: b.id, p_approve: !!b.yes, p_note: note }); toast(b.yes ? 'Approved' : 'Rejected and removed from attendance'); await render();
  },
  async decide(b) {
    const note = b.yes ? '' : prompt('Reason for rejecting (the employee will see this)');
    if (note === null) return;
    await api.rpc('decide_leave', { p_id: b.id, p_approve: !!b.yes, p_note: note }); toast(b.yes ? 'Leave approved' : 'Leave rejected'); await render();
  },
  planDay(b) {
    const d = plan.get(b.day), who = planWho ? nameOf(planWho) : 'everyone';
    const now = { WO: 'W/O', H: `Holiday (${d.holiday})`, W: 'Working day' }[d.kind];
    open(html`<div class="stack"><div><h1>${date(d.day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h1><p class="muted">For ${who}. Now: ${now}${d.leave_id ? `, on leave (${d.leave_code})` : ''}.</p></div>
      ${d.kind !== 'WO' ? html`<button class="btn main" data-do="setDay" data-day="${d.day}" data-off="1">Make it a W/O</button>` : ''}
      ${d.kind !== 'W' ? html`<button class="btn main" data-do="setDay" data-day="${d.day}" data-off="0">Make it a working day</button>` : ''}
      ${d.changed ? html`<button class="btn" data-do="setDay" data-day="${d.day}" data-off="">Undo the change</button>` : ''}
      ${planWho && d.kind === 'W' && !d.leave_id ? html`<button class="btn" data-do="addLeave" data-day="${d.day}">Add leave</button>` : ''}
      ${d.leave_id ? html`<button class="btn danger" data-do="cancelLeave" data-id="${d.leave_id}">Cancel this leave</button>` : ''}
      ${closeBtn}</div>`);
  },
  async setDay(b) {
    await api.rpc('set_day', { p_employee: planWho || null, p_day: b.day, p_off: b.off === '' ? null : b.off === '1' });
    dialog.close(); toast('Off days updated'); await render();
  },
  addLeave: b => leaveForm(planWho, b.day ?? (planMonth === today().slice(0, 7) ? today() : planMonth + '-01')),
  viewStaff: b => { leaveDay = undefined; return staffDialog(b.id); },
  editStaff: b => staffForm(b.id),
  inviteAll: () => inviteDialog(canInvite()),
  inviteOne: b => inviteDialog([people.find(p => p.id === b.id)]),
  leaveJoin: () => { window.history.replaceState(null, '', '#home'); location.reload(); },
  async staffLogin(b) {
    const p = people.find(x => x.id === b.id);
    if (p.user_id && !confirm(`Reset the password for ${p.name}? The old one stops working.`)) return;
    const r = await api.staffLogin(b.id); await refreshPeople();
    open(html`<div class="stack"><h1>Login for ${p.name}</h1><p>Give these to them privately. The password is shown only once, and they must change it when they sign in.</p>
      <p>Email: <code>${r.email}</code></p><p>Password: <code>${r.password}</code></p>${closeBtn}</div>`);
    await render();
  },
  async openDoc(b) {
    const tab = window.open('', '_blank'); // opened first, or phones block it as a pop-up
    try { const url = await api.fileUrl('documents', b.path); if (tab) { tab.opener = null; tab.location = url; } else location.href = url; } catch (e) { tab?.close(); throw e; }
  },
  async deleteDoc(b) {
    if (!confirm(`Permanently delete this ${b.kind}? It cannot be recovered.`)) return;
    await api.removeFiles('documents', [b.path]); await api.remove('documents', 'id', b.id); toast('Document deleted'); await staffDialog(b.emp);
  },
  wallPerson(b) {
    const p = wall.find(x => x.id === b.id);
    open(html`<div class="stack"><div class="row">${face(p, true)}<div class="grow"><h1>${p.name}</h1><p class="muted">${[p.designation, p.department].filter(Boolean).join(', ')}</p></div></div>
      <section class="stack"><h2>Contact</h2>${p.mobile ? html`<a class="btn" href="tel:${p.mobile.replace(/[^+\d]/g, '')}">Call ${p.mobile}</a>` : html`<p class="small muted">No phone number yet</p>`}<a class="btn" href="mailto:${p.email}">Email ${p.email}</a></section>
      <section class="stack"><h2>Journey</h2>${journeyView(p)}</section>${closeBtn}</div>`);
  },
  letters: b => open(html`<div class="stack"><div><h1>Letters: ${nameOf(b.id)}</h1><p class="muted">For someone new, add them in Staff first. They do not need a login for this.</p></div>
    ${Object.entries(LETTERS).map(([k, t]) => html`<button class="btn" data-do="newLetter" data-id="${b.id}" data-kind="${k}">${t}</button>`)}${closeBtn}</div>`),
  newLetter: b => letterForm(b.id, b.kind),
  saveLetter: () => saveFile(letter.file),
  shareLetter: () => shareFile(letter.file),
  historyExcel: () => saveSheet(`Leave-history-${histYear}${isHr() && !histWho ? '' : '-' + nameOf(isHr() ? histWho : me.id).replace(/[^\w]+/g, '-')}.xlsx`, 'Leave', [['Code', 'Name', 'Leave type', 'From', 'To', 'Days', 'Half day', 'Status', 'Reason', 'Decided by', 'Decided on', 'Note', 'Applied on'],
    ...history.map(r => [r.emp_code, r.name, leaveName(r.code), r.from_day, r.to_day, num(r.days), r.half_day ? 'Yes' : '', r.status, r.reason, r.decided_by_name, localDay(r.decided_at), r.decision_note, localDay(r.created_at)])]),
  slip: b => slipDialog(slips.get(b.key)),
  salary: b => salaryDialog(b.id),
  async removeSalary(b) {
    if (!confirm(`Remove the salary that starts in ${monthName(b.from)}? Finalised months do not change.`)) return;
    await api.rpc('remove_salary', { p_employee: b.id, p_from: b.from }); await render(); await salaryDialog(b.id);
  },
  async removeItem(b) { await api.rpc('remove_pay_item', { p_id: b.id }); await openSlip(b.key.slice(0, -10), b.key.slice(-10)); },
  slipPdf: b => saveFile(slipFile(slips.get(b.key))),
  shareSlip: b => shareFile(slipFile(slips.get(b.key))),
  async finalise() {
    const rows = await api.rpc('payroll', { p_month: payMonth + '-01' }), open = rows.filter(r => r.no_clock_out).length;
    if (!confirm(`Finalise ${monthName(payMonth)} for ${rows.length} employee(s), ${rs(rows.reduce((t, r) => t + num(r.net), 0))} in total?${open ? ` ${open} of them have days without a clock-out, counted as worked.` : ''} They will be able to see their slips.`)) return;
    await api.rpc('finalise_payroll', { p_month: payMonth + '-01' }); toast('Payroll finalised'); await render();
  },
  async reopen() {
    if (!confirm(`Reopen ${monthName(payMonth)}? Employees will not see these slips until they are finalised again. After the 7th you must do that yourself. The figures will be worked out afresh.`)) return;
    await api.rpc('reopen_payroll', { p_month: payMonth + '-01' }); toast('Month reopened'); await render();
  },
  async bankExcel() {
    const rows = (await api.rpc('payroll', { p_month: payMonth + '-01' })).filter(r => num(r.net) > 0), ready = rows.filter(r => r.account_number && r.ifsc);
    if (!ready.length) throw new Error('Nobody in this month had both an account number and IFSC');
    await saveSheet(`Bank-transfer-${payMonth}.xlsx`, 'Transfer', [['Beneficiary name', 'Account number', 'IFSC', 'Amount', 'Bank', 'Remark'], ...ready.map(r => [r.account_name || r.name, r.account_number, r.ifsc, num(r.net), r.bank_name, `Salary ${monthName(payMonth)}`])]);
    const left = rows.filter(r => !ready.includes(r)).map(r => r.name);
    if (left.length) alert(`Not in the file, because the bank details were missing when the month was finalised: ${left.join(', ')}`);
  },
  async reportKey(b) {
    if (b.old && !confirm('The key in use now will stop working, so emails and backups stop until the new key is in the Google script. Make a new one?')) return;
    const key = await api.rpc('new_report_key', {}); await render();
    open(html`<div class="stack"><h1>Report key</h1><p>Copy it into the Google script now. It is shown only once. Do not send it to anyone: it opens all HRMS data, with everyone's salary, PAN and bank details.</p>
      <label>Key<input id="reportKey" value="${key}" readonly></label><div class="row">${closeBtn}<button class="btn main" data-do="copyKey">Copy</button></div></div>`);
  },
  async copyKey() { const i = $('#reportKey'); i.select(); await navigator.clipboard.writeText(i.value); toast('Copied'); },
  async stopReportKey() {
    if (!confirm('Turn off the monthly salary email, staff invitations and weekly backup? The key will stop working.')) return;
    await api.rpc('stop_report_key', {}); toast('Turned off'); await render();
  },
  async payExcel() {
    const rows = await api.rpc('payroll', { p_month: payMonth + '-01' }), add = (r, k) => r[k].reduce((t, i) => t + num(i.amount), 0);
    const cols = [['Code', r => r.emp_code], ['Name', r => r.name], ['Department', r => r.department], ['Days', r => r.days], ['Paid days', r => num(r.paid_days)], ['Monthly salary', r => num(r.monthly)], ['Basic', r => num(r.basic)], ['HRA', r => num(r.hra)], ['Other Allowance', r => num(r.other)], ['Additions', r => add(r, 'additions')],
      ['TDS', r => num(r.tds)], ['Other deductions', r => add(r, 'deductions')], ['Net pay', r => num(r.net)], ['PAN', r => r.pan]];
    await saveSheet(`Payroll-${payMonth}${rows[0]?.finalised_at ? '' : '-draft'}.xlsx`, 'Payroll', [cols.map(c => c[0]), ...rows.map(r => cols.map(c => c[1](r)))]);
  },
  async removeHoliday(b) { await api.remove('holidays', 'day', b.id); await render(); },
  async install() {
    if (installPrompt) { installPrompt.prompt(); installPrompt = null; return; }
    open(html`<div class="stack"><h1>Add to home screen</h1><h2>iPhone</h2><ol><li>Open this page in Safari.</li><li>Tap the Share button.</li><li>Choose Add to Home Screen, then Add.</li></ol>
      <h2>Android</h2><ol><li>Open this page in Chrome.</li><li>Tap the three-dot menu.</li><li>Choose Install app or Add to Home screen.</li></ol>${closeBtn}</div>`);
  },
  async account() {
    const photo = me.photo_path && await api.fileUrl('photos', me.photo_path).catch(() => null);
    open(html`<div class="stack"><div class="row">${photo ? html`<img class="photo" src="${photo}" alt="Your photo">` : ''}<div class="grow"><h1>${me.name}</h1><p class="muted">${me.email}<br>${me.emp_code}. ${me.designation ?? ''}</p></div></div>
    ${me.office_account ? '' : html`<section class="stack"><h2>My journey</h2>${journeyView(me)}</section><a class="btn" href="#slips" data-do="close">My salary and slips</a>`}
    <label class="btn">${photo ? 'Change my photo' : 'Add my photo'} (up to 1 MB)<input type="file" accept="image/*" hidden data-change="photo" data-own data-id="${me.id}"></label>${me.office_account ? '' : html`<p class="small muted">Everyone in the company can see your photo, designation, department, phone number, email and journey on the Wall.</p>`}
    <button class="btn" data-do="install">Add to home screen</button><button class="btn" data-do="newPassword">Change password</button><button class="btn danger" data-do="logout">Sign out</button>${closeBtn}</div>`);
  },
  newPassword: () => { dialog.close(); passwordScreen(); },
  async logout() { await api.logout(); location.hash = ''; location.reload(); },
};

const forms = {
  async login(f) { await api.login(f.get('email').trim().toLowerCase(), f.get('password')); await start(); },
  async invite(f, d) {
    const ids = d.ids.split(',');
    await api.rpc('invite_staff', { p_employees: ids }); dialog.close();
    toast(`${ids.length > 1 ? 'Invitations' : 'Invitation'} will go out within about 5 minutes`); await render();
  },
  async join(f, d) {
    if (f.get('password') !== f.get('again')) throw new Error('The two passwords do not match');
    const { email } = await api.join(d.token, f.get('password'));
    window.history.replaceState(null, '', '#home'); // the link is used up
    await api.logout(); await api.login(email, f.get('password')); toast('Password saved. Welcome!'); await start();
  },
  async password(f) {
    if (f.get('password') !== f.get('again')) throw new Error('The two passwords do not match');
    await api.changePassword(f.get('password')); await api.rpc('password_changed', {}); toast('Password saved'); await start();
  },
  async leave(f, d) {
    const args = { p_code: f.get('code'), p_from: f.get('from'), p_to: f.get('to'), p_half: f.has('half'), p_reason: f.get('reason') };
    if (d.emp) await api.rpc('hr_add_leave', { p_employee: d.emp, ...args }); else await api.rpc('apply_leave', args);
    dialog.close(); toast(d.emp ? 'Leave added' : 'Request sent'); await render();
  },
  async correct(f, d) {
    await api.rpc('hr_set_attendance', { p_employee: d.emp, p_day: d.day, p_in: f.get('in'), p_out: f.get('out') || null, p_note: f.get('note') });
    dialog.close(); toast('Attendance corrected'); await render();
  },
  async staff(f, d) {
    const row = Object.fromEntries([...f].map(([k, v]) => [k, v.trim() || null]));
    row.email = row.email.toLowerCase(); row.week_off = row.week_off === null ? null : +row.week_off;
    const weeks = f.getAll('extra_week').map(Number); delete row.extra_week;
    if ((row.extra_off_day === null) !== !weeks.length) throw new Error('For an extra day off, choose both the day and which weeks');
    row.extra_off_day = row.extra_off_day === null ? null : +row.extra_off_day;
    row.extra_off_weeks = weeks.length ? weeks : null;
    row.office_account = f.has('office_account'); row.no_attendance = f.has('no_attendance');
    if (d.id && d.id !== me.id) {
      row.active = f.has('active');
      if (!row.active && !row.exit_date) throw new Error('Enter the last working day');
    }
    const saved = d.id ? await api.update('employees', 'id', d.id, row) : await api.insert('employees', row);
    await refreshPeople(); toast('Saved'); await render(); await staffDialog(saved.id);
  },
  async doc(f, d) {
    const file = f.get('file'), ext = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[file.type];
    if (!ext) throw new Error('Use a PDF, JPG or PNG file');
    if (file.size > 5e6) throw new Error('That file is larger than 5 MB');
    let body = file;
    if (ext !== 'pdf') { const b = await createImageBitmap(file); body = await jpeg(b, b.width, b.height, 1800, .8); } // saves the free storage
    const path = `${d.id}/${crypto.randomUUID()}.${ext === 'pdf' ? 'pdf' : 'jpg'}`;
    await api.upload('documents', path, body); await api.insert('documents', { employee_id: d.id, kind: f.get('kind'), path });
    toast('Document uploaded'); await staffDialog(d.id);
  },
  async leaveBalance(f, d, form) {
    const changed = [...form.querySelectorAll('[data-was]')].filter(i => +i.value !== +i.dataset.was);
    if (!changed.length) throw new Error('Change a number first');
    for (const i of changed) await api.rpc('set_leave_balance', { p_employee: d.id, p_code: i.name, p_day: f.get('day'), p_left: +i.value, p_note: f.get('note') });
    toast('Balance corrected'); await staffDialog(d.id);
  },
  async settings(f) {
    const row = Object.fromEntries([...f].map(([k, v]) => [k, ['shift_start', 'attendance_from'].includes(k) ? v : +v]));
    if (row.full_day_hours <= row.half_day_hours) throw new Error('Full-day hours must be more than half-day hours');
    settings = await api.update('settings', 'id', 1, row); toast('Hours saved');
  },
  async officePlace(f) {
    const [lat, lng] = ['office_lat', 'office_lng'].map(k => f.get(k).trim());
    if (!lat !== !lng) throw new Error('Enter both latitude and longitude, or leave both empty');
    if (lat && !(Math.abs(+lat) <= 90 && Math.abs(+lng) <= 180)) throw new Error('Enter the location as numbers, for example 28.411917 and 77.107084');
    settings = await api.update('settings', 'id', 1, { office_lat: lat ? +lat : null, office_lng: lng ? +lng : null, office_radius: +f.get('office_radius') }); toast('Location saved');
  },
  async paySettings(f) {
    settings = await api.update('settings', 'id', 1, Object.fromEntries([...f].map(([k, v]) => [k, v.trim() === '' ? null : ['probation_months', 'notice_days'].includes(k) ? +v : v.trim()]))); toast('Saved');
  },
  async letter(f) {
    const p = people.find(x => x.id === letter.id), v = Object.fromEntries([...f].map(([k, x]) => [k, x.trim()]));
    const [types, rates] = await Promise.all([api.list('leave_types', 'code'), api.list('leave_rates', 'from_month')]);
    const sick = rates.filter(r => r.from_month <= [v.joining_date, today()].sort()[1]).at(-1), start = new Date(`2000-01-01T${settings.shift_start.slice(0, 5)}Z`).toLocaleTimeString('en-IN', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
    const body = draft(letter.kind, v, { company: settings.company_name, name: p.name, code: p.emp_code, parts: split(+v.salary || 0), weekOff: offText(p),
      leave: `Sick Leave of ${num(sick.monthly_days)} days a month, and Earned Leave of ${num(types.find(t => t.code === 'EL').yearly_days)} days after completing 1 year.`,
      hours: `Office starts at ${start}. A full working day is ${num(settings.full_day_hours)} hours.` });
    open(html`<form class="stack" data-form="letterText"><div><h1>${LETTERS[letter.kind]}: ${p.name}</h1><p class="muted">Read it and change anything you like. Lines that start with # are bold headings, and words between ** and ** are bold.</p></div>
      <label>Letter<textarea name="body" rows="18" required>${body}</textarea></label><div class="row"><button type="button" class="btn" data-do="newLetter" data-id="${letter.id}" data-kind="${letter.kind}">Back</button><button class="btn main">Make PDF</button></div></form>`);
  },
  async letterText(f) {
    const p = people.find(x => x.id === letter.id), kind = LETTERS[letter.kind];
    letter.file = new File([textPdf(f.get('body'), settings)], `${kind} ${p.name}`.replace(/[^\w]+/g, '-') + '.pdf', { type: 'application/pdf' });
    const path = `${p.id}/${crypto.randomUUID()}.pdf`;
    await api.upload('documents', path, letter.file); await api.insert('documents', { employee_id: p.id, kind, path });
    open(html`<div class="stack"><h1>${kind} is ready</h1><p>A copy is saved in ${p.name}'s documents, which only HR and Admin can open.</p><div class="row">${closeBtn}${canShare() ? html`<button class="btn" data-do="shareLetter">Share</button>` : ''}<button class="btn main" data-do="saveLetter">Download PDF</button></div></div>`);
  },
  async payItem(f, d) {
    await api.rpc('add_pay_item', { p_employee: d.emp, p_month: d.month, p_label: f.get('label'), p_amount: +f.get('sign') * +f.get('amount') });
    await openSlip(d.emp, d.month);
  },
  async salary(f, d) {
    const s = split(+f.get('total'));
    await api.rpc('set_salary', { p_employee: d.id, p_from: f.get('from') + '-01', p_basic: s.basic, p_hra: s.hra, p_conveyance: 0, p_other: s.other, p_pf: false, p_esi: false, p_tds: +f.get('tds') });
    toast('Salary saved'); await render(); await salaryDialog(d.id);
  },
  async payDetails(f, d) {
    await api.rpc('set_pay_details', { p_employee: d.id, ...Object.fromEntries([...f].map(([k, v]) => ['p_' + k, v])), p_uan: '', p_esi_number: '' }); toast('Bank details saved'); await render();
  },
  async leaveTypes(f) {
    await api.upsert('leave_rates', { from_month: f.get('from') + '-01', monthly_days: +f.get('sl') });
    await api.update('leave_types', 'code', 'SL', { carry_forward: f.has('slCarry') });
    await api.update('leave_types', 'code', 'EL', { yearly_days: +f.get('el'), carry_forward: f.has('elCarry') });
    toast('Leave saved'); await render();
  },
  async holiday(f) { await api.upsert('holidays', { day: f.get('day'), name: f.get('name').trim() }); toast('Holiday added'); await render(); },
};

const changes = {
  planWho: el => { planWho = el.value; return render(); },
  planMonth: el => { if (el.value) { planMonth = el.value; return render(); } },
  payMonth: el => { if (el.value) { payMonth = el.value; return render(); } },
  leaveDay: el => { if (el.value) { leaveDay = el.value; return staffDialog(el.dataset.id); } },
  histWho: el => { histWho = el.value; return render(); },
  histYear: el => { histYear = el.value; return render(); },
  month: el => { if (el.value) { month = el.value; return render(); } },
  async photo(el) {
    const file = el.files[0]; el.value = ''; // so the same file can be picked again
    if (!file) return;
    if (file.size > 1024 * 1024) return alert(`This photo is ${(file.size / 1024 / 1024).toFixed(1)} MB. You can upload a photo up to 1 MB. Please choose a smaller one.`);
    const b = await createImageBitmap(file).catch(() => { throw new Error('That file is not a photo this app can open. Use a JPG or PNG.'); }), p = people.find(x => x.id === el.dataset.id), path = `${p.id}/${crypto.randomUUID()}.jpg`;
    await api.upload('photos', path, await jpeg(b, b.width, b.height, 500, .8));
    const mine = 'own' in el.dataset;
    if (mine) await api.rpc('set_my_photo', { p_path: path }); else await api.update('employees', 'id', p.id, { photo_path: path });
    if (p.photo_path) await api.removeFiles('photos', [p.photo_path]);
    await refreshPeople(); toast('Photo saved'); await (mine ? actions.account() : staffDialog(p.id));
  },
};

// One place that runs every action, stops double taps and shows errors in plain words.
async function run(el, fn) {
  if (el?.disabled) return;
  if (el) el.disabled = true;
  try { await fn(); } catch (e) { toast(/failed to fetch|networkerror|load failed/i.test(e.message) ? 'No internet connection. Please try again.' : e.message); }
  finally { if (el) el.disabled = false; }
}
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) run(b, () => actions[b.dataset.do]({ ...b.dataset })); });
document.addEventListener('submit', e => { const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); const data = new FormData(f); run(e.submitter, () => forms[f.dataset.form](data, f.dataset, f)); });
document.addEventListener('change', e => { const c = e.target.dataset.change; if (c) run(null, () => changes[c](e.target)); });
document.addEventListener('input', e => {
  if (e.target.dataset.input === 'total') $('#split').textContent = splitText(Math.round(+e.target.value));
  if (e.target.dataset.input === 'findWall') $('#wall').innerHTML = wallCards(e.target.value);
  if (e.target.dataset.input === 'findStaff') $('#found').innerHTML = staffList(e.target.value);
});
addEventListener('hashchange', () => { if (/^#join=/.test(location.hash)) return location.reload(); if (me && settings) run(null, () => render(true)); });

// ---------- Start ----------
let turn = 0, saves = 0, readyTimer;
const kept = new Map(), coming = new Map(); // pages ready to show at once: in memory only, gone when the app closes
function forget() { saves++; kept.clear(); coming.clear(); clearTimeout(readyTimer); if (settings) readyTimer = setTimeout(getReady, 1500); }
function load(page) { // without the loading sign
  if (!coming.has(page)) {
    quiet = true;
    const p = pages[page](), at = saves; quiet = false;
    coming.set(page, p);
    const done = () => { if (coming.get(page) === p) coming.delete(page); };
    p.then(body => { if (at === saves) kept.set(page, body); done(); }, done);
  }
  return coming.get(page);
}
// Loads the other pages ahead, so the first tap on each one is instant.
async function getReady() {
  const first = [...(me.office_account || me.no_attendance ? [] : ['attendance']), ...(me.office_account ? [] : ['leave']), ...(leads() ? ['team'] : []), ...(isHr() ? ['staff'] : []), ...(me.office_account ? [] : ['slips'])], then = ['wall', 'home', 'history', ...(isHr() ? ['payroll', 'settings', 'calendar'] : [])];
  for (const group of [first, then]) await Promise.allSettled(group.filter(p => !kept.has(p)).map(load));
}
async function render(tapped = false) {
  const nav = [['home', 'Home'], ...(me.office_account || me.no_attendance ? [] : [['attendance', 'Attendance']]), ...(me.office_account ? [] : [['leave', 'Leave']]), ['wall', 'Wall'], ...(leads() ? [['team', 'Team']] : []), ...(isHr() ? [['staff', 'Staff']] : [])];
  let page = location.hash.slice(1) || 'home';
  if (!nav.some(n => n[0] === page) && !['slips', 'history'].includes(page) && !(['settings', 'calendar', 'payroll'].includes(page) && isHr())) page = 'home';
  const mine = ++turn, before = tapped && kept.get(page);
  if (before) show(page, nav, before);
  const at = saves, body = await (before ? load(page) : tapped ? wait(load(page)) : pages[page]());
  if (at === saves) kept.set(page, body);
  if (mine !== turn) return; // a newer tap already won
  // Already on screen: refresh it only if something changed, and never while someone is filling in a form.
  if (before && (String(before) === String(body) || $('main')?.contains(document.activeElement) && document.activeElement.matches('input, select, textarea'))) return;
  show(page, nav, body);
}
function show(page, nav, body) {
  const here = page === 'slips' ? 'home' : page === 'history' ? (isHr() ? 'staff' : 'leave') : ['settings', 'calendar', 'payroll'].includes(page) ? 'staff' : page;
  const fest = themeFor(today(), holidays), root = document.documentElement;
  if (fest) { root.dataset.theme = fest.key; celebrate(fest.key); } else delete root.dataset.theme;
  $('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--head').trim();
  app.innerHTML = html`<header><img src="./icon-192.png" alt=""><b>LSR HRMS</b><button data-do="account">Profile</button></header>
    ${fest ? html`<div class="fest"><div>${new Safe(fest.left)}</div><p><b>${fest.greeting}</b>${fest.day === today() ? html`<span>${date(fest.day, { weekday: 'long', day: 'numeric', month: 'long' })}</span>` : ''}</p><div>${new Safe(fest.right)}</div></div>` : ''}
    ${mode === 'demo' ? html`<p class="demo">Demo with invented data. It resets when the demo restarts.</p>` : ''}
    <nav aria-label="Main">${nav.map(([k, t]) => html`<a href="#${k}" ${k === here ? new Safe('aria-current="page"') : ''}>${t}</a>`)}</nav><main>${body}</main>`;
}

async function cleanOldSelfies() {
  const api = server; // in the background, so without the loading sign
  const paths = (await api.rpc('old_selfies', {})).map(r => r.path);
  if (!paths.length) return;
  await api.removeFiles('selfies', paths); await api.rpc('clear_selfie_links', { p_paths: paths });
}

// The files on the phone are replaced only after the app has opened, and used from the next opening.
async function keepUpToDate() {
  if (!('serviceWorker' in navigator) || mode !== 'live') return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    const use = w => { if (w?.state === 'installed') w.postMessage('use-new-version'); else if (w) w.onstatechange = () => use(w); };
    use(reg.waiting ?? reg.installing); reg.onupdatefound = () => use(reg.installing);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  } catch (e) { console.warn('Offline helper:', e.message); }
}

async function start() {
  if (!api) { app.innerHTML = html`<p class="boot">Setup is not finished: add the Supabase address and key to config.js.</p>`; return; }
  const link = location.hash.match(/^#join=(\w+)$/);
  if (link) return joinScreen(link[1]);
  const uid = await api.uid();
  if (!uid) return loginScreen();
  const all = await api.rpc('open_app', {});
  ({ people, settings, holidays, types: leaveTypes, home: opening } = all); me = people.find(p => p.user_id === uid);
  if (!me) { await api.logout(); loginScreen(); return toast('This login is not active. Please contact HR.'); }
  if (me.must_change_password) return passwordScreen();
  month ??= today().slice(0, 7);
  await render();
  getReady();
  if (isHr()) cleanOldSelfies().catch(e => console.warn('Selfie clean-up:', e.message));
}
wait(start()).finally(keepUpToDate).catch(e => { app.innerHTML = html`<div class="login"><h1>Could not open the app</h1><p>${e.message}</p><button class="btn main">Try again</button></div>`; app.querySelector('button').onclick = () => location.reload(); });
