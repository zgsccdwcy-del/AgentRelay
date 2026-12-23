'use strict';
/* global i18n, relay, icon */
const HOUR = 3600_000;
let range = 18; let BEFORE = 12 * HOUR; let AFTER = 6 * HOUR;
const $ = (id) => document.getElementById(id);
let view; let t; let tab = 'Track';

/** Everything is built with textContent, so task titles can never become markup. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key === 'class') node.className = value;
    else if (key === 'style') for (const [k, v] of Object.entries(value)) node.style.setProperty(k, v);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else if (value != null) node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
const button = (label, onclick, kind = '') => el('button', { class: `button ${kind}`, type: 'button', onclick }, label);


function toast(text, action) {
  $('toast').replaceChildren(text);
  if (action) $('toast').append(button(t('undo'), () => { $('toast').classList.remove('show'); action(); }, 'plain'));
  $('toast').classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').classList.remove('show'), action ? 6000 : 3000);
}
async function act(control, action, success) {
  control.disabled = true;
  try {
    const result = await action();
    if (result?.ok === false) toast(t.error(result.error) || t.error('unexpected'));
    else if (success) toast(view.demo && success !== 'updated' ? t('simulated') : t(success));
  } catch { toast(t.error('unexpected')); } finally { control.disabled = false; }
}

const badge = (app, small = false) => el('span', { class: `badge ${app.id} ${small ? 'small' : ''}` }, icon(app.id, small ? 17 : 24));
const appOf = (id) => view.apps.find((a) => a.id === id);
const btn = (name, key, on, kind = '') => button([icon(name), t(key)], on, kind);

const filters = { app: '', type: '', text: '' };
let group = 'rules'; let queue = 'pending'; let refreshing = false;
function navigate(name, section = group) {
  if (!$('toast').querySelector('button')) $('toast').classList.remove('show');
  tab = name; group = section; render(view, true); $('page').scrollTop = 0;
}
function settingsFor(app) {
  $('detail').close(); navigate('Settings', 'apps');
  const node = $('app-' + app);
  node?.scrollIntoView({ block: 'center' });
  node?.classList.add('highlight');
  if (app === 'workbuddy') node?.querySelector('input[type=number]')?.select();
}
function historyFor(id, title = '') {
  $('detail').close();
  Object.assign(filters, { app: id, type: '', text: title });
  navigate('History');
}
function dialog(title, content, footer = []) {
  const d = $('detail');
  delete d.dataset.plan;
  const close = button(icon('x', 18), () => d.close(), 'plain square');
  close.setAttribute('aria-label', t('close'));
  d.setAttribute('aria-label', title);
  d.replaceChildren(el('div', { class: 'dialog-title' }, el('h2', {}, title), close), ...content.filter(Boolean), el('div', { class: 'row' }, footer));
  if (!d.open) d.showModal();
}
async function showHealth() {
  let rows;
  try { rows = await relay.health(); } catch { toast(t.error('unexpected')); return; }
  const line = (app) => {
    const issue = app.error || app.quotaError || app.blocker;
    const status = !app.installed ? 'healthMissing' : !app.on ? 'off' : app.error ? 'healthScanError' : app.running ? 'healthRunning' : 'healthClosed';
    const source = t.has('health.' + app.quotaSource) ? t('health.' + app.quotaSource) : t('noQuotaCheck');
    return el('div', { class: 'health-card' }, badge(app, true), el('div', { class: 'health-main' },
      el('div', { class: 'health-title' }, el('b', {}, app.name), el('span', { class: issue ? 'warn' : app.on && app.running ? 'ok' : '' }, t(status))),
      app.installed && app.on ? el('div', { class: 'health-meta' },
        el('span', {}, t('healthTasks', { n: app.tasks })),
        el('span', {}, app.lastScanAt ? t('lastScan', { time: t.time(app.lastScanAt), ms: app.lastScanMs }) : t('noScan')),
        el('span', {}, app.lastQuotaAt && app.quotaSource ? source + ' · ' + t.time(app.lastQuotaAt) : source)) : null,
      issue ? el('small', { class: 'warn' }, t.error(issue)) : null,
      app.note === 'desktopSessionsHidden' ? el('small', {}, t('healthHidden')) : null));
  };
  const refresh = btn('refresh', 'healthRefresh', async (e) => {
    const current = e.currentTarget;
    await act(current, relay.check, 'updated');
    if ($('detail').open && current.isConnected) await showHealth();
  }, 'primary');
  dialog(t('healthTitle'), [el('p', {}, t('healthHint')), el('div', { class: 'health-list' }, rows.map(line))],
    [btn('download', 'exportLog', async (e) => act(e.currentTarget, async () => { if (await relay.export()) { $('detail').close(); toast(t('exported')); } })), refresh]);
}
$('detail').addEventListener('click', (e) => {
  if (e.target !== $('detail')) return;
  const box = e.target.getBoundingClientRect();
  if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) e.target.close();
});
function render(next, force = false) {
  const prev = view;
  view = next; t = i18n.translator(view.settings.language, view.locale);
  const page = $('page'); const paused = view.pausedUntil > Date.now();
  const rebuild = force || page.dataset.tab !== tab || page.dataset.lang !== t.lang;
  if (rebuild) {
    document.documentElement.lang = t.lang; document.title = t('appName'); $('name').textContent = t('appName');
    $('tabs').replaceChildren(...['Track', 'History', 'Settings'].map((name) => el('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(tab === name), onclick: () => navigate(name) }, icon(name, 18), t('tab' + name))));
    Object.assign(page.dataset, { tab, lang: t.lang });
  }
  if (rebuild || $('topActions').dataset.paused !== String(paused)) {
    $('topActions').dataset.paused = String(paused);
    $('topActions').replaceChildren(...[view.demo && el('span', { class: 'demo' }, t('demo')),
      el('span', { id: 'checked' }), btn('circleAlert', 'health', showHealth, 'plain'), paused ? btn('play', 'unpause', () => relay.pause(0), 'primary') : pauseMenu(),
      btn('refresh', 'refresh', async (e) => {
        if (refreshing) return;
        const b = e.currentTarget; refreshing = true; b.classList.add('spin');
        await act(b, relay.check, 'updated'); refreshing = false; b.classList.remove('spin');
      }, 'refresh primary')].filter(Boolean));
  }
  $('checked').textContent = view.checkedAt ? t('checked', { time: clock(view.checkedAt) }) : t('checking');
  const scroll = page.scrollTop;
  const focus = page.contains(document.activeElement) && document.activeElement;
  const selection = focus?.id === 'task-query' ? [focus.selectionStart, focus.selectionEnd] : null;
  const controls = () => [...page.querySelectorAll('button,input,select,textarea')];
  const idx = focus ? controls().indexOf(focus) : -1;
  if (rebuild || tab === 'Track') {
    page.replaceChildren(...{ Track: trackPage, History: historyPage, Settings: settingsPage }[tab]());
    if (tab === 'Track') layoutLabels();
    if (!rebuild && selection && $('task-query')) {
      $('task-query').focus({ preventScroll: true });
      $('task-query').setSelectionRange(...selection);
    } else if (!rebuild && idx >= 0) {
      const candidate = controls()[idx];
      if (candidate && candidate.textContent === focus.textContent) candidate.focus({ preventScroll: true });
    }
    page.scrollTop = rebuild ? 0 : scroll;
  } else if (tab === 'History' && JSON.stringify(prev?.history) !== JSON.stringify(view.history)) renderLog();
  if ($('detail').open && $('detail').dataset.plan === 'true' && !planBusy) {
    const before = prev?.apps.find((a) => a.id === 'claude')?.quota;
    const app = appOf('claude');
    if (!app?.on || !view.settings.apps.claude.usage) $('detail').close();
    else if (JSON.stringify(before) !== JSON.stringify(app.quota) || (!prev?.checkedAt && view.checkedAt)) showClaude(app);
  }
  renderPermission();
}
function pauseMenu() {
  const select = el('select', { 'aria-label': t('pause'), onchange: (e) => { const n = Number(e.target.value); e.target.value = ''; if (n) relay.pause(n); } },
    el('option', { value: '', disabled: true, selected: true }, t('pause')), ...[60, 480, 5256000].map((n, i) => el('option', { value: String(n) }, t(['pause1', 'pause8', 'pauseOn'][i]))));
  return el('label', { class: 'button pause' }, icon('pause', 14), t('pause'), icon('down', 14), select);
}

// ---------- Track ----------
const attention = (x) => !x.running && (Boolean(x.preflightError) || ['ask', 'assist', 'copied', 'login', 'accountChanged', 'accountDisabled', 'tooMany', 'unknownReset', 'identityUnknown', 'failed', 'appClosed'].includes(x.why));
const isOpen = (x) => x.running || x.action !== 'none' || attention(x);
const modes = { auto: ['play', 'modeAuto'], ask: ['ask', 'modeAsk'], continuous: ['infinity', 'modeContinuous'] };
function modeChip() {
  const [image, key] = modes[view.settings.mode];
  const control = button([icon(image, 16), t(key), icon('right', 13)], () => navigate('Settings', 'rules'), 'mode-chip ' + view.settings.mode);
  control.title = t('modeLink');
  return control;
}
function resetFor(task) {
  if (task.resetsAt) return task.resetsAt;
  const quota = appOf(task.app)?.quota;
  if (task.why !== 'quota' || !quota || quota.advisory || quota.allowed) return null;
  const limited = quota.windows.filter((w) => w.used >= 100);
  return limited.length && limited.every((w) => w.resetsAt) ? Math.max(...limited.map((w) => w.resetsAt)) : null;
}
function eta(at) {
  const m = Math.ceil((at - Date.now()) / 60000);
  return t(m >= 60 ? 'countdown' : 'minutes', { h: Math.floor(m / 60), m: m % 60 });
}
function segments(items, value, pick, label) {
  return el('div', { class: 'segments', role: 'group', 'aria-label': label }, items.map(([key, text]) =>
    el('button', { type: 'button', 'aria-pressed': String(key === value), onclick: () => pick(key) }, text)));
}
let taskQuery = ''; let searching = false;
function toggleSearch(on) {
  searching = on;
  if (!on) taskQuery = '';
  render(view);
  if (on) { $('task-query')?.focus(); $('task-query')?.select(); }
  else $('find-task')?.focus({ preventScroll: true });
}
function filterQueue() {
  const list = $('queue-list');
  if (!list) return;
  let matches = 0;
  const value = taskQuery.trim().toLowerCase();
  for (const item of list.children) {
    item.hidden = !item.querySelector('.task-info').title.toLowerCase().includes(value);
    if (!item.hidden) matches++;
  }
  list.hidden = !matches;
  $('no-results').hidden = matches > 0;
}
function queueSearch() {
  return el('div', { class: 'queue-search' }, el('label', { class: 'search' }, icon('search'),
    el('input', { id: 'task-query', type: 'search', 'aria-label': t('taskSearch'), placeholder: t('taskSearch'), value: taskQuery,
      oninput: (e) => { taskQuery = e.target.value; filterQueue(); },
      onkeydown: (e) => { if (e.key === 'Escape') { e.preventDefault(); toggleSearch(false); } } })), button(t('close'), () => toggleSearch(false), 'plain'));
}
document.addEventListener('keydown', (e) => {
  if (!view || e.isComposing || document.querySelector('dialog[open]')) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'f' && tab !== 'Settings') {
    e.preventDefault();
    if (tab === 'Track') toggleSearch(true);
    else { const input = document.querySelector('.toolbar input'); input.focus(); input.select(); }
  }
  if (e.target.closest('.tab') && ['ArrowRight', 'ArrowLeft'].includes(e.key)) {
    const names = ['Track', 'History', 'Settings'];
    navigate(names[(names.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : 2)) % 3]);
    document.querySelector('.tab[aria-selected=true]').focus();
  }
});
function trackPage() {
  const now = Date.now();
  const installed = view.apps.filter((a) => a.installed && a.on);
  const tasks = view.apps.flatMap((a) => a.tasks);
  const open = tasks.filter(isOpen).sort((a, b) => Number(attention(b)) - Number(attention(a)) || (resetFor(a) || Infinity) - (resetFor(b) || Infinity) || b.at - a.at);
  const needs = open.filter(attention);
  const done = tasks.filter((x) => !isOpen(x)).sort((a, b) => b.at - a.at);
  const paused = view.pausedUntil > now;
  const status = paused ? (view.pausedUntil - now > 30 * 24 * HOUR ? t('pausedManual') : t('pausedUntil', { time: t.time(view.pausedUntil) })) : !view.checkedAt ? t('checking') : installed.length ? t('watching', { n: installed.length }) : t('noWatch');
  const resets = open.map((task) => ({ app: appOf(task.app), at: resetFor(task) }));
  for (const app of installed) for (const w of app.quota?.windows || []) {
    if (w.used >= 100 && !app.quotaFailed) resets.push({ app, at: w.resetsAt });
  }
  const next = resets.filter((r) => r.at > now).sort((a, b) => a.at - b.at)[0];
  const summary = el('div', { class: 'summary' }, el('h2', {}, t('dashboard')),
    el('span', { class: `watch ${paused || !installed.length ? 'idle' : ''}` }, status), modeChip(),
    next && !paused ? el('button', { class: 'forecast', title: t('detail'), onclick: () => showApp(next.app) }, icon('timerReset', 16), t('next'), el('b', {}, next.app.name, ' · ', t.time(next.at)), el('span', {}, eta(next.at))) : null,
    segments([6, 18, 36].map((n) => [n, t('duration', { n })]), range, (n) => { range = n; BEFORE = n * HOUR * 2 / 3; AFTER = n * HOUR / 3; render(view); }, t('range')));
  const groups = { pending: open, attention: needs, later: done };

  const current = groups[queue];
  const zero = !installed.length && view.checkedAt;
  if (searching) queueMicrotask(filterQueue);
  return [
    summary,
    paused ? el('div', { class: 'notice' }, icon('pause'), t('pausedHint')) : null,
    el('section', { class: 'track', 'aria-label': t('timeRange', { past: range * 2 / 3, future: range / 3 }) }, axis(now), view.apps.map((a) => lane(a, now)), legend()),
    el('div', { class: 'queue-head' }, el('h2', {}, t('activity')),
      segments(Object.keys(groups).map((key) => [key, [t(key), el('b', {}, String(groups[key].length))]]), queue, (key) => { queue = key; render(view); }, t('activity')),
      el('button', { id: 'find-task', class: 'button plain', title: t('find') + ' (Ctrl+F)', 'aria-label': t('find'), 'aria-pressed': String(searching), onclick: () => toggleSearch(!searching) }, icon('search', 17)),
      button([t('viewAll'), icon('right', 14)], () => historyFor(''), 'plain')),
    searching ? queueSearch() : null,
    el('div', { id: 'no-results', class: 'empty', hidden: true }, icon('search'), t('noResults'), button(t('resetSearch'), () => toggleSearch(false))),
    current.length ? el('ul', { class: 'tasks', id: 'queue-list' }, current.map(taskRow)) : el('section', { class: 'empty' },
      icon(zero ? 'apps' : 'circleCheck', 30),
      el('div', {}, el('strong', {}, queue !== 'pending' ? t('noTasks') : zero ? t('noWatch') : t('emptyTitle')), queue !== 'pending' ? null : el('p', {}, zero ? (view.apps.some((a) => a.installed) ? t('chooseApp') : t('noneInstalled')) : t('noStops'))),
      queue !== 'pending' ? button(t('clear'), () => { queue = 'pending'; render(view); }) : button(t('showApps'), () => navigate('Settings', 'apps'))),
  ].filter(Boolean);
}

const place = (at, now) => ((at - (now - BEFORE)) / (BEFORE + AFTER)) * 100;
const clamp = (n) => Math.min(100, Math.max(0, n));
const PIN = {
  copied: { icon: 'copy', label: 'event.assist', tip: 'laneCopied' },
  stopped: { icon: 'pause', label: 'pinStopped', tip: 'laneStopped' }, reset: { icon: 'timerReset', label: 'pinReset', tip: 'laneReset' },
  resumed: { icon: 'play', label: 'pinResumed', tip: 'laneResumed' }, finished: { icon: 'check', label: 'pinFinished', tip: 'laneFinished' },
  failed: { icon: 'x', label: 'pinFailed', tip: 'laneFailed' }, disabled: { icon: 'ban', label: 'pinDisabled', tip: 'laneDisabled' },
};

/** What happened in one lane: points in time, and stretches between them. */
function laneEvents(app, now) {
  const points = []; const bands = [];
  const same = (a, b) => (a.key && b.key ? a.key === b.key : a.id && b.id ? a.id === b.id : a.title === b.title);
  const history = view.history.filter((e) => e.app === app.id).sort((a, b) => a.at - b.at);
  for (const [i, e] of history.entries()) {
    const kind = { stopped: 'stopped', disabled: 'disabled', resumed: e.note === 'assist' ? 'copied' : 'resumed', finished: 'finished', failed: 'failed' }[e.type];
    if (!kind) continue;
    points.push({ kind, at: e.at, title: e.title });
    const next = history.slice(i + 1).find((x) => same(x, e) && ['stopped', 'disabled', 'resumed', 'finished', 'failed'].includes(x.type));
    if (e.type === 'stopped' && next && ['resumed', 'failed'].includes(next.type)) bands.push({ kind: 'wait', from: e.at, to: next.at });
    if (e.type === 'resumed' && next && ['finished', 'failed', 'stopped'].includes(next.type)) bands.push({ kind: 'run', from: e.at, to: next.at });
    if (e.type === 'resumed' && !next && app.tasks.some((x) => x.running && same(x, e))) bands.push({ kind: 'run', from: e.at, to: now });
  }
  for (const task of app.tasks) {
    if (!points.some((p) => p.at === task.at)) points.push({ kind: task.reason === 'account' ? 'disabled' : 'stopped', at: task.at, title: task.title });
    if (task.action !== 'wait' || task.reason !== 'quota') continue;
    const reset = resetFor(task);
    const until = reset && reset > task.at ? reset : now;
    bands.push({ kind: 'wait', from: task.at, to: reset ? until : now });
    if (reset) points.push({ kind: 'reset', at: reset, title: task.title });
  }
  for (const w of app.quota?.windows || []) {
    if (w.used >= 100 && w.resetsAt > now && !points.some((p) => p.kind === 'reset' && p.at === w.resetsAt)) {
      points.push({ kind: 'reset', at: w.resetsAt, title: (w.group || app.name) + ' · ' + t.window(w.hours) });
    }
  }
  return { points: points.sort((a, b) => a.at - b.at), bands };
}

function lane(app, now) {
  const usable = app.installed && app.on;
  const state = !app.installed ? t('notInstalled') : !app.on ? t('off') : app.error ? t('readError', { error: app.error }) : app.blocked ? t('reason.account') : app.running ? t('running') : t('closed');
  const tone = !usable ? 'idle' : app.error || app.blocked ? 'bad' : app.running ? 'ok' : 'idle';
  const run = el('div', { class: 'lane-run' }, el('div', { class: 'future', style: { left: `${place(now, now)}%` } }), el('div', { class: 'lane-line' }), el('div', { class: 'now-line', style: { left: `${place(now, now)}%` } }));
  if (usable) {
    const { points, bands } = laneEvents(app, now);
    for (const band of bands) {
      const from = clamp(place(band.from, now)); const to = clamp(place(band.to, now));
      if (to > from) run.append(el('div', { class: `band ${band.kind}`, style: { left: `${from}%`, width: `${to - from}%` } }));
    }
    // Points closer together than a pin's width share one pin, so nothing is drawn on top of another.
    const gap = (BEFORE + AFTER) * (34 / trackWidth());
    const groups = [];
    for (const p of points.filter((x) => x.at > now - BEFORE && x.at < now + AFTER)) {
      const last = groups.at(-1);
      if (last && p.at - last.at < gap) last.items.push(p); else groups.push({ at: p.at, items: [p] });
    }
    for (const group of groups) {
      const top = group.items.at(-1); const pin = PIN[top.kind];
      const lines = group.items.map((p) => t(PIN[p.kind].tip, { time: t.time(p.at), title: p.title || '' }));
      run.append(el('button', { type: 'button', class: `pin ${top.kind}`, onclick: () => showEvents(app, group.items), title: lines.join('\n'), 'aria-label': lines.join('; '), style: { left: `${place(group.at, now)}%` } },
        icon(pin.icon, 13), group.items.length > 1 ? el('span', { class: 'count' }, String(group.items.length)) : null),
      el('span', { class: `pin-label ${top.kind}`, style: { left: `${place(group.at, now)}%` } }, el('b', {}, clock(top.at)), t(pin.label)));
    }
  }
  const open = () => showApp(app);
  return el('div', { class: `lane ${usable ? '' : 'quiet'}` },
    el('button', { class: 'lane-name', title: t('detail'), onclick: open }, badge(app), el('span', {}, el('b', {}, app.name), el('span', { class: `state ${tone}`, title: state }, state))),
    run, el('button', { class: 'lane-quota', 'aria-label': app.name + ' · ' + t('available'), onclick: open },
      el('span', { class: 'readings' }, usable ? quota(app) : '—'), icon('right', 14)));
}

const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const trackWidth = () => document.querySelector('.lane-run')?.clientWidth || (window.innerWidth < 900 ? window.innerWidth - 360 : window.innerWidth - 476);

/** Labels go above the line, or below when the space above is taken; one that fits nowhere stays in the tooltip. */
function layoutLabels() {
  for (const run of document.querySelectorAll('.lane-run')) {

    const box = run.getBoundingClientRect();
    const rows = { up: -Infinity, down: -Infinity };
    for (const label of [...run.querySelectorAll('.pin-label')].sort((a, b) => parseFloat(a.style.left) - parseFloat(b.style.left))) {
      label.classList.remove('up', 'down', 'hidden'); label.style.marginLeft = '0px';
      const width = label.offsetWidth; const x = (parseFloat(label.style.left) / 100) * box.width;
      const start = Math.min(Math.max(x - width / 2, 4), box.width - width - 4);
      label.style.marginLeft = `${start - (x - width / 2)}px`;
      const row = start > rows.up + 8 ? 'up' : start > rows.down + 8 ? 'down' : null;
      if (!row) { label.classList.add('hidden'); continue; }
      label.classList.add(row); rows[row] = start + width;
    }
  }
}
let resizing;
window.addEventListener('resize', () => {
  clearTimeout(resizing);
  if (view && tab === 'Track') resizing = setTimeout(() => render(view), 100);
});

function legend() {
  const swatch = (kind) => el('span', { class: `swatch ${kind}` });
  const pin = (kind) => el('span', { class: `pin mini ${kind}` }, icon(PIN[kind].icon, 10));
  return el('div', { class: 'legend' },
    el('span', {}, pin('stopped'), t('pinStopped')), el('span', {}, swatch('wait'), t('keyWaiting')), el('span', {}, pin('reset'), t('pinReset')),
    el('span', {}, pin('resumed'), t('pinResumed')), el('span', {}, swatch('run'), t('keyRunning')), el('span', {}, pin('finished'), t('pinFinished')), el('span', {}, pin('failed'), t('pinFailed')));
}

const credits = (n) => n.toLocaleString(t.lang === 'zh' ? 'zh-CN' : 'en-US', { maximumFractionDigits: 2 });

/** WorkBuddy: what was spent is exact, the balance is an estimate from the one the person typed in. */
function creditRows({ credits: c }) {
  const row = (label, value, title = '', tone = '') => el('div', { class: `quota-row credit ${tone}`, title }, el('span', {}, label), el('b', {}, value));
  return [
    c.balanceAt ? row(t('creditLeft'), credits(Math.max(0, c.balance)), t('creditLeftHint', { set: credits(c.balanceSet), time: t.time(c.balanceAt) }), c.balance < view.settings.creditAlertBelow ? 'low' : '') : null,
    row(t('creditToday'), credits(c.today), t('creditZone')), row(t('creditWeek'), credits(c.week), t('creditZone')),
    c.balanceAt ? Date.now() - c.balanceAt > 7 * 24 * HOUR ? el('span', { class: 'quota-note warn' }, t('creditOld')) : null : el('span', { class: 'quota-note link' }, t('creditSave')),
  ];
}

function claudePeriods(q) {
  return [5, 168].map((hours) => q?.windows?.find((w) => w.hours === hours && (!w.resetsAt || w.resetsAt > Date.now())));
}
function percent(n) { return Math.round(n * 10) / 10; }
function resetDate(at) {
  if (!at) return t('noReset');
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1);
  const day = new Date(at).toDateString();
  const when = day === new Date().toDateString() ? t('today') + ' ' + clock(at) :
    day === tomorrow.toDateString() ? t('claudeTomorrow') + ' ' + clock(at) : t.time(at);
  return t('claudeReset', { time: when });
}
function planMeter(w) {
  const left = percent(100 - w.used);
  return el('span', { class: 'meter', role: 'meter', 'aria-label': t('claudeRemaining', { n: left }),
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(left) },
  el('i', { style: { width: left + '%' } }));
}
function claudeLane(q) {
  const periods = claudePeriods(q);
  if (!periods.some(Boolean)) {
    if (!q.stats) return el('span', { class: 'quota-note' }, t(q.source === 'noCli' ? 'claudeMissing' : 'claudeNoData'));
    return [el('span', { class: 'quota-note' }, t('claudeActivity')),
      ...['dayRequests', 'weekRequests'].map((k, i) => el('span', { class: 'quota-row credit' },
        el('span', {}, t(i ? 'claudeActivity7d' : 'claudeActivity24')), el('b', {}, q.stats[k] != null ? credits(q.stats[k]) : '—')))];
  }
  return [...periods.map((w, i) => el('span', {
    class: 'quota-row plan-row' + (w?.used >= view.settings.alertAt ? ' low' : ''),
    title: w ? t('claudeUsed', { n: percent(w.used) }) + ' · ' + resetDate(w.resetsAt) : t('claudePartial'),
  }, el('span', {}, i ? t('claudeSevenDays') : t.window(5)),
  w ? planMeter(w) : el('span'), el('b', {}, w ? percent(100 - w.used) + '%' : '—'))),
  el('span', { class: 'quota-note plan-asof' + (q.stale || q.desktopMismatch ? ' warn' : '') },
    q.desktopMismatch ? t('claudeMismatch') : q.stale ? t('claudeStale') + ' · ' + t.time(q.at) : t('claudeFresh', { time: t.time(q.at) }))];
}

let planBusy = false;
function showClaude(app, hint) {
  const q = app.quota || (view.checkedAt && !app.installed ? { source: 'noCli', windows: [] } : null);
  const periods = claudePeriods(q);
  const hasQuota = periods.some(Boolean);
  const body = [];
  if (app.note === 'desktopSessionsHidden') body.push(el('p', { class: 'notice' }, icon('circleAlert'), t('claudeDesktopHidden')));
  if (q?.at && (hasQuota || q.stats)) {
    body.push(el('div', { class: 'plan-source' },
      el('span', {}, badge(app, true), t(q.source === 'statusLine' ? 'claudeStatusSource' : 'claudeSource')),
      el('time', {}, t('claudeFresh', { time: t.time(q.at) }))));
  }
  if (q?.desktopMismatch) body.push(el('p', { class: 'notice' }, icon('circleAlert'), t('claudeMismatchHint')));
  if (q?.stale) body.push(el('p', { class: 'notice' }, icon('clock'), t('claudeStaleHint')));
  if (app.error) body.push(el('p', { class: 'warn' }, t('readError', { error: app.error })));
  if (hasQuota) {
    body.push(el('div', { class: 'plan-panel' }, periods.map((w, i) => {
      const label = i ? t('claudeWeek') : t.window(5);
      return el('div', { class: 'window-detail plan-detail' + (w?.used >= view.settings.alertAt ? ' low' : '') },
        el('strong', {}, label), el('b', {}, w ? t('claudeRemaining', { n: percent(100 - w.used) }) : '—'),
        w ? planMeter(w) : null, w ? el('div', { class: 'plan-line' },
          el('span', {}, t('claudeUsed', { n: percent(w.used) })), el('span', {}, icon('clock', 13), resetDate(w.resetsAt)))
          : el('small', {}, t('claudePartial')));
    })));
  } else if (q?.stats) {
    body.push(el('p', { class: 'notice' }, icon('circleAlert'), t('claudeActivityHint')));
  } else {
    const missing = q?.source === 'noCli';
    body.push(el('div', { class: 'plan-panel empty-plan' }, icon('circleDashed', 24),
      el('strong', {}, t(!q && !app.checkedQuota ? 'claudeUsageWaiting' : missing ? 'claudeMissing' : 'claudeNoData')),
      el('p', {}, t(missing ? 'claudeMissingHint' : 'claudeNoDataHint'))));
  }
  if (q?.stats) {
    const requests = (k) => q.stats[k] == null ? '—' : credits(q.stats[k]);
    body.push(el('div', { class: 'activity-counts' }, el('strong', {}, t('claudeActivity')),
      el('span', {}, t('claudeActivity24'), ' ', el('b', {}, requests('dayRequests'))),
      el('span', {}, t('claudeActivity7d'), ' ', el('b', {}, requests('weekRequests')))));
  }
  body.push(el('p', { role: 'status', class: 'plan-feedback' }, hint || t('claudeRefreshInfo')));
  const refresh = btn('refresh', planBusy ? 'checking' : 'claudeRefresh', async () => {
    if (planBusy) return;
    planBusy = true;
    refresh.classList.add('spin'); refresh.disabled = true;
    refresh.replaceChildren(icon('refresh'), t('checking'));
    let ok = false;
    try { ok = await relay.refreshClaude(); } catch { /* no fresh report */ }
    planBusy = false;
    if ($('detail').open && $('detail').dataset.plan === 'true') {
      showClaude(appOf('claude'), t(ok ? 'updated' : 'claudeRefreshFailed'));
      $('detail').querySelector('.refresh-plan')?.focus({ preventScroll: true });
    }
  }, 'primary refresh-plan' + (planBusy ? ' spin' : ''));
  refresh.disabled = planBusy;
  dialog(t('claudePlan'), body, [btn('History', 'viewEvents', () => historyFor('claude')), btn('Settings', 'appSettings', () => settingsFor('claude')), refresh]);
  $('detail').dataset.plan = 'true';
}
$('detail').addEventListener('close', () => { if (!$('detail').open) delete $('detail').dataset.plan; });

function quota(app) {
  if (app.quota?.credits) return creditRows(app.quota);
  if (app.id === 'claude' && app.quota && view.settings.apps.claude.usage) return claudeLane(app.quota);
  if (!app.quota) {
    const note = app.id === 'claude' ? (view.settings.apps.claude.usage ? app.checkedQuota ? 'claudeNoData' : 'claudeUsageWaiting' : 'claudeUsageOff') : app.id === 'workbuddy' ? 'creditSave' : app.id === 'codex' && !app.running ? 'notReady' : app.quotaFailed ? 'offline' : 'quotaPending';
    return el('span', { class: 'quota-note' }, t(note));
  }
  // Several model groups can share a window length; the tightest one matters.
  const tightest = new Map();
  for (const w of app.quota.windows) if (!tightest.has(w.hours) || tightest.get(w.hours).used < w.used) tightest.set(w.hours, w);
  // A saved reading is only as fresh as the app's last reply, so an old one says when it is from.
  const asOf = app.quotaFailed || app.quota.advisory && Date.now() - app.quota.at > 10 * 60_000 ? el('span', { class: 'quota-note' }, t('quotaAsOf', { time: t.time(app.quota.at) })) : null;
  if (!tightest.size) return el('span', { class: 'quota-note' }, t('offline'));
  return [...[...tightest.values()].sort((a, b) => a.hours - b.hours).map((w) => {
    const left = Math.max(0, Math.min(100, Math.round((100 - w.used) * 10) / 10)); const low = w.used >= view.settings.alertAt;
    return el('div', { class: `quota-row ${low ? 'low' : ''}`, title: w.resetsAt ? t('laneReset', { time: t.time(w.resetsAt) }) : '' },
      el('span', {}, t.window(w.hours)), el('span', { class: 'meter' }, el('i', { style: { width: `${left}%` } })), el('b', {}, `${left}%`));
  }), asOf];
}

function axis(now) {
  const ticks = [];
  const first = new Date(now - BEFORE); first.setMinutes(0, 0, 0);
  for (let at = first.getTime() + HOUR; at < now + AFTER; at += HOUR) {
    const hour = new Date(at).getHours(); const x = place(at, now);
    if (x < 4 || x > 96) continue;
    const step = range / 6 * (trackWidth() < 415 ? 2 : 1);
    const labelled = hour % step === 0 && Math.abs(x - 200 / 3) * trackWidth() > 5600;
    ticks.push(el('span', { class: `tick ${labelled ? 'major' : ''}`, style: { left: `${x}%` } }, labelled ? `${String(hour).padStart(2, '0')}:00` : ''));
  }
  return el('div', { class: 'axis' }, el('b', {}, t('overview')), el('div', {}, ticks,
    el('span', { class: 'now', style: { left: `${place(now, now)}%` } }, t('now'), ' ', clock(now))), el('b', {}, t('available')));
}


function showEvents(app, items) {
  dialog(app.name, items.map((p) => el('div', { class: 'event-line' },
    el('span', { class: 'pin mini ' + p.kind }, icon(PIN[p.kind].icon, 12)),
    el('time', {}, t.time(p.at)), el('b', {}, t(PIN[p.kind].label)), el('span', {}, p.title || ''))),
  [button(t('viewEvents'), () => historyFor(app.id, items.length === 1 && items[0].kind !== 'reset' ? items[0].title : ''))]);
}
function showApp(app) {
  if (app.id === 'claude' && app.on && app.installed && view.settings.apps.claude.usage) return showClaude(app);
  const q = app.on && app.installed && app.quota;
  const c = q?.credits;
  const body = [el('p', {}, t('app.' + app.id))];
  if (app.error) body.push(el('p', { class: 'warn' }, t('readError', { error: app.error })));
  if (q?.at) body.push(el('p', {}, t('quotaAsOf', { time: t.time(q.at) })));
  if (app.quotaFailed && app.on) body.push(el('p', { class: 'warn' }, t('why.quotaFailed')));
  if (q?.unknown) body.push(el('p', { class: 'warn' }, t('why.quotaUnverified')));
  if (c) {
    body.push(el('div', { class: 'credit-detail' }, creditRows(q)));
    if (c.days) {
      const max = Math.max(...c.days, 1);
      const last = c.midnight || Date.now();
      body.push(el('h3', {}, t('creditChart')), el('div', { class: 'chart' }, c.days.map((n, i) => {
        const date = new Date(last + (i - 6) * HOUR * 24).toLocaleDateString(t.lang === 'zh' ? 'zh-CN' : 'en-US', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' });
        return el('div', { title: date + ' · ' + credits(n) }, el('b', {}, credits(n)), el('i', { style: { height: `${Math.max(2, n * 76 / max)}px` } }), date);
      })), el('p', {}, t('creditZone')));
    }
    if (c.balanceAt) body.push(el('p', {}, t('creditLeftHint', { set: credits(c.balanceSet), time: t.time(c.balanceAt) })));
  } else if (q?.windows?.length) {
    body.push(el('h3', {}, t('allGroups')));
    for (const w of q.windows) body.push(el('div', { class: 'window-detail' },
      el('span', {}, w.group || app.name, ' · ', t.window(w.hours)), el('b', {}, t('left', { n: Math.max(0, Math.round((100 - w.used) * 10) / 10) })),
      el('small', {}, w.resetsAt ? t('resetTime', { time: t.time(w.resetsAt) }) : t('noReset'))));
  } else body.push(el('p', {}, !app.installed ? t('notInstalled') : !app.on ? t('off') : app.id === 'workbuddy' ? t('creditNoData') : quota(app)));
  dialog(app.name, body, [btn('History', 'viewEvents', () => historyFor(app.id)), btn('Settings', app.id === 'workbuddy' ? 'creditUpdate' : 'appSettings', () => settingsFor(app.id), 'primary')]);
}
function taskReason(task) {
  if (task.preflightError) return t.error(task.preflightError);
  if (task.why === 'otherTool') return t('handingOff', { tool: view.switcher || 'Cockpit Tools' });
  if (task.why === 'tooMany') return t('capReached', { n: view.settings.maxPerDay });
  if (task.why === 'quotaFailed' && appOf(task.app)?.quota?.unknown) return t('why.quotaUnverified');
  if (task.why === 'deferred') return t('why.deferred', { time: t.time(task.deferredUntil) });
  if (task.why === 'assist') return t('why.pasting');
  const reset = resetFor(task);
  return task.why === 'quota' && reset > Date.now() ? t('why.quotaAt', { time: t.time(reset) }) : t('why.' + (task.running ? 'running' : task.why), { tool: view.switcher || 'Cockpit Tools' });
}
function retryNote(task, reset) {
  if (task.why === 'tooMany' && task.retryAt) return el('small', {}, t('capTime', { time: t.time(task.retryAt) }));
  if (task.retryAt > Date.now()) {
    const n = Math.ceil((task.retryAt - Date.now()) / 1000);
    return el('small', { 'data-until': String(task.retryAt) }, t('dueSeconds', { n }));
  }
  return reset > Date.now() && task.why === 'quota' ? el('small', {}, eta(reset)) : null;
}
function resumeTask(task, control) {
  const app = appOf(task.app);
  const send = (b) => act(b, async () => {
    const result = await relay.resume(task.app, task.key);
    $('detail').close(); return result;
  }, app.mode === 'assist' ? 'copied' : 'sent');
  if (app.mode === 'assist' || task.why === 'ask') return send(control);
  dialog(t('manual'), [el('strong', {}, task.title), el('p', {}, taskReason(task)),
    el('p', {}, task.why === 'failed' ? t('retryHint') : t('override')), el('pre', {}, view.settings.message || view.defaultMessage)],
  [button(t('cancel'), () => $('detail').close()), btn('play', 'resume', (e) => send(e.currentTarget), 'primary')]);
}
function snoozeTask(task) {
  const set = async (n) => {
    $('detail').close();
    try {
      const result = await relay.defer(task.app, task.key, n);
      if (result?.ok === false) return toast(t.error(result.error));
      if (n) toast(t('why.deferred', { time: t.time(Date.now() + n * 60000) }), () => set(0));
      else toast(t('restored'));
    } catch { toast(t.error('unexpected')); }
  };
  dialog(t('defer'), [el('strong', {}, task.title), el('p', {}, t('deferHint'))],
    (task.why === 'deferred' ? [0, 30, 60, 480] : [30, 60, 480]).map((n) => button(t(n ? 'defer' + n : 'deferOff'), () => set(n))));
}
function taskRow(task) {
  const app = appOf(task.app);
  const why = task.running ? 'running' : task.why;
  const reset = resetFor(task);
  const assist = app.mode === 'assist';
  const actions = [];
  const flag = why === 'deferred' ? 'deferred' : why === 'ignored' ? 'labelIgnore' : why === 'copied' ? 'copiedLabel' : !isOpen(task) ? 'labelDone' : task.running ? 'labelRun' : ['ask', 'assist'].includes(why) ? 'labelReady' : attention(task) ? 'labelAction' : why === 'quota' ? 'labelWait' : 'waiting';
  if (!task.running && !['accountDisabled', 'ignored', 'handled', 'off'].includes(why)) {
    actions.push(btn(assist ? 'copy' : 'play', assist ? 'assist' : why === 'failed' ? 'retry' : 'resume', (e) => resumeTask(task, e.currentTarget), attention(task) && why !== 'copied' ? 'primary' : ''));
  }
  if (why === 'copied') actions.push(button(t('assistSent'), (e) => act(e.currentTarget, async () => {
    const result = await relay.verifyAssist(task.key);
    if (result?.ok) toast(t(result.changed ? 'assistProgress' : 'assistWaiting'));
    return result;
  }), 'primary'));
  if (!assist) actions.push(btn('external', 'open', (e) => act(e.currentTarget, () => relay.open(task.app, task.key), view.demo ? 'simulated' : null), 'plain'));
  const ignore = async (on) => {
    try {
      await relay.ignore(task.app, task.key, on);
      toast(t(on ? 'ignored' : 'undone'), on ? () => ignore(false) : null);
    } catch { toast(t.error('unexpected')); }
  };
  const canDefer = !task.running && task.action === 'wait' && !app.blocked;
  if (canDefer) {
    const label = t('defer');
    const later = button(icon('clock', 16), () => snoozeTask(task), 'plain delay');
    later.title = label; later.setAttribute('aria-label', label); actions.push(later);
  }
  if (why === 'ignored') actions.push(button(t('unignore'), () => ignore(false)));
  else if (isOpen(task) && !task.running) actions.push(button(t('ignore'), () => ignore(true), 'plain'));
  const details = () => dialog(t('session'), [el('h3', {}, app.name, ' · ', task.title),
    el('p', {}, t('reason.' + task.reason), ' · ', t('stoppedAt', { time: t.time(task.at) })), el('p', {}, taskReason(task), ' ', retryNote(task, reset)),
    task.cwd && el('pre', {}, task.cwd)], [canDefer ? btn('clock', 'defer', () => snoozeTask(task)) : null, btn('History', 'viewEvents', () => historyFor(app.id, task.title)),
    ['tooMany', 'accountChanged', 'off'].includes(why) ? btn('Settings', 'editRules', () => { $('detail').close(); navigate('Settings', 'rules'); }, 'primary') : null]);
  return el('li', { class: 'task' },
    el('button', { class: 'task-info', title: [app.name, task.title, task.cwd].filter(Boolean).join('\n'), onclick: details },
      badge(app, true), el('span', { class: 'task-text' }, el('b', {}, task.title), el('small', {}, app.name, ' · ', t('stoppedAt', { time: t.time(task.at) })))),
    el('div', { class: 'task-state' }, el('span', { class: 'flag ' + flag }, t(flag)),
      el('span', { title: t('reason.' + task.reason) }, taskReason(task), retryNote(task, reset))),
    el('div', { class: 'task-actions' }, actions));
}

// ---------- History ----------
function historyPage() {
  const search = el('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), value: filters.text, oninput: (e) => { filters.text = e.target.value; renderLog(); } });
  const filter = (key, title, options) => el('select', { 'aria-label': t(title), onchange: (e) => { filters[key] = e.target.value; renderLog(); } },
    [['', t(title)], ...options].map(([k, name]) => el('option', { value: k, selected: filters[key] === k }, name)));
  const head = el('div', { class: 'log-head' }, el('h2', {}, t('tabHistory')), el('span', { id: 'logCount' }),
    btn('download', 'exportLog', (e) => act(e.currentTarget, async () => { if (await relay.export()) toast(t('exported')); })));
  const toolbar = el('div', { class: 'toolbar' }, el('label', { class: 'search' }, icon('search'), search),
    filter('app', 'appFilter', view.apps.map((a) => [a.id, a.name])),
    filter('type', 'typeFilter', ['lifecycle', 'cost', 'errors', 'event.account'].map((k) => [k, t(k)])),
    button(t('clear'), () => historyFor(''), 'plain'));
  const results = el('div', { id: 'log-results' });
  queueMicrotask(renderLog);
  return [head, toolbar, results];
}
function renderLog() {
  if (!$('log-results')) return;
  const events = [...view.history].sort((a, b) => b.at - a.at).filter((e) => {
    if (filters.app && e.app !== filters.app) return false;
    if (filters.type && !({ lifecycle: ['stopped', 'resumed', 'finished', 'ready', 'deferred'], cost: ['quota', 'credits'], errors: ['failed', 'disabled'], 'event.account': ['account'] })[filters.type].includes(e.type)) return false;
    return [e.title, t('event.' + e.type), t.event(e, appOf(e.app)?.name)].join(' ').toLowerCase().includes(filters.text.toLowerCase().trim());
  });
  $('logCount').textContent = t('logCount', { n: events.length }) + (view.history.length === 200 ? ' · ' + t('logLimit') : '');
  const days = new Map();
  for (const event of events) {
    const day = new Date(event.at).setHours(0, 0, 0, 0);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(event);
  }
  const today = new Date().setHours(0, 0, 0, 0);
  const label = (day) => { const ago = Math.round((today - day) / 86400_000); return ago === 0 ? t('today') : ago === 1 ? t('yesterday') : new Date(day).toLocaleDateString(t.lang === 'zh' ? 'zh-CN' : 'en-US'); };
  $('log-results').replaceChildren(...[...days].flatMap(([day, entries]) => [el('h3', { class: 'day' }, label(day)),
    el('ul', { class: 'log' }, entries.map((e) => el('li', {}, el('time', {}, clock(e.at)), badge(appOf(e.app) || { id: 'apps' }, true),
      el('span', { class: 'flag ' + e.type }, t('event.' + (e.note === 'assist' ? 'assist' : e.type))), el('span', {}, t.event(e, appOf(e.app)?.name || e.app))))) ]));
  if (!events.length) $('log-results').append(el('div', { class: 'empty' }, icon('search', 22), t(view.history.length ? 'noMatches' : 'historyEmpty')));
}

// ---------- Settings ----------
async function save(patch, refresh = false, success = 'saved') {
  let error;
  try { error = (await relay.settings(patch, success === 'reverted'))?.error; } catch { error = 'unexpected'; }
  if (error || refresh) {
    const top = $('page').scrollTop;
    render(await relay.view(), true); $('page').scrollTop = top;
  }
  toast(error ? t.error(error) : t(success));
}

function field(label, control, { hint, tall, sub } = {}) {
  const id = `f${field.count = (field.count || 0) + 1}`;
  const target = control.matches('input, select, textarea') ? control : control.querySelector('input, select, textarea');
  target.id = id;
  return el('div', { class: `field ${tall ? 'tall' : ''} ${sub ? 'sub' : ''}` }, el('label', { for: id }, label), hint ? el('small', {}, hint) : null, el('div', { class: 'control' }, control));
}
const check = (value, patch) => el('input', { type: 'checkbox', checked: value, onchange: (e) => save(patch(e.target.checked)) });
const number = (value, min, max, unit, patch) => el('span', { class: 'control' }, el('input', { type: 'number', value: String(value), min: String(min), max: String(max), onchange: (e) => { e.target.value = Math.min(max, Math.max(min, Math.round(e.target.value) || min)); save(patch(Number(e.target.value))); } }), unit);
const choose = (value, options, patch) => el('select', { onchange: (e) => save(patch(e.target.value)) }, Object.entries(options).map(([key, label]) => el('option', { value: key, selected: key === value }, label)));


function balanceInput({ balance, balanceAt }) {
  const input = el('input', { type: 'number', min: '0', max: '999999999.99', step: '0.01', inputmode: 'decimal', placeholder: '1234.56', value: balanceAt ? String(balance) : '' });
  const apply = (clear) => {
    if (!clear && (!input.value.trim() || !input.checkValidity())) { input.focus(); toast(t.error('invalid')); return; }
    return save({ apps: { workbuddy: { balance: clear ? 0 : Number(input.value), balanceAt: clear ? 0 : Date.now() } } }, true);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') apply(false); });
  return el('div', { class: 'inline' }, input, button(t(balanceAt ? 'creditUpdate' : 'creditSave'), () => apply(false), 'primary'),
    balanceAt ? button(t('creditClear'), () => apply(true), 'plain') : null,
    balanceAt ? el('small', {}, t('creditSetAt', { time: t.time(balanceAt) })) : null);
}
function modeControl(s) {
  const options = Object.entries(modes).map(([key, [symbol, label]]) => [key, [icon(symbol, 16), t(label)]]);
  const change = (mode) => {
    if (mode !== view.settings.mode) save({ mode }, true, mode === 'continuous' ? 'continuousOn' : 'saved');
  };
  return el('section', { class: 'mode-card ' + s.mode },
    el('div', { class: 'mode-title' }, el('h3', {}, t('modeTitle')), segments(options, s.mode, change, t('modeTitle'))),
    el('p', {}, t(s.mode + 'Desc')),
    el('p', { class: 'mode-note' }, icon(s.mode === 'continuous' ? 'circleCheck' : 'infinity', 16), t(s.mode === 'continuous' ? 'continuousNote' : 'modeWarning')));
}
function settingsPage() {
  const s = view.settings;
  const time = (key) => el('input', { type: 'time', value: s.quietHours[key], 'aria-label': t(key), required: true, onchange: (e) => {
    if (e.target.value) save({ quietHours: { [key]: e.target.value } }); else e.target.value = view.settings.quietHours[key];
  } });
  const items = { rules: ['Track', 'setWhen'], apps: ['apps', 'setApps'], alerts: ['bell', 'setNotify'], general: ['Settings', 'setGeneral'] };
  const menu = el('aside', {}, Object.entries(items).map(([key, [symbol, text]]) => el('button', {
    type: 'button', 'aria-current': String(key === group), onclick: () => navigate('Settings', key),
  }, icon(symbol, 18), t(text))), el('p', { class: 'foot' }, t('version', { v: view.version }), el('br'), t('privacy')));
  const fields = (...nodes) => el('section', {}, nodes);
  const pages = {
    rules: () => [
      modeControl(s),
      fields(field(t('setRestarted'), check(s.resumeRestarted, (resumeRestarted) => ({ resumeRestarted })), { hint: t('setRestartedHint') }),
        field(t('setAge'), number(s.maxAgeHours, 1, 168, t('hours'), (maxAgeHours) => ({ maxAgeHours }))),
        s.mode === 'auto' ? field(t('setMax'), number(s.maxPerDay, 1, 20, t('times'), (maxPerDay) => ({ maxPerDay }))) : null,
        field(t('setQuiet'), el('span', { class: 'control' }, check(s.quietHours.on, (on) => ({ quietHours: { on } })), t('from'), time('from'), t('to'), time('to')), { hint: t('setQuietHint') })),
      fields(field(t('setMessage'), el('textarea', { placeholder: view.defaultMessage, onchange: (e) => save({ message: e.target.value.trim() }) }, s.message), { hint: t('messageHint'), tall: true }),
        field(t('setExclude'), el('textarea', { placeholder: 'D:\\example', spellcheck: 'false', onchange: (e) => save({ excludeFolders: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) }) }, s.excludeFolders.join('\n')), { hint: t('excludeHint'), tall: true }))],
    apps: () => view.apps.map((a) => el('section', { id: 'app-' + a.id },
      field([badge(a, true), a.name], check(s.apps[a.id].on, (on) => ({ apps: { [a.id]: { on } } })), { hint: t('app.' + a.id) }),
      a.mode === 'assist' ? null : s.mode === 'continuous' ? el('p', { class: 'managed' }, icon('infinity'), t('inherited')) :
        field(t('acrossAccounts'), check(s.apps[a.id].acrossAccounts, (acrossAccounts) => ({ apps: { [a.id]: { acrossAccounts } } })), { sub: true, hint: t('acrossHint') }),
      a.id === 'claude' ? field(t('claudeUsage'), el('input', { type: 'checkbox', checked: s.apps.claude.usage,
        onchange: (e) => save({ apps: { claude: { usage: e.target.checked } } }, true) }), { sub: true, hint: t('claudeUsageHint') }) : null,
      a.id === 'claude' && s.apps.claude.usage ? field(t('claudeLine'), el('input', { type: 'checkbox', checked: view.claudeLine,
        onchange: async (e) => {
          const input = e.target; input.disabled = true;
          try {
            const result = await relay.claudeLine(input.checked);
            if (result?.error) { input.checked = !input.checked; toast(t.error(result.error)); }
            else toast(t('saved'));
          } catch { input.checked = !input.checked; toast(t.error('unexpected')); }
          finally { input.disabled = false; }
        } }), { sub: true, hint: t('claudeLineHint') }) : null,
      a.id === 'workbuddy' ? field(t('creditBalance'), balanceInput(s.apps.workbuddy), { tall: true, hint: t('creditBalanceHint') }) : null)),
    alerts: () => [
      fields(...['stopped', 'ready', 'resumed', 'failed', 'quota'].map((key) => field(t('n' + key[0].toUpperCase() + key.slice(1)), check(s.notify[key], (on) => ({ notify: { [key]: on } }))))),
      fields(field(t('setAlert'), number(s.alertAt, 50, 100, '%', (alertAt) => ({ alertAt }))),
        field('WorkBuddy · ' + t('creditLimit'), el('span', { class: 'control' }, el('input', { type: 'number', min: '0', max: '999999999', step: '0.01', value: String(s.creditAlertBelow), onchange: (e) => {
          if (!e.target.value || !e.target.checkValidity()) { e.target.value = view.settings.creditAlertBelow; toast(t.error('invalid')); return; }
          save({ creditAlertBelow: Number(e.target.value) });
        } }), t('creditUnit')), { hint: t('limitHint') }))],
    general: () => [
      fields(field(t('setLanguage'), choose(s.language, { auto: t('langAuto'), zh: '中文', en: 'English' }, (language) => ({ language }))),
        field(t('setTheme'), choose(s.theme, { system: t('themeSystem'), light: t('themeLight'), dark: t('themeDark') }, (theme) => ({ theme }))),
        field(t('setLogin'), check(s.launchAtLogin, (launchAtLogin) => ({ launchAtLogin }))), field(t('setTray'), check(s.closeToTray, (closeToTray) => ({ closeToTray }))),
        field(t('interval'), number(s.intervalSeconds, 5, 600, t('seconds'), (intervalSeconds) => ({ intervalSeconds })), { hint: t('intervalHint') })),
      el('section', { class: 'revert' }, el('p', {}, t('revertHint')), button(t('revert'), () => save({ apps: { claude: { usage: false } } }, true, 'reverted')))],
  };
  return [el('div', { class: 'settings' }, menu, el('div', { class: 'settings-content' },
    el('div', { class: 'settings-title' }, el('h2', {}, t(items[group][1])), el('span', {}, icon('check', 15), t('savedAuto'))), pages[group]()))];
}

// ---------- Permission ----------

function renderPermission() {
  const dialog = $('permission'); const ask = view.permissions[0];
  if (!ask) { if (dialog.open) dialog.close(); dialog.dataset.id = ''; return; }
  if (dialog.dataset.id === ask.id) return;
  dialog.dataset.id = ask.id;
  const answer = (optionId) => relay.permission(ask.id, optionId);
  dialog.oncancel = (event) => { event.preventDefault(); answer(null); };
  dialog.replaceChildren(el('h2', {}, t('permTitle', { app: view.apps.find((a) => a.id === ask.app).name })), el('p', {}, t('permFor', { title: ask.title })), el('p', {}, t('permBody')),
    el('pre', {}, [ask.action, ask.detail].filter(Boolean).join('\n\n')),
    el('div', { class: 'row' }, ask.options.map((o) => button(t.has(o.kind) ? t(o.kind) : o.name, () => answer(o.optionId), o.kind === 'allow_once' ? 'primary' : ''))));
  if (!dialog.open) dialog.showModal();
}

relay.onClaude(async () => {
  const current = await relay.view();
  render(current);
  if ($('permission').open) return;
  const app = appOf('claude');
  if (app && view.settings.apps.claude.on && view.settings.apps.claude.usage) showClaude(app);
  else settingsFor('claude');
});
relay.onView(render);
relay.view().then(render);
setInterval(() => {
  if (!view || document.hidden || tab !== 'Track') return;
  for (const node of document.querySelectorAll('[data-until]')) {
    const n = Math.ceil((Number(node.dataset.until) - Date.now()) / 1000);
    node.textContent = n > 0 ? t('dueSeconds', { n }) : t('checking');
  }
}, 1000);
setInterval(() => { if (!document.hidden && view && tab === 'Track' && !document.activeElement?.closest('select')) render(view); }, 60_000);
