'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { tailJsonl, readJson, fingerprint, run, findOnPath, listDirs, cleanTitle, nextClockTime } = require('../util');

const { ClaudeUsage, parseActivity } = require('../claude-usage');

const STATUS_SCRIPT = 'agentrelay-claude-usage.ps1';
// Run by Claude Code on every status line refresh, with the session's details as JSON on standard input.
const STATUS_SOURCE = `# Written by AgentRelay. Shows Claude's plan usage in the status line and saves it for AgentRelay.
# Turn "Show Claude quota" off in AgentRelay's settings to remove it again.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json
$parts = @()
if ($data.model.display_name) { $parts += $data.model.display_name }
$limits = $data.rate_limits
if ($data.model -or $limits) {
  $file = Join-Path $PSScriptRoot 'claude-usage.json'
  $saved = [ordered]@{ at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
  foreach ($key in @('five_hour', 'seven_day')) {
    $w = $limits.$key
    if ($null -ne $w.used_percentage) {
      $saved[$key] = @{ used_percentage = $w.used_percentage; resets_at = $w.resets_at }
    }
  }
  $tmp = "$file.$PID.tmp"
  [IO.File]::WriteAllText($tmp, ($saved | ConvertTo-Json -Depth 5 -Compress))
  Move-Item -Force -LiteralPath $tmp -Destination $file
  if ($limits.five_hour) { $parts += ('5h {0:0}%' -f [double]$limits.five_hour.used_percentage) }
  if ($limits.seven_day) { $parts += ('7d {0:0}%' -f [double]$limits.seven_day.used_percentage) }
}
$parts -join ' | '
`;

/** Claude Code, in the terminal or the desktop app. Continues with `claude --bg --resume`. */
class Claude {
  constructor({ home, env = process.env, dataDir } = {}) {
    this.id = 'claude'; this.name = 'Claude'; this.mode = 'auto';
    this.processNames = ['claude.exe'];
    this.usage = new ClaudeUsage(this);
    this.env = env; this.home = home; this.dataDir = dataDir;
    this.usageFile = dataDir && path.join(dataDir, 'claude-usage.json');
    this.statusScript = dataDir && path.join(dataDir, STATUS_SCRIPT);
    this.config = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
    this.desktopRoots = [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Claude-Data'), env.APPDATA].filter(Boolean);
  }

  detect(processes) {
    const projects = fs.existsSync(path.join(this.config, 'projects'));
    const installed = projects || processes.length > 0 || Boolean(this.command() || this.desktopCommand());
    const desktopRunning = processes.some((p) => /\\WindowsApps\\Claude_[^\\]+\\app\\Claude\.exe$/i.test(p.path || ''));
    return { installed, running: processes.length > 0, desktopRunning,
      startedAt: processes.length ? Math.min(...processes.map((p) => p.startedAt)) : null };
  }

  desktopSessionCount(since = 0) {
    let count = 0;
    for (const root of this.desktopRoots) for (const profile of listDirs(root).filter((d) => /claude/i.test(path.basename(d))))
      for (const account of listDirs(path.join(profile, 'claude-code-sessions'))) for (const org of listDirs(account)) {
        for (const name of fs.readdirSync(org, { withFileTypes: true })) {
          if (!/^local_.*\.json$/.test(name.name)) continue;
          const file = path.join(org, name.name); const stat = fs.statSync(file, { throwIfNoEntry: false });
          if (stat?.mtimeMs >= since) count++;
        }
      }
    return count;
  }

  account() {
    for (const file of [path.join(this.config, '.claude.json'), path.join(this.home, '.claude.json')]) {
      const account = readJson(file)?.oauthAccount;
      if (account?.accountUuid) return fingerprint(account.accountUuid, account.organizationUuid);
    }
    return null;
  }

  /** Titles and archive flags that the desktop app keeps beside the transcripts. */
  desktopSessions(since) {
    const found = new Map();
    for (const root of this.desktopRoots) {
      for (const profile of listDirs(root).filter((d) => /claude/i.test(path.basename(d)))) {
        for (const account of listDirs(path.join(profile, 'claude-code-sessions'))) {
          for (const org of listDirs(account)) {
            for (const name of fs.readdirSync(org)) {
              const file = path.join(org, name);
              if (!/^local_.*\.json$/.test(name) || fs.statSync(file).mtimeMs < since) continue;
              const session = readJson(file);
              if (session?.cliSessionId) found.set(session.cliSessionId, { title: session.title, archived: session.isArchived });
            }
          }
        }
      }
    }
    return found;
  }

  scan({ since }) {
    const tasks = []; let desktop;
    const clean = new Map();
    for (const project of listDirs(path.join(this.config, 'projects'))) {
      for (const name of fs.readdirSync(project)) {
        if (!name.endsWith('.jsonl')) continue;
        const file = path.join(project, name);
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!stat || stat.mtimeMs < since) continue;
        // Remember only the file stamp of sessions without a stop. A candidate
        // is always read again before sending, even with an unchanged timestamp.
        const stamp = `${stat.mtimeMs}/${stat.size}`;
        if (this.clean?.get(file) === stamp) { clean.set(file, stamp); continue; }
        const records = tailJsonl(file);
        const last = records.findLast((r) => (r.type === 'assistant' || r.type === 'user') && !r.isSidechain);
        const stop = last && Claude.classify(last);
        // "sdk" sessions were started by another program, which looks after them itself.
        if (!stop || !last.uuid || /^sdk/.test(last.entrypoint || '')) { clean.set(file, stamp); continue; }
        if (stop.at < since) continue;
        desktop ??= this.desktopSessions(since);
        const id = last.sessionId || path.basename(name, '.jsonl');
        const meta = desktop.get(id);
        if (meta?.archived) continue;
        const named = records.findLast((r) => r.customTitle || r.aiTitle || r.summary);
        tasks.push({ app: this.id, id, key: last.uuid, cwd: last.cwd, ...stop,
          title: cleanTitle(meta?.title || named?.customTitle || named?.aiTitle || named?.summary, path.basename(last.cwd || id)) });
      }
    }
    this.clean = clean;
    return tasks;
  }

  static classify(record) {
    // A trailing user/tool message can also mean waiting for permission or a
    // manual stop. We have no reliable restart flag in the desktop or CLI log.
    if (!record.isApiErrorMessage) return null;
    const at = Date.parse(record.timestamp);
    if (!Number.isFinite(at)) return null;
    if (record.error === 'oauth_org_not_allowed') return { at, reason: 'account' };
    if (record.error === 'authentication_failed') return { at, reason: 'login' };
    if (record.error !== 'rate_limit') return null;
    const resetsAt = record.apiErrorParams?.rate_limit_info?.resetsAt;
    if (resetsAt) return { at, reason: 'quota', resetsAt: resetsAt * 1000 };
    const text = (record.message?.content || []).map((block) => block.text || '').join(' ');
    const clock = /resets (\d{1,2})(?::(\d{2}))?\s*(am|pm) \(([^)]+)\)/i.exec(text);
    return { at, reason: 'quota', resetsAt: clock ? nextClockTime(clock[1], clock[2] || 0, clock[3], clock[4], at) : null };
  }

  // These are display readings only. An interrupted task uses its own reset time.
  quota(options) { return this.usage.read(options); }
  static parseActivity(output) { return parseActivity(output); }

  /** Only look in Claude Desktop's normal versioned Windows installation layout. */
  desktopCommand() {
    if (!this.env.LOCALAPPDATA) return null;
    const candidates = [];
    for (const profile of listDirs(path.join(this.env.LOCALAPPDATA, 'Claude-Data'))) {
      if (!/^claude_[a-z0-9]+$/i.test(path.basename(profile))) continue;
      for (const version of listDirs(path.join(profile, 'claude-code'))) {
        if (!/^\d+\.\d+\.\d+$/.test(path.basename(version))) continue;
        for (const build of listDirs(version)) {
          if (!/^[a-f0-9]{8,64}$/i.test(path.basename(build))) continue;
          const exe = path.join(build, 'claude.exe');
          if (fs.existsSync(exe)) candidates.push({ exe, version: path.basename(version) });
        }
      }
    }
    return candidates.sort((a, b) => b.version.localeCompare(a.version, 'en', { numeric: true }))[0]?.exe || null;
  }

  /** Only compare identifiers in the session directory layout. A recent
   * Desktop project may predate a switch, so the result is just a hint. */
  desktopMismatch(account) {
    if (!account) return false;
    let latest = 0; let mismatch = false;
    for (const root of this.desktopRoots) {
      for (const profile of listDirs(root).filter((p) => /^claude(?:_|$)/i.test(path.basename(p)))) {
        for (const user of listDirs(path.join(profile, 'claude-code-sessions'))) {
          for (const org of listDirs(user)) {
            if (![user, org].every((p) => /^[\da-f-]{36}$/i.test(path.basename(p)))) continue;
            try {
              for (const name of fs.readdirSync(org)) {
                if (!/^local_.*\.json$/.test(name)) continue;
                const at = fs.statSync(path.join(org, name), { throwIfNoEntry: false })?.mtimeMs;
                if (at > latest) {
                  latest = at;
                  mismatch = account !== fingerprint(path.basename(user), path.basename(org));
                }
              }
            } catch { /* Desktop may be moving a session. */ }
          }
        }
      }
    }
    return mismatch;
  }

  get settingsFile() { return path.join(this.config, 'settings.json'); }

  get statusCommand() { return `powershell -NoProfile -ExecutionPolicy Bypass -File "${this.statusScript.replace(/\\/g, '/')}"`; }

  /** 'ours', 'none', 'other' (someone else's status line, left alone) or 'broken' (settings that do not parse). */
  statusLineState() {
    if (!fs.existsSync(this.settingsFile)) return 'none';
    let settings;
    try { settings = JSON.parse(fs.readFileSync(this.settingsFile, 'utf8')); } catch { return 'broken'; }
    const command = settings?.statusLine?.command;
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 'broken';
    if (!Object.hasOwn(settings, 'statusLine')) return 'none';
    const line = settings.statusLine;
    return this.statusScript && line?.type === 'command' && command === this.statusCommand &&
      line.padding === 0 && Object.keys(line).length === 3 ? 'ours' : 'other';
  }

  /** Adds or removes AgentRelay's status line in Claude Code's settings. Never replaces one the person set up. */
  setStatusLine(on) {
    if (!this.dataDir) return { ok: false, error: 'claudeNoData' };
    const state = this.statusLineState();
    if (state === 'broken') return { ok: false, error: 'claudeSettingsBroken' };
    if (on && state === 'other') return { ok: false, error: 'claudeStatusLineTaken' };
    if (on) {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.statusScript, STATUS_SOURCE.replace(/\n/g, '\r\n'), 'utf8');
    }
    if (on && state === 'ours') return { ok: true };
    if (!on && state !== 'ours') {
      fs.rmSync(this.usageFile, { force: true });
      return { ok: true };
    }
    const original = fs.existsSync(this.settingsFile) ? fs.readFileSync(this.settingsFile, 'utf8') : null;
    const settings = JSON.parse(original ?? '{}');
    const backup = `${this.settingsFile}.agentrelay-backup`;
    if (this.statusLineState() !== state) return { ok: false, error: 'claudeWriteFailed' };
    if (on) {
      if (original !== null) fs.copyFileSync(this.settingsFile, backup);
      settings.statusLine = { type: 'command', command: this.statusCommand, padding: 0 };
    } else delete settings.statusLine;
    fs.mkdirSync(this.config, { recursive: true });
    // Restore original formatting only if no other field has changed meanwhile.
    const restore = !on && JSON.stringify(readJson(backup)) === JSON.stringify(settings);
    const tmp = `${this.settingsFile}.relay-${process.pid}.tmp`;
    fs.writeFileSync(tmp, restore ? fs.readFileSync(backup) : `${JSON.stringify(settings, null, 2)}\n`, { flag: 'wx' });
    try {
      if ((fs.existsSync(this.settingsFile) ? fs.readFileSync(this.settingsFile, 'utf8') : null) !== original) return { ok: false, error: 'claudeWriteFailed' };
      fs.renameSync(tmp, this.settingsFile);
    } finally { fs.rmSync(tmp, { force: true }); }
    if (!on) {
      fs.rmSync(this.usageFile, { force: true });
      fs.rmSync(this.statusScript, { force: true });
    }
    return { ok: true };
  }

  command() {
    const local = path.join(this.home, '.local', 'bin', 'claude.exe');
    return fs.existsSync(local) ? local : findOnPath('claude.exe', this.env);
  }

  childEnv() {
    const env = { ...this.env };
    // Started from inside another Claude session, these would tie the new one to it. Plain user preferences stay.
    for (const key of Object.keys(env)) if (/^CLAUDE(CODE$|_PID$|_AGENT_SDK|_CODE_(?!MAX_|DISABLE_NONESSENTIAL|USE_|GIT_BASH))/.test(key)) delete env[key];
    return env;
  }

  async resume(task, { message }) {
    const command = this.command();
    if (!command) return { ok: false, error: 'noCli' };
    if (!fs.existsSync(task.cwd || '')) return { ok: false, error: 'noFolder' };
    // No permission flags: the session asks exactly as it would for its owner.
    const result = await run(command, ['--bg', '--resume', task.id, message], { cwd: task.cwd, env: this.childEnv() });
    if (result.code !== 0) return { ok: false, error: (result.stderr || result.stdout).trim().slice(-200) };
    return { ok: true, note: 'background' };
  }

  async open(task) {
    const command = this.command();
    if (command) await run(command, ['--desktop', '--resume', task.id], { cwd: fs.existsSync(task.cwd || '') ? task.cwd : undefined, env: this.childEnv(), timeout: 15000 });
  }
}

module.exports = { Claude };
