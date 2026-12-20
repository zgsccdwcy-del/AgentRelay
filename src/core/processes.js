'use strict';
// Lists running processes with path and start time through the Win32 API,
// which is far cheaper than starting PowerShell on every check.
let api;

function load() {
  if (api) return api;
  const koffi = require('koffi');
  const kernel32 = koffi.load('kernel32.dll');
  const FILETIME = koffi.struct('FILETIME', { low: 'uint32', high: 'uint32' });
  koffi.struct('PROCESSENTRY32W', {
    dwSize: 'uint32', cntUsage: 'uint32', th32ProcessID: 'uint32', th32DefaultHeapID: 'uintptr_t', th32ModuleID: 'uint32',
    cntThreads: 'uint32', th32ParentProcessID: 'uint32', pcPriClassBase: 'int32', dwFlags: 'uint32',
    szExeFile: koffi.array('char16', 260, 'String'),
  });
  api = {
    entrySize: koffi.sizeof('PROCESSENTRY32W'),
    snapshot: kernel32.func('intptr_t __stdcall CreateToolhelp32Snapshot(uint32 flags, uint32 pid)'),
    first: kernel32.func('bool __stdcall Process32FirstW(intptr_t snapshot, _Inout_ PROCESSENTRY32W *entry)'),
    next: kernel32.func('bool __stdcall Process32NextW(intptr_t snapshot, _Inout_ PROCESSENTRY32W *entry)'),
    open: kernel32.func('intptr_t __stdcall OpenProcess(uint32 access, bool inherit, uint32 pid)'),
    close: kernel32.func('bool __stdcall CloseHandle(intptr_t handle)'),
    image: kernel32.func('bool __stdcall QueryFullProcessImageNameW(intptr_t process, uint32 flags, _Out_ uint16 *name, _Inout_ uint32 *size)'),
    times: kernel32.func('bool __stdcall GetProcessTimes(intptr_t process, _Out_ FILETIME *created, _Out_ FILETIME *exited, _Out_ FILETIME *kernel, _Out_ FILETIME *user)'),
    FILETIME,
  };
  return api;
}

function details(pid) {
  const handle = api.open(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
  if (!handle) return null;
  try {
    const name = Buffer.alloc(2048); const size = [1024];
    if (!api.image(handle, 0, name, size)) return null;
    const created = {};
    if (!api.times(handle, created, {}, {}, {})) return null;
    const ticks = BigInt(created.high) * 4294967296n + BigInt(created.low);
    return { path: name.toString('utf16le', 0, size[0] * 2), startedAt: Number(ticks / 10000n) - 11644473600000 };
  } finally { api.close(handle); }
}

/** @param {Set<string>} names lower-case executable names */
function listProcesses(names) {
  if (process.platform !== 'win32') return [];
  load();
  const snapshot = api.snapshot(0x2, 0);
  const found = [];
  try {
    const entry = { dwSize: api.entrySize, szExeFile: '' };
    for (let ok = api.first(snapshot, entry); ok; ok = api.next(snapshot, entry)) {
      const name = entry.szExeFile.toLowerCase();
      if (!names.has(name)) continue;
      const info = details(entry.th32ProcessID);
      if (info) found.push({ pid: entry.th32ProcessID, name, ...info });
    }
  } finally { api.close(snapshot); }
  return found;
}

module.exports = { listProcesses };
