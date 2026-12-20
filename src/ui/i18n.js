'use strict';
// Shared by the window (as a script) and the main process (as a module).
(function (root) {
  const zh = {
    appName: '接力', tabTrack: '跑道', tabHistory: '记录', tabSettings: '设置',
    watching: '正在留意 {n} 个应用', waitingN: '{n} 个任务停着', allMoving: '没有停下的任务', pausedUntil: '已暂停，{time} 恢复', pausedManual: '已暂停',
    pause: '暂停', pause1: '暂停 1 小时', pause8: '暂停 8 小时', pauseOn: '一直暂停', unpause: '恢复', refresh: '立即检查', now: '现在',
    notInstalled: '没有安装', off: '已关闭', running: '运行中', closed: '没有打开', readError: '读取失败：{error}',
    window: '{h} 小时', windowWeek: '本周', left: '剩 {n}%', noQuota: '不提供剩余额度', quotaPending: '正在查询额度',
    laneStopped: '{time} 停下：{title}', laneReset: '{time} 恢复额度', laneResumed: '{time} 接上：{title}', laneFailed: '{time} 没接上：{title}',
    tasksHeading: '停下的任务', emptyTitle: '现在没有停下的任务', emptyBody: '有任务因为额度用完停下时，会出现在这里，等额度恢复后自动接着做。',
    keyWaiting: '等额度', keyRunning: '接着在做', pinStopped: '停下', pinReset: '恢复额度', pinResumed: '接上', pinFinished: '完成', pinFailed: '没接上', pinDisabled: '账号停用',
    laneFinished: '{time} 完成：{title}', laneDisabled: '{time} 账号被停用：{title}',
    startTitle: '开始使用', startBody: '不需要在接力里登录任何账号。像平常一样在下面这些应用里登录和使用，接力会在后台留意；任务因为额度用完停下时，会出现在这条跑道上，额度恢复后自动接着做。',
    startRunning: '已找到，正在运行', startFound: '已找到，现在没打开', startMissing: '这台电脑上没有找到', startTray: '关掉窗口后，接力会留在任务栏右下角的托盘里继续工作。',
    noneInstalled: '没有找到 Codex、Claude、Antigravity 或 WorkBuddy。先安装并使用其中一个，再回到这里。',
    resume: '立即继续', assist: '复制指令并打开', open: '打开', ignore: '不再管它', unignore: '重新留意', showDone: '显示已处理的 {n} 个', hideDone: '收起已处理的',
    stoppedAt: '{time} 停下',
    'reason.quota': '额度用完', 'reason.restart': '应用重启时被打断', 'reason.account': '账号被停用', 'reason.login': '没有登录',
    'why.quota': '等额度恢复', 'why.quotaAt': '{time} 恢复额度后继续', 'why.unknownReset': '不知道何时恢复，请手动继续', 'why.appClosed': '打开应用后继续',
    'why.starting': '应用刚启动，稍等片刻', 'why.paused': '暂停中，恢复后继续', 'why.quietHours': '免打扰时段结束后继续', 'why.ask': '可以继续了，等你点一下',
    'why.assist': '可以继续了，需要你粘贴发送', 'why.accountChanged': '账号已经换了，需要你确认', 'why.ready': '马上继续', 'why.running': '正在进行',
    'why.login': '请先在应用里登录，再点继续', 'why.otherTool': '{tool} 切号后会自己续跑，先等它几分钟；它没接上的话再由接力来', 'why.handled': '已经接上过', 'why.ignored': '不再管它', 'why.off': '重启打断的任务已设为不处理', 'why.tooMany': '今天已经续过多次，请手动处理',
    'why.accountDisabled': '服务方停用了这个账号。接力不会绕开它，请先在对应应用里申诉。',
    'event.stopped': '任务停下', 'event.resumed': '已接上', 'event.finished': '已完成', 'event.failed': '没接上', 'event.quota': '额度快用完', 'event.account': '账号已更换', 'event.disabled': '账号被停用',
    'body.stopped': '{app}：{title}', 'body.stoppedReset': '{app}：{title}，{time} 恢复额度', 'body.resumed': '{app}：{title}', 'body.resumedBackground': '{app}：{title}，正在后台继续',
    'body.resumedAssist': '{app}：{title}，指令已复制，到对话框里粘贴发送', 'body.finished': '{app}：{title}', 'body.failed': '{app}：{title}。{error}',
    'body.quota': '{app} {window}额度已用 {used}%', 'body.account': '{app} 换了登录账号', 'body.disabled': '{app} 返回：账号因违反服务条款被停用',
    'error.appClosed': '应用没有打开', 'error.noResponse': '应用没有响应，请打开任务看一下', 'error.noCli': '没有找到它的命令行工具', 'error.noFolder': '任务所在的文件夹不存在了',
    'error.accountDisabled': '账号被停用', 'error.limitedAgain': '又遇到额度上限', 'error.gone': '这个任务已经不在列表里',
    historyEmpty: '还没有记录。任务停下、接上或失败时都会记在这里。', today: '今天', yesterday: '昨天', exportLog: '导出诊断信息', exported: '诊断信息已保存，不含账号和对话内容',
    setWhen: '怎么继续', setMode: '额度恢复后', modeAuto: '自动继续', modeAsk: '先问我', setMessage: '继续时发送的话', messageHint: '留空就用默认的话。',
    setRestarted: '也继续因应用重启被打断的任务', setRestartedHint: '目前只支持 Codex。', setAge: '只管最近多少小时内停下的', setMax: '同一个任务每天最多自动继续几次',
    setApps: '留意哪些应用', acrossAccounts: '换账号后也自动继续', acrossHint: '用多个账号接力可能违反服务条款，并导致账号被停用。打开前请先确认对应服务的规定。',
    'app.codex': '全自动。需要桌面版。', 'app.claude': '全自动，在后台接着原来的会话做。需要 claude 命令。', 'app.antigravity': '全自动，要授权时会来问你。需要 agy 命令。', 'app.workbuddy': '半自动：打开对话并复制好指令，由你粘贴发送。',
    setExclude: '不管这些文件夹里的任务', excludeHint: '每行一个文件夹，包含其中的子文件夹。', setQuiet: '免打扰时段', setQuietHint: '这段时间不自动继续任务。', from: '从', to: '到',
    setNotify: '通知', nStopped: '任务停下', nResumed: '任务接上或完成', nFailed: '任务没接上', nQuota: '额度快用完', setAlert: '额度用到多少时提醒',
    setGeneral: '通用', setLogin: '开机时自动启动', setTray: '关闭窗口后留在托盘', setLanguage: '语言', langAuto: '跟随系统', setTheme: '外观', themeSystem: '跟随系统', themeLight: '浅色', themeDark: '深色',
    hours: '小时', times: '次', saved: '已保存', version: '版本 {v}', privacy: '所有数据都留在这台电脑上。',
    permTitle: '{app} 想要执行一个操作', permFor: '任务：{title}', allow_once: '允许这一次', allow_always: '一直允许', reject_once: '拒绝', reject_always: '一直拒绝', permBody: '任务停在这里等你决定。',
    trayOpen: '打开接力', trayQuit: '退出', trayTip: '接力：{text}', quitTitle: '还有任务正在进行', quitBody: '有 {n} 个任务由接力带着运行，退出会中断它们。', quitAnyway: '仍然退出', cancel: '取消',
    defaultMessage: '上一轮因为额度用完或应用重启而中断，现在可以继续了。请先检查当前的文件和进度，从中断的地方接着完成没做完的任务，不要重做已经完成的部分。如果有子代理的工作也因此中断，请一并完成。如果其实已经全部完成，直接说明即可。',
  };
  const en = {
    appName: 'AgentRelay', tabTrack: 'Track', tabHistory: 'History', tabSettings: 'Settings',
    watching: 'Watching {n} apps', waitingN: '{n} stopped', allMoving: 'Nothing has stopped', pausedUntil: 'Paused until {time}', pausedManual: 'Paused',
    pause: 'Pause', pause1: 'Pause for 1 hour', pause8: 'Pause for 8 hours', pauseOn: 'Pause until I resume', unpause: 'Resume', refresh: 'Check now', now: 'Now',
    notInstalled: 'Not installed', off: 'Turned off', running: 'Running', closed: 'Not open', readError: 'Could not read: {error}',
    window: '{h} hours', windowWeek: 'This week', left: '{n}% left', noQuota: 'Does not share its quota', quotaPending: 'Checking quota',
    laneStopped: '{time} stopped: {title}', laneReset: '{time} quota resets', laneResumed: '{time} continued: {title}', laneFailed: '{time} could not continue: {title}',
    tasksHeading: 'Stopped tasks', emptyTitle: 'Nothing has stopped', emptyBody: 'Tasks that run out of quota appear here and continue once it is back.',
    keyWaiting: 'waiting for quota', keyRunning: 'working again', pinStopped: 'stopped', pinReset: 'quota back', pinResumed: 'continued', pinFinished: 'done', pinFailed: 'failed', pinDisabled: 'disabled',
    laneFinished: '{time} finished: {title}', laneDisabled: '{time} account disabled: {title}',
    startTitle: 'Getting started', startBody: 'There is nothing to sign in to here. Keep signing in to and using the apps below as usual. AgentRelay watches in the background: a task that runs out of quota shows up on this track and continues once the quota is back.',
    startRunning: 'Found and running', startFound: 'Found, not open right now', startMissing: 'Not found on this computer', startTray: 'Closing the window keeps AgentRelay running in the tray at the bottom right of the taskbar.',
    noneInstalled: 'Codex, Claude, Antigravity and WorkBuddy were not found. Install and use one of them, then come back.',
    resume: 'Continue now', assist: 'Copy message and open', open: 'Open', ignore: 'Leave it', unignore: 'Watch again', showDone: 'Show {n} handled', hideDone: 'Hide handled',
    stoppedAt: 'stopped {time}',
    'reason.quota': 'Out of quota', 'reason.restart': 'Cut off by a restart', 'reason.account': 'Account disabled', 'reason.login': 'Signed out',
    'why.quota': 'Waiting for quota', 'why.quotaAt': 'Continues after quota resets at {time}', 'why.unknownReset': 'Reset time unknown, continue it yourself', 'why.appClosed': 'Continues once the app is open',
    'why.starting': 'The app just started, one moment', 'why.paused': 'Paused', 'why.quietHours': 'Continues after quiet hours', 'why.ask': 'Ready, waiting for your click',
    'why.assist': 'Ready, paste the message to continue', 'why.accountChanged': 'The account changed, please confirm', 'why.ready': 'Continuing in a moment', 'why.running': 'Running',
    'why.login': 'Sign in to the app, then continue', 'why.otherTool': '{tool} continues tasks after switching, so it goes first. AgentRelay steps in if it does not', 'why.handled': 'Already continued', 'why.ignored': 'Left alone', 'why.off': 'Restart cut-offs are turned off', 'why.tooMany': 'Continued several times today, please check it',
    'why.accountDisabled': 'The provider disabled this account. AgentRelay will not work around that. Appeal in the app first.',
    'event.stopped': 'Task stopped', 'event.resumed': 'Continued', 'event.finished': 'Finished', 'event.failed': 'Could not continue', 'event.quota': 'Quota running low', 'event.account': 'Account changed', 'event.disabled': 'Account disabled',
    'body.stopped': '{app}: {title}', 'body.stoppedReset': '{app}: {title}. Quota resets {time}', 'body.resumed': '{app}: {title}', 'body.resumedBackground': '{app}: {title}, continuing in the background',
    'body.resumedAssist': '{app}: {title}. Message copied, paste it into the chat', 'body.finished': '{app}: {title}', 'body.failed': '{app}: {title}. {error}',
    'body.quota': '{app} has used {used}% of its quota ({window})', 'body.account': '{app} is signed in with another account', 'body.disabled': '{app} reports the account was disabled for violating its terms',
    'error.appClosed': 'The app is not open', 'error.noResponse': 'The app did not respond, open the task to check', 'error.noCli': 'Its command line tool was not found', 'error.noFolder': 'The folder of this task no longer exists',
    'error.accountDisabled': 'The account is disabled', 'error.limitedAgain': 'Hit the limit again', 'error.gone': 'This task is no longer listed',
    historyEmpty: 'No history yet. Tasks that stop, continue or fail are noted here.', today: 'Today', yesterday: 'Yesterday', exportLog: 'Export diagnostics', exported: 'Diagnostics saved, without accounts or conversations',
    setWhen: 'Continuing', setMode: 'When quota is back', modeAuto: 'Continue automatically', modeAsk: 'Ask me first', setMessage: 'Message to send', messageHint: 'Leave empty to use the default message.',
    setRestarted: 'Also continue tasks cut off by an app restart', setRestartedHint: 'Codex only for now.', setAge: 'Only tasks that stopped within', setMax: 'Automatic continues per task and day',
    setApps: 'Apps to watch', acrossAccounts: 'Continue after switching accounts', acrossHint: 'Passing work between accounts may break the terms of service and get accounts disabled. Check the rules before turning this on.',
    'app.codex': 'Fully automatic. Needs the desktop app.', 'app.claude': 'Fully automatic, continues the session in the background. Needs the claude command.', 'app.antigravity': 'Fully automatic, asks you about permissions. Needs the agy command.', 'app.workbuddy': 'Assisted: opens the chat with the message copied, you paste it.',
    setExclude: 'Leave tasks in these folders alone', excludeHint: 'One folder per line, subfolders included.', setQuiet: 'Quiet hours', setQuietHint: 'No task is continued during this time.', from: 'From', to: 'to',
    setNotify: 'Notifications', nStopped: 'A task stopped', nResumed: 'A task continued or finished', nFailed: 'A task could not continue', nQuota: 'Quota running low', setAlert: 'Warn when usage reaches',
    setGeneral: 'General', setLogin: 'Start when I sign in', setTray: 'Keep running in the tray when closed', setLanguage: 'Language', langAuto: 'System', setTheme: 'Appearance', themeSystem: 'System', themeLight: 'Light', themeDark: 'Dark',
    hours: 'hours', times: 'times', saved: 'Saved', version: 'Version {v}', privacy: 'Everything stays on this computer.',
    permTitle: '{app} wants to do something', permFor: 'Task: {title}', allow_once: 'Allow once', allow_always: 'Always allow', reject_once: 'Reject', reject_always: 'Always reject', permBody: 'The task waits here for your decision.',
    trayOpen: 'Open AgentRelay', trayQuit: 'Quit', trayTip: 'AgentRelay: {text}', quitTitle: 'Tasks are still running', quitBody: '{n} task(s) run through AgentRelay and will be cut off.', quitAnyway: 'Quit anyway', cancel: 'Cancel',
    defaultMessage: 'The previous turn was cut off by a usage limit or an app restart, and you can continue now. Check the current files and progress first, then finish the remaining work from where it stopped without redoing completed parts. If sub-agent work was cut off too, finish that as well. If everything is already done, just say so.',
  };

  const languages = { zh, en };
  function translator(setting, systemLocale) {
    const lang = languages[setting] ? setting : /^zh/i.test(systemLocale || '') ? 'zh' : 'en';
    const t = (key, values = {}) => (languages[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
    t.lang = lang; t.has = (key) => key in languages[lang];
    t.time = (at) => {
      const date = new Date(at);
      const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400_000);
      return days === 0 ? clock : `${date.getMonth() + 1}/${date.getDate()} ${clock}`;
    };
    t.error = (code) => (code && t.has(`error.${code}`) ? t(`error.${code}`) : code || '');
    t.window = (hours) => (hours >= 160 ? t('windowWeek') : t('window', { h: hours }));
    t.event = (event, appName) => {
      let key = `body.${event.type}`;
      if (event.type === 'stopped' && event.resetsAt) key = 'body.stoppedReset';
      if (event.type === 'resumed' && event.note === 'background') key = 'body.resumedBackground';
      if (event.type === 'resumed' && event.note === 'assist') key = 'body.resumedAssist';
      return t(key, { app: appName, title: event.title, time: event.resetsAt ? t.time(event.resetsAt) : '', error: t.error(event.error), used: event.used, window: event.hours ? t.window(event.hours) : '' });
    };
    return t;
  }
  const api = { translator, languages };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.i18n = api;
})(typeof window === 'undefined' ? globalThis : window);
