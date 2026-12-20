'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { tailJsonl, readJson, fingerprint, run, findOnPath, listDirs, cleanTitle, nextClockTime } = require('../util');

/** Claude Code, in the terminal or the desktop app. Continues with `claude --bg --resume`. */
class Claude {
  constructor({ home, env = process.env } = {}) {
    this.id = 'claude'; this.name = 'Claude'; this.mode = 'auto';
    this.processNames = ['claude.exe'];
    this.env = env; this.home = home;
    this.config = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
    this.desktopRoots = [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Claude-Data'), env.APPDATA].filter(Boolean);
  }

  detect(processes) {
    return { installed: fs.existsSync(path.join(this.config, 'projects')), running: processes.length > 0,
      startedAt: processes.length ? Math.min(...processes.map((p) => p.startedAt)) : null };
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
    for (const project of listDirs(path.join(this.config, 'projects'))) {
      for (const name of fs.readdirSync(project)) {
        const file = path.join(project, name);
        if (!name.endsWith('.jsonl') || fs.statSync(file).mtimeMs < since) continue;
        const records = tailJsonl(file);
        const last = records.findLast((r) => (r.type === 'assistant' || r.type === 'user') && !r.isSidechain);
        const stop = last && Claude.classify(last);
        // "sdk" sessions were started by another program, which looks after them itself.
        if (!stop || stop.at < since || /^sdk/.test(last.entrypoint || '')) continue;
        desktop ??= this.desktopSessions(since);
        const id = last.sessionId || path.basename(name, '.jsonl');
        const meta = desktop.get(id);
        if (meta?.archived) continue;
        const named = records.findLast((r) => r.customTitle || r.aiTitle || r.summary);
        tasks.push({ app: this.id, id, key: last.uuid, cwd: last.cwd, ...stop,
          title: cleanTitle(meta?.title || named?.customTitle || named?.aiTitle || named?.summary, path.basename(last.cwd || id)) });
      }
    }
    return tasks;
  }

  static classify(record) {
    if (!record.isApiErrorMessage) return null;
    const at = Date.parse(record.timestamp);
    if (record.error === 'oauth_org_not_allowed') return { at, reason: 'account' };
    if (record.error === 'authentication_failed') return { at, reason: 'login' };
    if (record.error !== 'rate_limit') return null;
    const resetsAt = record.apiErrorParams?.rate_limit_info?.resetsAt;
    if (resetsAt) return { at, reason: 'quota', resetsAt: resetsAt * 1000 };
    const text = (record.message?.content || []).map((block) => block.text || '').join(' ');
    const clock = /resets (\d{1,2})(?::(\d{2}))?\s*(am|pm) \(([^)]+)\)/i.exec(text);
    return { at, reason: 'quota', resetsAt: clock ? nextClockTime(clock[1], clock[2] || 0, clock[3], clock[4], at) : null };
  }

  /** Claude offers no quota read-out without its credentials, so the reset time decides. */
  async quota() { return null; }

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
