'use strict';
// Minimal Agent Client Protocol client (newline-delimited JSON-RPC over stdio).
// Used to continue a saved conversation in Antigravity and WorkBuddy.
const { spawn } = require('node:child_process');
const { StringDecoder } = require('node:string_decoder');

class AcpClient {
  /**
   * @param {{command:string,args:string[],cwd?:string,env?:object}} launch
   * @param {{onPermission?:(params:object)=>Promise<string|null>, onUpdate?:(update:object)=>void}} handlers
   */
  constructor(launch, handlers = {}) {
    this.handlers = handlers;
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = '';
    this.child = spawn(launch.command, launch.args, {
      cwd: launch.cwd, env: launch.env || process.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const decoder = new StringDecoder('utf8');
    let buffer = '';
    this.child.stdout.on('data', (chunk) => {
      buffer += decoder.write(chunk);
      let end;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, end).trim();
        buffer = buffer.slice(end + 1);
        if (line.startsWith('{')) this.#receive(line);
      }
    });
    this.child.stderr.on('data', (chunk) => { this.stderr = (this.stderr + chunk).slice(-4000); });
    this.child.stdin.on('error', () => {});
    this.exited = new Promise((resolve) => {
      const finish = (reason) => {
        for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(new Error(reason)); }
        this.pending.clear();
        resolve(reason);
      };
      this.child.on('error', (error) => finish(error.message));
      this.child.on('exit', (code) => finish(`process exited (${code})`));
    });
  }

  #write(message) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }

  #receive(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    if (message.method && message.id !== undefined) return void this.#serve(message);
    if (message.method) {
      if (message.method === 'session/update') this.handlers.onUpdate?.(message.params?.update || {});
      return;
    }
    const waiting = this.pending.get(message.id);
    if (!waiting) return;
    this.pending.delete(message.id);
    clearTimeout(waiting.timer);
    if (message.error) {
      waiting.reject(Object.assign(new Error(message.error.message || 'ACP error'), { code: message.error.code, data: message.error.data }));
    } else waiting.resolve(message.result);
  }

  async #serve(message) {
    if (message.method !== 'session/request_permission') {
      return this.#write({ id: message.id, error: { code: -32601, message: 'Method not supported' } });
    }
    let optionId = null;
    try { optionId = await this.handlers.onPermission?.(message.params); } catch { /* treated as cancelled */ }
    const outcome = optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' };
    this.#write({ id: message.id, result: { outcome } });
  }

  /** timeoutMs = 0 waits for as long as the process lives. */
  request(method, params, timeoutMs = 60000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = timeoutMs ? setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, timeoutMs) : null;
      this.pending.set(id, { resolve, reject, timer });
      this.#write({ id, method, params });
    });
  }

  notify(method, params) { this.#write({ method, params }); }

  initialize() {
    return this.request('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'agent-relay', version: require('../../package.json').version },
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
    });
  }

  async close() {
    this.child.stdin.end();
    const timer = setTimeout(() => this.child.kill(), 5000);
    await this.exited;
    clearTimeout(timer);
  }
}

module.exports = { AcpClient };
