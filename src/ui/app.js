'use strict';
/* global i18n, relay */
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
    el('p', { class: 'status' }, el('strong', {}, summary), el('span', {}, t('watching', { n: installed.filter((a) => a.on).length })),
      el('span', { class: 'key' }, ['stopped', 'reset', 'resumed', 'failed'].map((kind) => el('span', {}, el('i', { class: `mark ${kind}` }), t(`key${kind[0].toUpperCase()}${kind.slice(1)}`))))),
    el('div', { class: 'track', style: { '--now': `${(BEFORE / (BEFORE + AFTER)) * 100}%` } }, view.apps.map((a) => lane(a, now)), axis(now)),
    el('h2', {}, t('tasksHeading')),
    open.length ? el('ul', { class: 'tasks' }, open.map(taskRow)) : el('div', { class: 'empty' }, el('strong', {}, t('emptyTitle')), el('p', {}, t('emptyBody'))),
    done.length ? button(t(showDone ? 'hideDone' : 'showDone', { n: done.length }), () => { showDone = !showDone; render(view); }, 'plain') : null,
    done.length && showDone ? el('ul', { class: 'tasks' }, done.map(taskRow)) : null,
  ].filter(Boolean);
}

const place = (at, now) => ((at - (now - BEFORE)) / (BEFORE + AFTER)) * 100;

function lane(app, now) {
  const visible = (at) => at && at > now - BEFORE && at < now + AFTER;
  const pieces = [];
  const mark = (kind, at, text) => { if (visible(at)) pieces.push(el('button', { type: 'button', class: `mark ${kind}`, title: text, 'aria-label': text, style: { left: `${place(at, now)}%` } })); };
  for (const task of app.tasks) {
    mark('stopped', task.at, t('laneStopped', { time: t.time(task.at), title: task.title }));
    if (task.action !== 'wait' || !visible(task.at)) continue;
    const end = Math.min(Math.max(task.resetsAt || now, now), now + AFTER);
    pieces.push(el('div', { class: 'span', style: { left: `${place(task.at, now)}%`, width: `${place(end, now) - place(task.at, now)}%` } }));
    mark('reset', task.resetsAt, t('laneReset', { time: t.time(task.resetsAt) }));
  }
  for (const event of view.history.filter((e) => e.app === app.id)) {
    const { at } = event;
    if (event.type === 'stopped' && !app.tasks.some((task) => task.at === at)) mark('stopped', at, t('laneStopped', { time: t.time(at), title: event.title }));
    if (event.type === 'resumed') mark('resumed', at, t('laneResumed', { time: t.time(at), title: event.title }));
    if (event.type === 'failed') mark('failed', at, t('laneFailed', { time: t.time(at), title: event.title }));
  }
  const usable = app.installed && app.on;
  const state = !app.installed ? t('notInstalled') : !app.on ? t('off') : app.error ? t('readError', { error: app.error }) : app.blocked ? t('reason.account') : app.running ? t('running') : t('closed');
  return el('div', { class: `lane ${usable ? '' : 'quiet'}` }, el('div', { class: 'lane-name' }, el('b', {}, app.name), el('span', {}, state)), el('div', { class: 'lane-run' }, pieces), el('div', { class: 'lane-quota' }, usable ? quota(app) : null));
}

function quota(app) {
  if (!app.quota) return app.id === 'claude' || app.id === 'workbuddy' ? t('noQuota') : t('quotaPending');
  // Several model groups can share a window length; the tightest one matters.
  const tightest = new Map();
  for (const w of app.quota.windows) if (!tightest.has(w.hours) || tightest.get(w.hours).used < w.used) tightest.set(w.hours, w);
  return [...tightest.values()].sort((a, b) => a.hours - b.hours).map((w) => el('div', { class: 'quota-row', title: w.resetsAt ? t('laneReset', { time: t.time(w.resetsAt) }) : '' },
    el('span', {}, t.window(w.hours)), el('b', { class: w.used >= view.settings.alertAt ? 'low' : '' }, t('left', { n: Math.max(0, 100 - w.used) }))));
}

function axis(now) {
  const labels = [];
  const first = new Date(now - BEFORE); first.setMinutes(0, 0, 0);
  for (let at = first.getTime() + HOUR; at < now + AFTER; at += HOUR) {
    const hour = new Date(at).getHours();
    if (hour % 3 === 0 && Math.abs(at - now) > 0.9 * HOUR && place(at, now) > 2 && place(at, now) < 98) labels.push(el('span', { style: { left: `${place(at, now)}%` } }, `${String(hour).padStart(2, '0')}:00`));
  }
  return el('div', { class: 'axis' }, el('div', {}, labels, el('span', { class: 'now', style: { left: `${place(now, now)}%` } }, t('now'))));
}

function taskRow(task) {
  const app = view.apps.find((a) => a.id === task.app);
  const why = task.running ? 'running' : task.why;
  const text = why === 'quota' && task.resetsAt > Date.now() ? t('why.quotaAt', { time: t.time(task.resetsAt) }) : t(`why.${why}`);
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
