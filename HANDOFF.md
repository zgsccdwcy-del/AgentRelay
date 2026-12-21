# 交接：AgentRelay 接下来的优化

写给接手的 Dot。项目说明、怎么跑和底线在 [`AGENTS.md`](AGENTS.md)，先读那份。这份只记录现在做到哪、还有什么要做。

## 现在的状态

- 公开仓库：https://github.com/zgsccdwcy-del/AgentRelay ，最新发布是 v1.0.1。用户电脑上装的也是 1.0.1。
- 工作区里有**还没提交**的改动，准备作为 v1.0.2 发布：
  - **Claude 额度**：设置里的“显示 Claude 额度”开关（默认关）。打开后在 Claude Code 的 `settings.json` 里注册一个 PowerShell 状态栏脚本，脚本把 `rate_limits` 存到 `%APPDATA%\AgentRelay\claude-usage.json`，`Claude.quota()` 读它。代码在 `src/core/adapters/claude.js`，测试在 `test/claude-usage.test.js`。
  - **WorkBuddy 积分**：WorkBuddy 的余额只在它的服务器上，本地会话记录里有每次请求花了多少积分（`credit-usage` 记录的 `providerData.credit`，以及消息上的 `providerData.rawUsage.credit`，按“请求 ID + 阶段/消息 ID”去重，和 WorkBuddy 自己的算法一样）。跑道显示“今天用了 / 近 7 天”；用户在设置里填一次余额后，再显示“约剩”= 填的余额 − 之后的消耗。代码在 `src/core/adapters/workbuddy.js`，测试在 `test/workbuddy-credits.test.js`。
  - 中英文 README 已补说明，`npm test` 26 项全过。
- `HANDOFF.md` 和 `AGENTS.md` 也是新文件，是否提交由用户决定。

## 待办

按顺序做。每一项做到“完成标准”全部满足才算完成；做完一项就跑 `npm test`，改了界面就用演示模式截图看一眼。

### 一、把 v1.0.2 做完并发布

1. **在真实的 Claude Code 上验证状态栏。** 单元测试只直接运行了脚本，还没验证 Claude Code 在 Windows 上会不会按我们写的命令（`powershell -NoProfile -ExecutionPolicy Bypass -File "…"`，路径里有中文）去调用它。
   - 做法：设置 `CLAUDE_CONFIG_DIR` 指向一个临时文件夹，用 `Claude.setStatusLine(true)` 写入配置，再在这个配置下运行一次 `claude`。用户的真实配置只在用户同意后再动。
   - 完成标准：Claude Code 底部出现“模型 | 5h x% | 7d y%”（或在没有订阅数据时只显示模型名）；`claude-usage.json` 被写出；关掉开关后 `settings.json` 恢复原样。如果调用方式不对，改命令并补一条测试。
2. **查清 WorkBuddy 记录里的时间差。** 积分数和 WorkBuddy“设置 → 套餐与积分 → 消耗明细”逐条一致，但本地记录的 `timestamp` 比明细里显示的时间晚约 1 小时（例如本地 09:10:30，明细 08:10:00）。
   - 完成标准：对照至少 5 条，确定哪一个时间是请求时间；“今天用了”的零点按那个时间算；结论写进 `workbuddy.js` 的注释。
3. **重新生成 README 截图。** `docs/track.png`、`docs/track-en.png`、`docs/settings.png` 还是旧界面（Claude 显示“不提供剩余额度”）。
   - 完成标准：三张图换成新界面，示例数据里只有虚构数字。
4. **发布 v1.0.2。** 照 `AGENTS.md` 的发布流程，发布说明写清两个新功能和它们的限制。推送前先问用户。
   - 完成标准：Release 页面有 `AgentRelay-Setup-1.0.2.exe` 和 `AgentRelay-Portable-1.0.2.exe`；用户电脑上用 `D:\CodexAutoResume\upgrade-agentrelay.ps1` 升级后，版本显示 1.0.2。

### 二、让它更稳

5. **卸载时把 Claude 状态栏收回。** 现在用户打开“显示 Claude 额度”后再卸载接力，`settings.json` 里的 `statusLine` 还指着 `%APPDATA%\AgentRelay` 里的脚本。
   - 完成标准：卸载（electron-builder 的 NSIS 自定义脚本，或接力退出前提供的“撤销对其他应用的改动”）后，`statusLine` 只在是接力写入的那一项时被删掉；有单元测试或手动验证记录。
6. **积分和额度不足的提醒覆盖 WorkBuddy。** `engine.js` 里的 `#alertQuota` 只看 `windows`，WorkBuddy 的估算余额不会触发提醒。
   - 完成标准：估算余额低于用户设定的数值时发一次通知（同一次填写的余额只提醒一次），设置页能改这个数值，有测试。
7. **提醒用户重新填 WorkBuddy 余额。** 买积分、积分到期、套餐刷新都不在本地记录里，估算会越来越偏。
   - 完成标准：填写超过 7 天后，“约剩”旁边出现“建议重新填写”的提示；文字中英各一份。
8. **把重启打断的续跑扩展到 Claude 和 Antigravity。** 目前只有 Codex 会识别 `reason: 'restart'`（`codex.js`）。
   - 完成标准：先在真实会话文件里找到“被重启打断”的可靠标志并写进注释；能识别的应用补上分类和测试；识别不了的在 README 里写明。
9. **量一下空闲时的开销。** 主循环默认 15 秒一轮，每轮扫描四个应用。
   - 完成标准：空闲 5 分钟里接力的 CPU 平均占用低于 1%，内存不持续上涨；如果超了，找出最贵的那一步再优化，并写下前后对比。

### 三、需要用户先拍板的方向

这几项会花钱、改分发方式，或者扩大范围。先把利弊用中文讲给用户听，用户同意后再动手：

- **代码签名**：现在安装包没有签名，Windows 会弹 SmartScreen 警告。签名证书要花钱。
- **自动更新**：用 `electron-updater` 从 GitHub Releases 更新，CI 需要额外上传 `latest.yml` 和 `.blockmap`。
- **macOS 版**：现在只支持 Windows（进程列表用 koffi 调 Windows API）。
- **支持更多应用**：例如 Cursor、Trae、通义灵码。每个都要先确认它有“用自己已登录的程序继续对话”的方式，凭据规则不变。

## 交回时

告诉用户每一项做到了哪一步、哪些没验证，以及有没有改动等着用户同意后才推送。
