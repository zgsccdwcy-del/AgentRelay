'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const { Store } = require('../src/core/store');
const { Engine } = require('../src/core/engine');
const { Codex } = require('../src/core/adapters/codex');
const { Antigravity } = require('../src/core/adapters/antigravity');
const { languages } = require('../src/ui/i18n');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'relay-104-'));

function fixture(id, overrides = {}) {
  const store = new Store(temp());
  const task = {app:id, id:'sample', key:'sample-stop', title:'private title', cwd:'D:\\private',
    at:Date.now()-500000, resetsAt:Date.now()-120000, reason:'quota'};
  const state = { stops:[task], calls:0 };
  const a = { id, name:id, mode:id === 'workbuddy' ? 'assist' : 'auto', processNames:[],
    detect:()=>({installed:true,running:true,desktopRunning:id === 'claude'}),
    scan:()=>state.stops, quota:async()=>({windows:[],allowed:true}), account:()=> 'private account',
    resume:async()=>{ state.calls++; return {ok:true, note:id === 'workbuddy' ? 'assist':undefined}; }, ...overrides };
  const e = new Engine({adapters:[a],store,defaultMessage:()=> 'continue',listProcesses:()=>[]});
  return { e, state, store, a, task };
}

test('Codex refuses a stale turn and a nonempty queue before touching the CLI or wake link', async () => {
  const root = temp(); const db = new DatabaseSync(path.join(root,'queue_1.sqlite'));
  db.exec("CREATE TABLE queued_items(thread_id TEXT); INSERT INTO queued_items VALUES ('t')");
  db.close();
  const c = new Codex({home:root,env:{CODEX_HOME:root},openUrl:()=>assert.fail('unexpected wake')});
  const t = {id:'t',key:'turn'};
  assert.equal(c.preflight(t).error,'appClosed');
  c.exe = 'unused'; c.lastTurn = () => ({turn_id:'newer'});
  assert.equal(c.preflight(t).error,'gone');
  c.lastTurn = () => ({turn_id:'turn'});
  assert.equal((await c.resume(t,{message:'go'})).error,'alreadyQueued');
  assert.equal(c.preflight({...t,id:'another'}).ok,true);
});

test('Automatic preflight conflict is visible, never counted as a send and rechecks cleanly', async () => {
  const f = fixture('codex',{preflight:async()=>({ok:false,error:'alreadyQueued'})});
  await f.e.check();
  assert.equal(f.e.health()[0].blocker,'alreadyQueued');
  assert.equal(f.e.snapshot().apps[0].tasks[0].preflightError,'alreadyQueued');
  assert.equal(f.state.calls,0); assert.deepEqual(f.store.state.handled,{});
  f.a.preflight=async()=>({ok:true});
  await f.e.check(); await f.e.check();
  assert.equal(f.state.calls,1); assert.equal(f.e.health()[0].blocker,null);
});

test('An ignore or pause during asynchronous preflight wins over the queued action', async () => {
  const f = fixture('codex');
  f.a.preflight=async()=>{ f.store.state.pausedUntil=Date.now()+120000; return {ok:true}; };
  await f.e.check(); assert.equal(f.state.calls,0);
  f.a.preflight=async()=>{ f.store.state.ignored[f.task.key]=Date.now(); return {ok:true}; };
  assert.equal((await f.e.resumeNow('codex',f.task.key)).ok,false);
  assert.equal(f.state.calls,0);
});

test('Automatic and manual attempts racing through preflight dispatch only once', async () => {
  const f = fixture('codex'); let resolve, entered;
  const gate = new Promise((r)=>{resolve=r;});
  const started = new Promise((r)=>{entered=r;});
  f.a.preflight=async()=>{entered(); await gate; return {ok:true};};
  const scan = f.e.check();
  await started;
  const manual = f.e.resumeNow('codex',f.task.key);
  resolve(); await Promise.all([scan,manual]); await f.e.check();
  assert.equal(f.state.calls,1);
});

test('WorkBuddy recheck neither resends nor runs unrelated tasks, and verifies the same stop',async()=>{
  const f = fixture('workbuddy');
  await f.e.check();
  assert.equal((await f.e.verifyAssist(f.task.key)).ok,false);
  await f.e.resumeNow('workbuddy', f.task.key); await f.e.check();
  assert.equal(f.e.snapshot().apps[0].tasks[0].why,'copied');
  assert.equal(f.e.health()[0].tasks,1);
  f.e.check=()=>assert.fail('global check is not a paste verification');
  assert.deepEqual(await f.e.verifyAssist(f.task.key),{ok:true,changed:false});
  f.state.stops=[];
  assert.deepEqual(await f.e.verifyAssist(f.task.key),{ok:true,changed:true});
  assert.equal(f.e.health()[0].tasks,0); assert.equal(f.state.calls,1);
  for (const dict of Object.values(languages)) assert.ok(dict.assistSent);
});

test('Health preserves Desktop scan hints without exposing raw error paths or identifiers',async()=>{
  const f = fixture('claude',{desktopSessionCount:()=>2});
  f.state.stops=[]; await f.e.check();
  assert.equal(f.e.health()[0].note,'desktopSessionsHidden');
  f.a.scan=()=>{throw new Error('private title D:\\private');};
  await f.e.check(); assert.equal(f.e.health()[0].error,'healthScan');
  assert.doesNotMatch(JSON.stringify(f.e.health()),/private|sample-stop/);
  f.store.updateSettings({apps:{claude:{on:false}}}); await f.e.check();
  assert.equal(f.e.health()[0].note,null);
});

function acp(fail) {
  const home=temp(),dir=path.join(home,'.gemini','antigravity','conversations');
  fs.mkdirSync(dir,{recursive:true});
  const db = new DatabaseSync(path.join(dir,'test.db'));
  db.exec('CREATE TABLE steps (idx INTEGER, step_type INTEGER); INSERT INTO steps VALUES(3,17)');
  db.close();
  const a=new Antigravity({home,env:{}});a.command=()=> 'mock';
  const count={opens:0,prompts:0,closes:0};
  a.client=(_opts,handlers)=>{
    count.opens++;
    return { initialize:async()=>{},close:async()=>{count.closes++;},request:async(method)=>{
      if (method==='session/load' && count.opens===1) {
        if(fail==='before') throw Error('ECONNRESET');
        if(fail==='refused'){await handlers.onPermission({});throw Error('process exited');}
        if(fail==='disabled') throw Error('disabled in this account: network');
      }
      if (method==='session/prompt'){
        count.prompts++;if(fail==='after') throw Error('ECONNRESET');
      }
    }};
  };
  return {a,count,task:{id:'test',key:'test:3',cwd:home,store:'antigravity'}};
}
test('Antigravity retries one interrupted session load and submits one prompt',async()=>{
  const {a,count,task}=acp('before');
  assert.equal((await a.preflight({...task,key:'test:2'})).error,'gone');
  assert.equal((await a.resume(task,{message:'go'})).ok,true);
  assert.deepEqual(count,{opens:2,prompts:1,closes:2});
});
test('Antigravity never retries a prompt, a permission request or a disabled account',async()=>{
  for (const stage of ['after','refused','disabled']) {
    const {a,count,task}=acp(stage);
    const res=await a.resume(task,{message:'go',onPermission:async()=>null});
    assert.equal(res.ok,false);
    assert.deepEqual(count,{opens:1,prompts:stage==='after'?1:0,closes:1});
  }
});
