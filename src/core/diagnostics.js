'use strict';
// Only include known fields. CLI error text can include titles, file paths or messages.
const errors = new Set(['appClosed', 'noResponse', 'noCli', 'noFolder', 'accountDisabled', 'limitedAgain', 'gone']);
const code = (error) => !error ? null : errors.has(error) ? error : 'unknown';
function diagnostics({ version, windows, settings, snapshot, processError }) {
  const { apps, history } = snapshot;
  return {
    version, windows, processError: code(processError),
    settings: {
      mode: settings.mode, intervalSeconds: settings.intervalSeconds, maxAgeHours: settings.maxAgeHours,
      maxPerDay: settings.maxPerDay, resumeRestarted: settings.resumeRestarted,
      message: Boolean(settings.message), excludeFolders: settings.excludeFolders.length,
      notify: settings.notify, alertAt: settings.alertAt, creditWarnings: settings.creditAlertBelow > 0,
    },
    apps: apps.map(({ id, installed, on, running, quota, quotaFailed, error, blocked, tasks }) => ({
      id, installed, on, running, blocked, error: code(error), quotaFailed,
      quota: quota && { at: quota.at, advisory: quota.advisory, allowed: quota.allowed,
        windows: quota.windows.map(({ hours, used, resetsAt }) => ({ hours, used, resetsAt })) },
      tasks: tasks.map(({ reason, at, resetsAt, action, why }) => ({ reason, at, resetsAt, action, why })),
    })),
    history: history.map(({ type, app, at, error, reason, note }) => ({ type, app, at, reason, note, error: code(error) })),
  };
}
module.exports = { diagnostics };
