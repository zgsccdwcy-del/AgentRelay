'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const HOUR = 3600_000;

/** Run one read-only query. Other apps own these databases; never write to them. */
function query(file, sql, ...params) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA busy_timeout = 3000');
    return db.prepare(sql).all(...params);
  } finally { db.close(); }
}

/** Last records of a JSONL file, oldest first, without reading all of a huge file. */
function tailJsonl(file, bytes = 512 * 1024) {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    const read = fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8', 0, read).split('\n');
    if (start > 0) lines.shift();
    const records = [];
    for (const line of lines) {
      try { if (line.trim()) records.push(JSON.parse(line)); } catch { /* a line still being written */ }
    }
    return records;
  } finally { fs.closeSync(fd); }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

/** Only a hash is ever kept, so accounts can be told apart but not identified. */
function fingerprint(...parts) {
  const raw = parts.filter(Boolean).join('|');
  return raw ? crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16) : null;
}

/** Run a program to completion. Never rejects: failures come back as code/stderr. */
function run(command, args, { cwd, env, timeout = 60000 } = {}) {
  return new Promise((resolve) => {
    let stdout = ''; let stderr = ''; let settled = false;
    const finish = (code) => { if (!settled) { settled = true; clearTimeout(timer); resolve({ code, stdout, stderr }); } };
    const child = spawn(command, args, { cwd, env: env || process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => { child.kill(); stderr += 'timed out'; finish(-1); }, timeout);
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.on('error', (error) => { stderr += error.message; finish(-1); });
    child.on('close', finish);
  });
}

function findOnPath(name, env = process.env) {
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter)) {
    const file = dir && path.join(dir, name);
    if (file && fs.existsSync(file)) return file;
  }
  return null;
}

function listDirs(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name)); } catch { return []; }
}

const cleanTitle = (text, fallback) => (String(text || '').replace(/\s+/g, ' ').trim() || fallback || '').slice(0, 80);

/** "3h24m5s" -> milliseconds */
function parseDuration(text) {
  const match = /(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)(?:\.\d+)?s)?/.exec(text || '');
  if (!match || !match[0]) return null;
  const [, d = 0, h = 0, m = 0, s = 0] = match;
  return ((+d * 24 + +h) * 3600 + +m * 60 + +s) * 1000;
}

/** "3:20pm" in a time zone -> the first such moment after `after`. */
function nextClockTime(hour12, minute, meridiem, timeZone, after) {
  const target = ((+hour12 % 12) + (/p/i.test(meridiem) ? 12 : 0)) * 60 + +minute;
  let format;
  try { format = new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); } catch { return null; }
  const [h, m] = format.format(after).split(':').map(Number);
  const ahead = (target - (h * 60 + m) + 1440) % 1440 || 1440;
  return Math.floor(after / 60000) * 60000 + ahead * 60000;
}

module.exports = { HOUR, query, tailJsonl, readJson, fingerprint, run, findOnPath, listDirs, cleanTitle, parseDuration, nextClockTime };
