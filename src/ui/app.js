'use strict';
/* global i18n, relay, icon */
const HOUR = 3600_000;
const BEFORE = 12 * HOUR; const AFTER = 6 * HOUR; // the stretch of time the track shows
const $ = (id) => document.getElementById(id);
let view; let t; let tab = 'Track'; let showDone = false;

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

function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(toast.timer); toast.timer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}

async function act(control, action) {
  control.disabled = true;
  try {
    const result = await action();
    if (result?.ok === false) toast(t.error(result.error));
  } finally { control.disabled = false; }
}

function render(next) {
  view = next;
  t = i18n.translator(view.settings.language, view.locale);
  document.documentElement.lang = t.lang; document.title = t('appName'); $('name').textContent = t('appName');
  $('tabs').replaceChildren(...['Track', 'History', 'Settings'].map((name) => el('button', { class: 'tab', role: 'tab', type: 'button', 'aria-selected': String(tab === name), onclick: () => { tab = name; render(view); $('page').scrollTop = 0; } }, t(`tab${name}`))));
  const paused = view.pausedUntil > Date.now();
  $('topActions').replaceChildren(button(t('refresh'), (e) => act(e.target, relay.check)), paused ? button(t('unpause'), () => relay.pause(0), 'primary') : pauseMenu());
  // Redrawing the settings would throw away what is being typed.
  if (tab === 'Settings' && $('page').dataset.tab === 'Settings' && $('page').dataset.lang === t.lang) return renderPermission();
  Object.assign($('page').dataset, { tab, lang: t.lang });
  $('page').replaceChildren(...{ Track: trackPage, History: historyPage, Settings: settingsPage }[tab]());
  if (tab === 'Track') requestAnimationFrame(layoutLabels);
  renderPermission();
}

function pauseMenu() {
  const menu = el('select', { class: 'button', 'aria-label': t('pause'), onchange: (e) => relay.pause(Number(e.target.value)) },
    el('option', { value: '' }, t('pause')), el('option', { value: '60' }, t('pause1')), el('option', { value: '480' }, t('pause8')), el('option', { value: '5256000' }, t('pauseOn')));
  return menu;
}

// ---------- Track ----------

function trackPage() {
  const now = Date.now();
  const installed = view.apps.filter((a) => a.installed);
  const tasks = installed.flatMap((a) => a.tasks);
  const open = tasks.filter((x) => x.running || x.action !== 'none' || x.why === 'accountDisabled' || x.why === 'tooMany').sort((a, b) => b.at - a.at);
  const done = tasks.filter((x) => !open.includes(x)).sort((a, b) => b.at - a.at);
  if (view.checkedAt && !installed.length) return [el('div', { class: 'empty' }, t('noneInstalled'))];

  const paused = view.pausedUntil > now;
  const summary = paused ? (view.pausedUntil - now > 30 * 24 * HOUR ? t('pausedManual') : t('pausedUntil', { time: t.time(view.pausedUntil) })) : open.length ? t('waitingN', { n: open.length }) : t('allMoving');
  return [
    !view.history.length && !tasks.length ? welcome() : null,
    el('p', { class: 'status' }, el('strong', {}, summary), el('span', {}, t('watching', { n: installed.filter((a) => a.on).length }))),
    el('div', { class: 'track' }, view.apps.map((a) => lane(a, now)), axis(now)),
    legend(),
    el('h2', {}, t('tasksHeading')),
    open.length ? el('ul', { class: 'tasks' }, open.map(taskRow)) : el('div', { class: 'empty' }, el('strong', {}, t('emptyTitle')), el('p', {}, t('emptyBody'))),
    done.length ? button(t(showDone ? 'hideDone' : 'showDone', { n: done.length }), () => { showDone = !showDone; render(view); }, 'plain') : null,
    done.length && showDone ? el('ul', { class: 'tasks' }, done.map(taskRow)) : null,
  ].filter(Boolean);
}

/** First run: nothing has happened yet, so say how it works instead of showing an empty track. */
function welcome() {
  const state = (a) => (!a.installed ? ['missing', 'startMissing'] : a.running ? ['ok', 'startRunning'] : ['found', 'startFound']);
  return el('section', { class: 'welcome' },
    el('h2', {}, t('startTitle')), el('p', {}, t('startBody')),
    el('ul', {}, view.apps.map((a) => { const [kind, key] = state(a); return el('li', { class: kind }, icon(kind === 'missing' ? 'circleDashed' : 'circleCheck', 18), el('b', {}, a.name), el('span', {}, t(key)), el('small', {}, t(`app.${a.id}`))); })),
    el('p', { class: 'welcome-foot' }, t('startTray')));
}

const place = (at, now) => ((at - (now - BEFORE)) / (BEFORE + AFTER)) * 100;
const clamp = (n) => Math.min(100, Math.max(0, n));
const PIN = {
  stopped: { icon: 'pause', label: 'pinStopped', tip: 'laneStopped' }, reset: { icon: 'timerReset', label: 'pinReset', tip: 'laneReset' },
  resumed: { icon: 'play', label: 'pinResumed', tip: 'laneResumed' }, finished: { icon: 'check', label: 'pinFinished', tip: 'laneFinished' },
  failed: { icon: 'x', label: 'pinFailed', tip: 'laneFailed' }, disabled: { icon: 'ban', label: 'pinDisabled', tip: 'laneDisabled' },
};

/** What happened in one lane: points in time, and stretches between them. */
function laneEvents(app, now) {
  const points = []; const bands = [];
  const same = (a, b) => (a.id && b.id ? a.id === b.id : a.title === b.title);
  const history = view.history.filter((e) => e.app === app.id).sort((a, b) => a.at - b.at);
  for (const [i, e] of history.entries()) {
    const kind = { stopped: 'stopped', disabled: 'disabled', resumed: 'resumed', finished: 'finished', failed: 'failed' }[e.type];
    if (!kind) continue;
    points.push({ kind, at: e.at, title: e.title });
    const next = history.slice(i + 1).find((x) => same(x, e) && x.type !== 'quota');
    if (e.type === 'stopped' && next && ['resumed', 'failed'].includes(next.type)) bands.push({ kind: 'wait', from: e.at, to: next.at });
    if (e.type === 'resumed' && next && ['finished', 'failed', 'stopped'].includes(next.type)) bands.push({ kind: 'run', from: e.at, to: next.at });
    if (e.type === 'resumed' && !next && app.tasks.some((x) => x.running && same(x, e))) bands.push({ kind: 'run', from: e.at, to: now });
  }
  for (const task of app.tasks) {
    if (!points.some((p) => p.at === task.at)) points.push({ kind: task.reason === 'account' ? 'disabled' : 'stopped', at: task.at, title: task.title });
    if (task.action !== 'wait') continue;
    const until = task.resetsAt && task.resetsAt > task.at ? task.resetsAt : now;
    bands.push({ kind: 'wait', from: task.at, to: Math.max(until, now) });
    if (task.resetsAt) points.push({ kind: 'reset', at: task.resetsAt, title: task.title });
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
    const gap = (BEFORE + AFTER) * (30 / (laneWidth || 800));
    const groups = [];
    for (const p of points.filter((x) => x.at > now - BEFORE && x.at < now + AFTER)) {
      const last = groups.at(-1);
      if (last && p.at - last.at < gap) last.items.push(p); else groups.push({ at: p.at, items: [p] });
    }
    for (const group of groups) {
      const top = group.items.at(-1); const pin = PIN[top.kind];
      const lines = group.items.map((p) => t(PIN[p.kind].tip, { time: t.time(p.at), title: p.title || '' }));
      run.append(el('button', { type: 'button', class: `pin ${top.kind}`, title: lines.join('\n'), 'aria-label': lines.join('; '), style: { left: `${place(group.at, now)}%` } },
        icon(pin.icon, 13), group.items.length > 1 ? el('span', { class: 'count' }, String(group.items.length)) : null),
      el('span', { class: `pin-label ${top.kind}`, style: { left: `${place(group.at, now)}%` } }, el('b', {}, clock(top.at)), t(pin.label)));
    }
  }
  return el('div', { class: `lane ${usable ? '' : 'quiet'}` },
    el('div', { class: 'lane-name' }, el('span', { class: `badge ${app.id}` }, { codex: 'Cx', claude: 'Cl', antigravity: 'Ag', workbuddy: 'WB' }[app.id] || app.name.slice(0, 2)),
      el('div', {}, el('b', {}, app.name), el('span', { class: `state ${tone}` }, state))),
    run, el('div', { class: 'lane-quota' }, usable ? quota(app) : null));
}

const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
let laneWidth = 0;

/** Labels go above the line, or below when the space above is taken; one that fits nowhere stays in the tooltip. */
function layoutLabels() {
  for (const run of document.querySelectorAll('.lane-run')) {
    laneWidth = run.clientWidth;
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
window.addEventListener('resize', () => { if (tab === 'Track') layoutLabels(); });

function legend() {
  const swatch = (kind) => el('span', { class: `swatch ${kind}` });
  const pin = (kind) => el('span', { class: `pin mini ${kind}` }, icon(PIN[kind].icon, 10));
  return el('div', { class: 'legend' },
    el('span', {}, pin('stopped'), t('pinStopped')), el('span', {}, swatch('wait'), t('keyWaiting')), el('span', {}, pin('reset'), t('pinReset')),
    el('span', {}, pin('resumed'), t('pinResumed')), el('span', {}, swatch('run'), t('keyRunning')), el('span', {}, pin('finished'), t('pinFinished')), el('span', {}, pin('failed'), t('pinFailed')));
}

function quota(app) {
  if (!app.quota) return el('span', { class: 'quota-note' }, app.id === 'claude' || app.id === 'workbuddy' ? t('noQuota') : t('quotaPending'));
  // Several model groups can share a window length; the tightest one matters.
  const tightest = new Map();
  for (const w of app.quota.windows) if (!tightest.has(w.hours) || tightest.get(w.hours).used < w.used) tightest.set(w.hours, w);
  return [...tightest.values()].sort((a, b) => a.hours - b.hours).map((w) => {
    const left = Math.max(0, Math.min(100, 100 - w.used)); const low = w.used >= view.settings.alertAt;
    return el('div', { class: `quota-row ${low ? 'low' : ''}`, title: w.resetsAt ? t('laneReset', { time: t.time(w.resetsAt) }) : '' },
      el('span', {}, t.window(w.hours)), el('span', { class: 'meter' }, el('i', { style: { width: `${left}%` } })), el('b', {}, `${left}%`));
  });
}

function axis(now) {
  const ticks = [];
  const first = new Date(now - BEFORE); first.setMinutes(0, 0, 0);
  for (let at = first.getTime() + HOUR; at < now + AFTER; at += HOUR) {
    const hour = new Date(at).getHours(); const x = place(at, now);
    if (x < 1 || x > 99) continue;
    const labelled = hour % 3 === 0 && Math.abs(at - now) > 0.9 * HOUR;
    ticks.push(el('span', { class: `tick ${labelled ? 'major' : ''}`, style: { left: `${x}%` } }, labelled ? `${String(hour).padStart(2, '0')}:00` : ''));
  }
  return el('div', { class: 'axis' }, el('div', {}, ticks, el('span', { class: 'now', style: { left: `${place(now, now)}%` } }, t('now'))));
}

function taskRow(task) {
  const app = view.apps.find((a) => a.id === task.app);
  const why = task.running ? 'running' : task.why;
  const text = why === 'quota' && task.resetsAt > Date.now() ? t('why.quotaAt', { time: t.time(task.resetsAt) }) : t(`why.${why}`, { tool: view.switcher || 'Cockpit Tools' });
  const tone = ['accountDisabled', 'tooMany', 'unknownReset'].includes(why) ? 'bad' : ['running', 'ready', 'handled'].includes(why) ? 'good' : ['ask', 'assist', 'accountChanged', 'login'].includes(why) ? 'act' : '';
  const actions = [];
  if (!task.running && why !== 'accountDisabled' && why !== 'ignored') {
    const main = ['ask', 'assist', 'accountChanged', 'unknownReset', 'tooMany', 'login'].includes(why);
    actions.push(button(t(app.mode === 'assist' ? 'assist' : 'resume'), (e) => act(e.target, () => relay.resume(task.app, task.key)), main ? 'primary' : ''));
  }
  if (app.mode !== 'assist') actions.push(button(t('open'), (e) => act(e.target, () => relay.open(task.app, task.key).then(() => null))));
  if (why === 'ignored') actions.push(button(t('unignore'), () => relay.ignore(task.app, task.key, false), 'plain'));
  else if (why !== 'handled' && !task.running) actions.push(button(t('ignore'), () => relay.ignore(task.app, task.key, true), 'plain'));
  return el('li', { class: 'task' },
    el('div', { class: 'task-title', title: task.title }, el('span', {}, app.name), task.title),
    el('div', { class: `task-why ${tone}` }, `${t(`reason.${task.reason}`)}，${t('stoppedAt', { time: t.time(task.at) })}。`.replace(/[，。]/g, (c) => (t.lang === 'zh' ? c : { '，': ', ', '。': '. ' }[c])), text),
    el('div', { class: 'task-folder', title: task.cwd || '' }, task.cwd || ''),
    el('div', { class: 'task-actions' }, actions));
}

// ---------- History ----------

function historyPage() {
  const head = el('div', { class: 'log-head' }, button(t('exportLog'), (e) => act(e.target, async () => { if (await relay.export()) toast(t('exported')); })));
  if (!view.history.length) return [head, el('div', { class: 'empty' }, t('historyEmpty'))];
  const days = new Map();
  for (const event of [...view.history].sort((a, b) => b.at - a.at)) {
    const day = new Date(event.at).setHours(0, 0, 0, 0);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(event);
  }
  const today = new Date().setHours(0, 0, 0, 0);
  const label = (day) => { const ago = Math.round((today - day) / 86400_000); return ago === 0 ? t('today') : ago === 1 ? t('yesterday') : new Date(day).toLocaleDateString(t.lang === 'zh' ? 'zh-CN' : 'en-US'); };
  const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return [head, ...[...days].flatMap(([day, events]) => [el('h2', { class: 'day' }, label(day)),
    el('ul', { class: 'log' }, events.map((e) => el('li', {}, el('time', {}, clock(e.at)), el('span', { class: e.type }, t(`event.${e.type}`)), el('span', {}, t.event(e, view.apps.find((a) => a.id === e.app)?.name || e.app)))))])];
}

// ---------- Settings ----------

async function save(patch) { await relay.settings(patch); toast(t('saved')); }

function field(label, control, { hint, tall, sub } = {}) {
  const id = `f${field.count = (field.count || 0) + 1}`;
  const target = control.matches('input, select, textarea') ? control : control.querySelector('input, select, textarea');
  target.id = id;
  return el('div', { class: `field ${tall ? 'tall' : ''} ${sub ? 'sub' : ''}` }, el('label', { for: id }, label), hint ? el('small', {}, hint) : null, el('div', { class: 'control' }, control));
}
const check = (value, patch) => el('input', { type: 'checkbox', checked: value, onchange: (e) => save(patch(e.target.checked)) });
const number = (value, min, max, unit, patch) => el('span', { class: 'control' }, el('input', { type: 'number', value: String(value), min: String(min), max: String(max), onchange: (e) => { e.target.value = Math.min(max, Math.max(min, Math.round(e.target.value) || min)); save(patch(Number(e.target.value))); } }), unit);
const choose = (value, options, patch) => el('select', { onchange: (e) => save(patch(e.target.value)) }, Object.entries(options).map(([key, label]) => el('option', { value: key, selected: key === value }, label)));

function settingsPage() {
  const s = view.settings;
  const time = (key) => el('input', { type: 'time', value: s.quietHours[key], 'aria-label': t(key), onchange: (e) => e.target.value && save({ quietHours: { [key]: e.target.value } }) });
  return [el('div', { class: 'settings' },
    el('h2', {}, t('setWhen')), el('section', {},
      field(t('setMode'), choose(s.mode, { auto: t('modeAuto'), ask: t('modeAsk') }, (mode) => ({ mode }))),
      field(t('setRestarted'), check(s.resumeRestarted, (resumeRestarted) => ({ resumeRestarted })), { hint: t('setRestartedHint') }),
      field(t('setAge'), number(s.maxAgeHours, 1, 168, t('hours'), (maxAgeHours) => ({ maxAgeHours }))),
      field(t('setMax'), number(s.maxPerDay, 1, 20, t('times'), (maxPerDay) => ({ maxPerDay }))),
      field(t('setQuiet'), el('span', { class: 'control' }, check(s.quietHours.on, (on) => ({ quietHours: { on } })), t('from'), time('from'), t('to'), time('to')), { hint: t('setQuietHint') }),
      field(t('setMessage'), el('textarea', { placeholder: view.defaultMessage, onchange: (e) => save({ message: e.target.value.trim() }) }, s.message), { hint: t('messageHint'), tall: true }),
      field(t('setExclude'), el('textarea', { placeholder: 'D:\\example', spellcheck: 'false', onchange: (e) => save({ excludeFolders: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) }) }, s.excludeFolders.join('\n')), { hint: t('excludeHint'), tall: true })),
    el('h2', {}, t('setApps')), el('section', {}, view.apps.flatMap((a) => [
      field(a.name, check(s.apps[a.id].on, (on) => ({ apps: { [a.id]: { on } } })), { hint: t(`app.${a.id}`) }),
      a.mode === 'assist' ? null : field(t('acrossAccounts'), check(s.apps[a.id].acrossAccounts, (acrossAccounts) => ({ apps: { [a.id]: { acrossAccounts } } })), { sub: true, hint: t('acrossHint') })])),
    el('h2', {}, t('setNotify')), el('section', {},
      ['stopped', 'resumed', 'failed', 'quota'].map((key) => field(t(`n${key[0].toUpperCase()}${key.slice(1)}`), check(s.notify[key], (on) => ({ notify: { [key]: on } })))),
      field(t('setAlert'), number(s.alertAt, 50, 100, '%', (alertAt) => ({ alertAt })))),
    el('h2', {}, t('setGeneral')), el('section', {},
      field(t('setLogin'), check(s.launchAtLogin, (launchAtLogin) => ({ launchAtLogin }))), field(t('setTray'), check(s.closeToTray, (closeToTray) => ({ closeToTray }))),
      field(t('setLanguage'), choose(s.language, { auto: t('langAuto'), zh: '中文', en: 'English' }, (language) => ({ language }))),
      field(t('setTheme'), choose(s.theme, { system: t('themeSystem'), light: t('themeLight'), dark: t('themeDark') }, (theme) => ({ theme })))),
    el('p', { class: 'foot' }, `${t('version', { v: view.version })}。`.replace('。', t.lang === 'zh' ? '。' : '. '), t('privacy')))];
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

relay.onView(render);
relay.view().then(render);
setInterval(() => { if (view && tab === 'Track' && !document.activeElement?.closest('select')) render(view); }, 60_000);
