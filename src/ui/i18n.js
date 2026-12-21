'use strict';
// Shared by the window (as a script) and the main process (as a module).
(function (root) {
  const zh = {
    dueSeconds: '{n} 秒后复查', capReached: '已达 24 小时内 {n} 次的上限', capTime: '{time} 后可再接力', editRules: '调整接力规则', handingOff: '等待 {tool} 接力',
    taskSearch: '搜索任务、应用或文件夹', find: '查找任务', noResults: '没有找到符合条件的任务', resetSearch: '清空搜索', inProgress: '正在继续',
    modeTitle: '接力模式', modeContinuous: '不限次接力', continuousOn: '已开启不限次接力', modeLink: '更改接力模式',
    autoDesc: '按次数上限自动继续。换号后是否自动继续，可在「应用管理」中单独设置。',
    askDesc: '任务可以继续时提醒你，等你点击后再操作。',
    continuousDesc: '你换好账号后，接力会自动继续原任务，不限换号和续跑次数。每次中断只接一次。暂停、免打扰和排除文件夹仍生效。',
    continuousNote: '适用于已启用的 Codex、Claude 和 Antigravity。WorkBuddy 仍需手动粘贴发送。请遵守各服务的账号与额度规则。',
    inherited: '不限次接力已开启，换号后自动继续。', modeWarning: '不限次接力会在你换好账号后自动续跑，不设每日上限。', noCap: '不限次',
    'event.ready': '任务可以继续了', 'body.ready': '{app} · {title}，请打开接力处理', nReady: '任务可以继续，需要我操作',
    'why.handoff': '{tool} 正在交接，稍后会自动复查', 'why.quotaUnverified': '暂时无法确认额度是否恢复，将自动复查', noQuotaVerdict: '可用性待确认',
    'event.deferred': '已推迟', 'body.deferred': '{app} · {title}，{time} 再检查',
    defer: '稍后处理', deferHint: '只推迟这一个任务。到时会重新检查额度、账号和接力规则。', deferOff: '取消推迟', defer30: '30 分钟', defer60: '1 小时', defer480: '8 小时', 'why.deferred': '推迟到 {time} 再检查', deferred: '已推迟', restored: '已取消推迟',
    noStops: '继续在原来的应用里工作即可。任务中断时，接力会在这里列出原因和下一步。', upcoming: '额度恢复时间', quotaAt: '预计 {time} 恢复', 'why.pasting': '在原对话中粘贴并发送', detailHint: '点击任务名查看中断原因和文件夹',
    dashboard: '任务跑道', watchingNow: '监测中', checked: '上次检查 {time}', checking: '正在检查', demo: '演示', overview: '应用', available: '剩余额度', range: '时间范围', duration: '{n} 小时', activity: '任务队列',
    pending: '待处理', attention: '需要你处理', waiting: '等待中', later: '已处理', all: '全部', noTasks: '没有符合条件的任务', noMatches: '没有匹配的记录', clear: '清除筛选', search: '搜索任务或事件', appFilter: '所有应用', typeFilter: '所有事件', errors: '异常', cost: '额度与积分', lifecycle: '任务进度',
    pausedHint: '自动继续已暂停，仍会检查额度和记录任务。', next: '下次恢复', countdown: '{h} 小时 {m} 分钟后', minutes: '{m} 分钟后', updated: '检查完成', session: '任务详情', close: '关闭', detail: '查看详情', viewEvents: '查看相关记录', appSettings: '应用设置', allGroups: '各组剩余额度', resetTime: '预计 {time} 恢复', offline: '暂无读数', notReady: '打开 Codex 后查询', retry: '重试', retryHint: '上次尝试未确认成功。请检查原对话，避免重复发送。', manual: '确认立即继续', override: '这次将跳过等待规则，向原对话发送以下内容。', sent: '已请求继续', copied: '已复制指令，请在 WorkBuddy 粘贴并发送', simulated: '演示模式下不会操作真实应用', undone: '已恢复监测', ignored: '已忽略这次中断', undo: '撤销', labelReady: '可继续', labelWait: '等额度', labelAction: '需处理', labelRun: '进行中', labelDone: '已处理', labelIgnore: '已忽略',
    'why.identityUnknown': '暂时无法核对账号，请确认后继续', 'why.quotaFailed': '额度查询失败，等待下次检查', 'why.failed': '上次未接上，请检查原对话', 'why.copied': '已复制指令，需粘贴发送',
    'event.credits': '积分余额偏低', 'body.credits': '{app} 约剩 {balance} 积分，低于设定值 {threshold}', 'error.unexpected': '操作未完成，请重试', 'error.invalid': '请填写有效的数字',
    creditOld: '建议重新填写', creditLimit: '剩余积分低于此值时提醒', limitHint: '按估算余额提醒，每次填写只提醒一次。填 0 关闭。', creditUpdate: '更新余额', creditSave: '保存余额', creditClear: '清除余额', creditZone: '按北京时间统计，依据本地记录估算', creditChart: '近 7 天消耗', creditUnit: '积分', creditNoData: '还没有本地消费记录', noWatch: '暂未监测任何应用', showApps: '管理应用', noReset: '恢复时间未知', interval: '检查间隔', seconds: '秒', intervalHint: '检查中断任务的频率。在线额度通常每 5 分钟更新。', revert: '撤销对其他应用的改动', revertHint: '卸载前可在这里移除接力添加的 Claude 状态栏，保留你的其他设置。', reverted: '已撤销接力的状态栏设置', mode: '继续方式', themeLang: '外观与启动', savedAuto: '更改自动保存', trayInfo: '关闭窗口后继续在托盘运行', usage: '额度与积分', stale: '上次读数', nothing: '暂无事件', logCount: '{n} 条记录', logLimit: '最近 200 条记录', timeRange: '过去 {past} 小时至未来 {future} 小时', viewAll: '全部记录', noData: '还没有可显示的额度', autoMode: '自动继续', selectApp: '选择应用', copiedLabel: '待粘贴', week: '7 天', brief: '{h} 小时', chooseApp: '选择需要接力的应用',
    appName: '接力', tabTrack: '跑道', tabHistory: '记录', tabSettings: '设置',
    watching: '监测 {n} 个应用', waitingN: '{n} 个任务待接力', allMoving: '没有停下的任务', pausedUntil: '已暂停，{time} 恢复', pausedManual: '已暂停',
    pause: '暂停', pause1: '暂停 1 小时', pause8: '暂停 8 小时', pauseOn: '一直暂停', unpause: '恢复', refresh: '立即检查', now: '现在',
    notInstalled: '没有安装', off: '已关闭', running: '运行中', closed: '没有打开', readError: '读取失败：{error}',
    window: '{h} 小时', windowWeek: '本周', left: '剩 {n}%', noQuota: '积分只能在 WorkBuddy 里查看', quotaPending: '正在查询额度',
    creditLeft: '约剩', creditToday: '今天用了', creditWeek: '近 7 天', creditSetHint: '在设置里填一次余额，就能估算剩余积分',
    creditLeftHint: '按 {time} 填的 {set} 积分，减去之后的消耗估算。买积分、积分到期或套餐刷新后，请到设置里重新填一次。',
    creditBalance: '当前积分余额', creditSetAt: '{time} 填写', creditBalanceHint: '填写 WorkBuddy「设置 → 套餐与积分」中的可用积分，再点击保存或更新。购买、到期或套餐刷新后请重新填写。',
    claudeUsage: '显示 Claude 额度', claudeUsageHint: '在 Claude Code 底部的状态栏显示 5 小时和本周额度，接力也会读到这两个数字。会改动 Claude Code 的设置（改前自动备份），关掉就撤回。需要 Pro、Max 或 Ultra 订阅，数字在每次用 Claude Code 时更新。',
    claudeUsageOff: '在设置里打开“显示 Claude 额度”', claudeUsageWaiting: '用一次 Claude Code 后显示', quotaAsOf: '{time} 的数据',
    'error.claudeStatusLineTaken': 'Claude Code 已经有你自己设置的状态栏，接力不会覆盖它', 'error.claudeSettingsBroken': 'Claude Code 的设置文件格式有误，没有改动它', 'error.claudeWriteFailed': '没能写入 Claude Code 的设置', 'error.claudeNoData': '找不到接力的数据文件夹',
    laneStopped: '{time} 停下：{title}', laneReset: '{time} 恢复额度', laneResumed: '{time} 接上：{title}', laneFailed: '{time} 没接上：{title}',
    tasksHeading: '停下的任务', emptyTitle: '现在没有停下的任务', emptyBody: '有任务因为额度用完停下时，会出现在这里，等额度恢复后自动接着做。',
    keyWaiting: '等额度', keyRunning: '接着在做', pinStopped: '停下', pinReset: '恢复额度', pinResumed: '接上', pinFinished: '完成', pinFailed: '没接上', pinDisabled: '账号停用',
    laneFinished: '{time} 完成：{title}', laneDisabled: '{time} 账号被停用：{title}',
    startTitle: '开始使用', startBody: '不需要在接力里登录任何账号。像平常一样在下面这些应用里登录和使用，接力会在后台留意；任务因为额度用完停下时，会出现在这条跑道上，额度恢复后自动接着做。',
    startRunning: '已找到，正在运行', startFound: '已找到，现在没打开', startMissing: '这台电脑上没有找到', startTray: '关掉窗口后，接力会留在任务栏右下角的托盘里继续工作。',
    noneInstalled: '没有找到 Codex、Claude、Antigravity 或 WorkBuddy。先安装并使用其中一个，再回到这里。',
    resume: '立即继续', assist: '复制指令并打开', open: '打开', ignore: '忽略', unignore: '恢复监测', showDone: '显示已处理的 {n} 个', hideDone: '收起已处理的',
    stoppedAt: '{time} 停下',
    'reason.quota': '额度用完', 'reason.restart': '应用重启时被打断', 'reason.account': '账号被停用', 'reason.login': '没有登录',
    'why.quota': '等额度恢复', 'why.quotaAt': '预计 {time} 恢复额度', 'why.unknownReset': '不知道何时恢复，请手动继续', 'why.appClosed': '打开应用后继续',
    'why.starting': '应用刚启动，稍等片刻', 'why.paused': '暂停中，恢复后继续', 'why.quietHours': '免打扰时段结束后继续', 'why.ask': '可以继续了，等你点一下',
    'why.assist': '可以继续了，需要你粘贴发送', 'why.accountChanged': '账号已经换了，需要你确认', 'why.ready': '马上继续', 'why.running': '正在进行',
    'why.login': '请先在应用里登录，再点继续', 'why.otherTool': '{tool} 切号后会自己续跑，先等它几分钟；它没接上的话再由接力来', 'why.handled': '已经接上过', 'why.ignored': '已忽略本次中断', 'why.off': '重启打断的任务已设为不处理', 'why.tooMany': '今天已经续过多次，请手动处理',
    'why.accountDisabled': '服务方停用了这个账号。接力不会绕开它，请先在对应应用里申诉。',
    'event.stopped': '任务停下', 'event.assist': '已复制指令', 'event.resumed': '已接上', 'event.finished': '已完成', 'event.failed': '没接上', 'event.quota': '额度快用完', 'event.account': '账号已更换', 'event.disabled': '账号被停用',
    'body.stopped': '{app}：{title}', 'body.stoppedReset': '{app}：{title}，{time} 恢复额度', 'body.resumed': '{app}：{title}', 'body.resumedBackground': '{app}：{title}，正在后台继续',
    'body.resumedAssist': '{app}：{title}，指令已复制，到对话框里粘贴发送', 'body.finished': '{app}：{title}', 'body.failed': '{app}：{title}。{error}',
    'body.quota': '{app} {window}额度已用 {used}%', 'body.account': '{app} 换了登录账号', 'body.disabled': '{app} 报告账号已被停用',
    'error.appClosed': '应用没有打开', 'error.noResponse': '应用没有响应，请打开任务看一下', 'error.noCli': '没有找到它的命令行工具', 'error.noFolder': '任务所在的文件夹不存在了',
    'error.accountDisabled': '账号被停用', 'error.limitedAgain': '又遇到额度上限', 'error.gone': '这个任务已经不在列表里',
    historyEmpty: '还没有记录。任务停下、接上或失败时都会记在这里。', today: '今天', yesterday: '昨天', exportLog: '导出诊断信息', exported: '诊断信息已保存，不含账号和对话内容',
    setWhen: '接力规则', setMode: '额度恢复后', modeAuto: '自动继续', modeAsk: '先问我', setMessage: '继续时发送的话', messageHint: '留空就用默认的话。',
    setRestarted: '也继续因应用重启被打断的任务', setRestartedHint: '目前只支持 Codex。', setAge: '中断任务的回溯时长', setMax: '单个任务 24 小时内最多自动继续',
    setApps: '应用管理', acrossAccounts: '换账号后也自动继续', acrossHint: '用多个账号接力可能违反服务条款，并导致账号被停用。打开前请先确认对应服务的规定。',
    'app.codex': '全自动。需要桌面版。', 'app.claude': '全自动，在后台接着原来的会话做。需要 claude 命令。', 'app.antigravity': '全自动，要授权时会来问你。需要 agy 命令。', 'app.workbuddy': '半自动：打开对话并复制好指令，由你粘贴发送。',
    setExclude: '排除文件夹', excludeHint: '每行一个文件夹，包含其中的子文件夹。', setQuiet: '免打扰时段', setQuietHint: '这段时间不自动继续任务。', from: '从', to: '到',
    setNotify: '通知', nStopped: '任务停下', nResumed: '任务接上或完成', nFailed: '任务没接上', nQuota: '额度或积分不足', setAlert: '额度用到多少时提醒',
    setGeneral: '通用', setLogin: '开机时自动启动', setTray: '关闭窗口后留在托盘', setLanguage: '语言', langAuto: '跟随系统', setTheme: '外观', themeSystem: '跟随系统', themeLight: '浅色', themeDark: '深色',
    hours: '小时', times: '次', saved: '已保存', version: '版本 {v}', privacy: '所有数据都留在这台电脑上。',
    permTitle: '{app} 想要执行一个操作', permFor: '任务：{title}', allow_once: '允许这一次', allow_always: '一直允许', reject_once: '拒绝', reject_always: '一直拒绝', permBody: '任务停在这里等你决定。',
    trayOpen: '打开接力', trayQuit: '退出', trayTip: '接力：{text}', quitTitle: '还有任务正在进行', quitBody: '有 {n} 个任务由接力带着运行，退出会中断它们。', quitAnyway: '仍然退出', cancel: '取消',
    defaultMessage: '上一轮因为额度用完或应用重启而中断，现在可以继续了。请先检查当前的文件和进度，从中断的地方接着完成没做完的任务，不要重做已经完成的部分。如果有子代理的工作也因此中断，请一并完成。如果其实已经全部完成，直接说明即可。',
  };
  const en = {
    dueSeconds: 'Checking in {n}s', capReached: 'Limit of {n} per 24h reached', capTime: 'Eligible again at {time}', editRules: 'Change rules', handingOff: 'Waiting for {tool}',
    taskSearch: 'Find tasks, apps or folders', find: 'Find task', noResults: 'No matching tasks', resetSearch: 'Clear search', inProgress: 'Continuing',
    modeTitle: 'Continuation mode', modeContinuous: 'Unlimited', continuousOn: 'Unlimited mode enabled', modeLink: 'Change continuation mode',
    autoDesc: 'Use the daily limit below. Choose which apps may continue after an account change in Apps to watch.',
    askDesc: 'Notify me when a task is ready and wait for my click.',
    continuousDesc: 'Continue the original task after you switch accounts, without a local daily cap. Each stop is handled once. Pauses, quiet hours and exclusions still apply.',
    continuousNote: 'Applies to enabled Codex, Claude and Antigravity sessions. WorkBuddy still needs you to paste and send. Follow each service’s account and quota rules.',
    inherited: 'Unlimited mode continues after you switch accounts.', modeWarning: 'Unlimited mode also continues after you switch accounts, with no daily cap.', noCap: 'No limit',
    'event.ready': 'Ready to continue', 'body.ready': '{app} · {title} is ready. Open AgentRelay to continue.', nReady: 'A task is ready and needs my action',
    'why.handoff': '{tool} is taking over. Checking again shortly.', 'why.quotaUnverified': 'Quota status unconfirmed. Will check again.', noQuotaVerdict: 'Availability unconfirmed',
    'event.deferred': 'Snoozed', 'body.deferred': '{app} · {title} will be checked at {time}',
    defer: 'Snooze', deferHint: 'Delay only this task. Quota, account and continuation rules will be checked again when the time is up.', deferOff: 'End snooze', defer30: '30 min', defer60: '1 hour', defer480: '8 hours', 'why.deferred': 'Check again at {time}', deferred: 'Snoozed', restored: 'Snooze ended',
    noStops: 'Keep working in your apps. If a task stops, its reason and next step will appear here.', upcoming: 'Quota reset', quotaAt: 'Expected reset at {time}', 'why.pasting': 'Paste and send in the chat', detailHint: 'Click a title to see the stop reason and folder',
    dashboard: 'Task track', watchingNow: 'Monitoring', checked: 'Checked {time}', checking: 'Checking', demo: 'Demo', overview: 'App', available: 'Remaining quota', range: 'Time range', duration: '{n}h', activity: 'Task queue',
    pending: 'Pending', attention: 'Needs you', waiting: 'Waiting', later: 'Handled', all: 'All', noTasks: 'No matching tasks', noMatches: 'No matching events', clear: 'Clear filters', search: 'Search tasks or events', appFilter: 'All apps', typeFilter: 'All events', errors: 'Issues', cost: 'Quota and credits', lifecycle: 'Task progress',
    pausedHint: 'Automatic continuation is paused. Quota and task checks continue.', next: 'Next reset', countdown: 'in {h}h {m}m', minutes: 'in {m}m', updated: 'Check complete', session: 'Task details', close: 'Close', detail: 'View details', viewEvents: 'View related events', appSettings: 'App settings', allGroups: 'Remaining by group', resetTime: 'Resets around {time}', offline: 'Unavailable', notReady: 'Open Codex to check', retry: 'Retry', retryHint: 'The last attempt was not confirmed. Check the conversation before retrying.', manual: 'Continue now?', override: 'This skips the wait and sends the message below to the original conversation.', sent: 'Continuation requested', copied: 'Message copied. Paste and send in WorkBuddy.', simulated: 'Demo mode leaves real apps untouched', undone: 'Watching again', ignored: 'Stop ignored', undo: 'Undo', labelReady: 'Ready', labelWait: 'Quota', labelAction: 'Review', labelRun: 'Running', labelDone: 'Handled', labelIgnore: 'Ignored',
    'why.identityUnknown': 'Verify the account before continuing', 'why.quotaFailed': 'Could not check quota. Waiting to retry.', 'why.failed': 'Could not continue. Check the conversation.', 'why.copied': 'Copied. Paste and send to continue.',
    'event.credits': 'Credits running low', 'body.credits': '{app} has about {balance} credits left, below {threshold}', 'error.unexpected': 'Action failed. Please try again.', 'error.invalid': 'Enter a valid number',
    creditOld: 'Refresh balance', creditLimit: 'Warn below this balance', limitHint: 'Once per balance entry, based on estimated credits. Enter 0 to disable.', creditUpdate: 'Update balance', creditSave: 'Save balance', creditClear: 'Clear balance', creditZone: 'Local activity grouped by Beijing time (UTC+8)', creditChart: 'Credits used in the last 7 days', creditUnit: 'credits', creditNoData: 'No local charges yet', noWatch: 'No apps monitored', showApps: 'Manage apps', noReset: 'Reset time unknown', interval: 'Check interval', seconds: 'sec', intervalHint: 'How often to look for stopped tasks. Online quota normally refreshes every 5 minutes.', revert: 'Undo changes to other apps', revertHint: 'Before uninstalling, remove the Claude status line added by AgentRelay. Your other settings stay intact.', reverted: 'Status line removed', mode: 'Continuation', themeLang: 'Appearance & startup', savedAuto: 'Changes save automatically', trayInfo: 'Minimize to tray on close', usage: 'Quota & credits', stale: 'Last reading', nothing: 'No events yet', logCount: '{n} events', logLimit: 'Latest 200 events', timeRange: 'Past {past} hours and next {future} hours', viewAll: 'Full history', noData: 'No quota data yet', autoMode: 'Automatic', selectApp: 'Select app', copiedLabel: 'Paste to send', week: 'Week', brief: '{h}h', chooseApp: 'Choose apps to watch',
    appName: 'AgentRelay', tabTrack: 'Track', tabHistory: 'History', tabSettings: 'Settings',
    watching: 'Watching {n} apps', waitingN: '{n} stopped', allMoving: 'Nothing has stopped', pausedUntil: 'Paused until {time}', pausedManual: 'Paused',
    pause: 'Pause', pause1: 'Pause for 1 hour', pause8: 'Pause for 8 hours', pauseOn: 'Pause until I resume', unpause: 'Resume', refresh: 'Check now', now: 'Now',
    notInstalled: 'Not installed', off: 'Turned off', running: 'Running', closed: 'Not open', readError: 'Could not read: {error}',
    window: '{h} hours', windowWeek: 'Weekly', left: '{n}% left', noQuota: 'Credits show only in WorkBuddy', quotaPending: 'Checking quota',
    creditLeft: 'About', creditToday: 'Today', creditWeek: '7 days', creditSetHint: 'Enter your balance in Settings to estimate what is left',
    creditLeftHint: 'The {set} credits entered at {time}, minus what was spent since. Enter it again after buying credits, an expiry or a plan refresh.',
    creditBalance: 'Current credit balance', creditSetAt: 'entered {time}', creditBalanceHint: 'WorkBuddy shows "available credits" under Settings, Plan and credits. Enter it once and AgentRelay subtracts what each request costs from then on. Enter it again after buying credits, an expiry or a plan refresh. Clear it to stop estimating.',
    claudeUsage: 'Show Claude quota', claudeUsageHint: "Shows the 5-hour and weekly usage in Claude Code's status line, where AgentRelay reads it too. This changes Claude Code's settings (backed up first) and turning it off undoes that. Needs a Pro, Max or Ultra plan; the numbers update whenever you use Claude Code.",
    claudeUsageOff: 'Turn on "Show Claude quota" in Settings', claudeUsageWaiting: 'Shows after your next Claude Code reply', quotaAsOf: 'as of {time}',
    'error.claudeStatusLineTaken': 'Claude Code already has a status line of yours. AgentRelay leaves it alone', 'error.claudeSettingsBroken': "Claude Code's settings file does not parse, so it was left unchanged", 'error.claudeWriteFailed': "Could not write Claude Code's settings", 'error.claudeNoData': "AgentRelay's data folder was not found",
    laneStopped: '{time} stopped: {title}', laneReset: '{time} quota resets', laneResumed: '{time} continued: {title}', laneFailed: '{time} could not continue: {title}',
    tasksHeading: 'Stopped tasks', emptyTitle: 'Nothing has stopped', emptyBody: 'Tasks that run out of quota appear here and continue once it is back.',
    keyWaiting: 'waiting for quota', keyRunning: 'working again', pinStopped: 'stopped', pinReset: 'quota back', pinResumed: 'continued', pinFinished: 'done', pinFailed: 'failed', pinDisabled: 'disabled',
    laneFinished: '{time} finished: {title}', laneDisabled: '{time} account disabled: {title}',
    startTitle: 'Getting started', startBody: 'There is nothing to sign in to here. Keep signing in to and using the apps below as usual. AgentRelay watches in the background: a task that runs out of quota shows up on this track and continues once the quota is back.',
    startRunning: 'Found and running', startFound: 'Found, not open right now', startMissing: 'Not found on this computer', startTray: 'Closing the window keeps AgentRelay running in the tray at the bottom right of the taskbar.',
    noneInstalled: 'Codex, Claude, Antigravity and WorkBuddy were not found. Install and use one of them, then come back.',
    resume: 'Continue now', assist: 'Copy message and open', open: 'Open', ignore: 'Ignore', unignore: 'Watch again', showDone: 'Show {n} handled', hideDone: 'Hide handled',
    stoppedAt: 'stopped {time}',
    'reason.quota': 'Out of quota', 'reason.restart': 'Cut off by a restart', 'reason.account': 'Account disabled', 'reason.login': 'Signed out',
    'why.quota': 'Waiting for quota', 'why.quotaAt': 'Quota resets around {time}', 'why.unknownReset': 'Reset time unknown, continue it yourself', 'why.appClosed': 'Continues once the app is open',
    'why.starting': 'The app just started, one moment', 'why.paused': 'Paused', 'why.quietHours': 'Continues after quiet hours', 'why.ask': 'Ready, waiting for your click',
    'why.assist': 'Ready, paste the message to continue', 'why.accountChanged': 'The account changed, please confirm', 'why.ready': 'Continuing in a moment', 'why.running': 'Running',
    'why.login': 'Sign in to the app, then continue', 'why.otherTool': '{tool} continues tasks after switching, so it goes first. AgentRelay steps in if it does not', 'why.handled': 'Already continued', 'why.ignored': 'Left alone', 'why.off': 'Restart cut-offs are turned off', 'why.tooMany': 'Continued several times today, please check it',
    'why.accountDisabled': 'The provider disabled this account. AgentRelay will not work around that. Appeal in the app first.',
    'event.stopped': 'Task stopped', 'event.assist': 'Copied', 'event.resumed': 'Continued', 'event.finished': 'Finished', 'event.failed': 'Could not continue', 'event.quota': 'Quota running low', 'event.account': 'Account changed', 'event.disabled': 'Account disabled',
    'body.stopped': '{app}: {title}', 'body.stoppedReset': '{app}: {title}. Quota resets {time}', 'body.resumed': '{app}: {title}', 'body.resumedBackground': '{app}: {title}, continuing in the background',
    'body.resumedAssist': '{app}: {title}. Message copied, paste it into the chat', 'body.finished': '{app}: {title}', 'body.failed': '{app}: {title}. {error}',
    'body.quota': '{app} has used {used}% of its quota ({window})', 'body.account': '{app} is signed in with another account', 'body.disabled': '{app} reports the account was disabled',
    'error.appClosed': 'The app is not open', 'error.noResponse': 'The app did not respond, open the task to check', 'error.noCli': 'Its command line tool was not found', 'error.noFolder': 'The folder of this task no longer exists',
    'error.accountDisabled': 'The account is disabled', 'error.limitedAgain': 'Hit the limit again', 'error.gone': 'This task is no longer listed',
    historyEmpty: 'No history yet. Tasks that stop, continue or fail are noted here.', today: 'Today', yesterday: 'Yesterday', exportLog: 'Export diagnostics', exported: 'Diagnostics saved, without accounts or conversations',
    setWhen: 'Continuing', setMode: 'When quota is back', modeAuto: 'Continue automatically', modeAsk: 'Ask me first', setMessage: 'Message to send', messageHint: 'Leave empty to use the default message.',
    setRestarted: 'Also continue tasks cut off by an app restart', setRestartedHint: 'Codex only for now.', setAge: 'Only tasks that stopped within', setMax: 'Automatic continues per task and day',
    setApps: 'Apps to watch', acrossAccounts: 'Continue after switching accounts', acrossHint: 'Passing work between accounts may break the terms of service and get accounts disabled. Check the rules before turning this on.',
    'app.codex': 'Fully automatic. Needs the desktop app.', 'app.claude': 'Fully automatic, continues the session in the background. Needs the claude command.', 'app.antigravity': 'Fully automatic, asks you about permissions. Needs the agy command.', 'app.workbuddy': 'Assisted: opens the chat with the message copied, you paste it.',
    setExclude: 'Leave tasks in these folders alone', excludeHint: 'One folder per line, subfolders included.', setQuiet: 'Quiet hours', setQuietHint: 'No task is continued during this time.', from: 'From', to: 'to',
    setNotify: 'Notifications', nStopped: 'A task stopped', nResumed: 'A task continued or finished', nFailed: 'A task could not continue', nQuota: 'Low quota or credits', setAlert: 'Warn when usage reaches',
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
      return t(key, { app: appName, title: event.title, balance: event.balance, threshold: event.threshold, time: event.resetsAt ? t.time(event.resetsAt) : '', error: t.error(event.error), used: event.used, window: event.hours ? t.window(event.hours) : '' });
    };
    return t;
  }
  const api = { translator, languages };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.i18n = api;
})(typeof window === 'undefined' ? globalThis : window);
