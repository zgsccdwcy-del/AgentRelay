# AgentRelay（接力）

Windows 上的 Electron 托盘应用：留意 Codex、Claude Code、Antigravity、WorkBuddy 里因额度用完或应用重启而停下的任务，额度恢复后在原来的对话里接着做，并在“跑道”界面显示各应用的剩余额度。

当前状态、待办和验收标准在 [`HANDOFF.md`](HANDOFF.md)。开始任何改动前先读它。

## 怎么跑

命令在 `package.json` 的 `scripts` 里；README 的“从源码运行”一节有其余工具。几个容易漏的：

- `npm start -- --demo` 用示例数据打开窗口，不碰真实应用；改界面后用 `npx electron scripts/screenshots.js --out=<文件夹>` 截图自查。
- `node scripts/inspect.js` 只读地看各适配器在这台电脑上找到了什么。
- `node test/live.js` 用真正的 Codex 和 Claude 程序配合本地假服务器跑端到端，不用任何账号和额度。
- 这台电脑的 Git 和 GitHub CLI 不在 PATH 上，先执行 `$env:Path = "C:\Program Files\Git\cmd;C:\Program Files\GitHub CLI;$env:Path"`。

## 结构

- `src/core/engine.js`：主循环。`decide()` 是纯函数，每条“继续还是等”的规则都在这里，并且都有测试。
- `src/core/adapters/<应用>.js`：每个应用一个适配器，接口相同：`detect`、`account`、`scan`、`quota`、`resume`、`open`。新增应用照这个接口写，在 `adapters/index.js` 注册。
- `quota()` 返回 `{ allowed, windows: [{ hours, used, resetsAt }] }`。带 `advisory: true` 的读数只用来显示，`decide()` 会忽略它（Claude 的状态栏数字、WorkBuddy 的积分）；`everyCheck: true` 表示每轮都重读。
- `src/core/store.js`：设置和状态。`merge()` 只保留默认值里有的键、且类型相同，新设置必须先在 `DEFAULT_SETTINGS` 里加默认值。
- `src/main.js` 主进程和 IPC，`src/preload.js` 暴露给界面的接口，`src/ui/` 界面，界面文字全部走 `src/ui/i18n.js`（中英两份，键要成对加）。

## 底线

这些是用户明确定下的，任何优化都要守住：

- **凭据只由各应用自己用。** 接力通过各应用自己已登录的程序（`codex app-server`、`claude`、`agy`）或它们写在本地的非凭据数据工作。`~/.claude/.credentials.json`、WorkBuddy 的 token / keyblob / auth 文件、cookie 和任何令牌，代码里不打开、不读取、不复制。
- **换号由用户和 Cockpit Tools 决定。** 接力只在用户打开“换账号后也自动继续”时，在已经换好的账号上接着做；它自己从不切换账号，也不调用别的工具切号。服务方停用账号时只提醒。
- **改别的应用的配置要用户主动打开、可以撤回。** 例子是 Claude 状态栏：默认关闭，改前备份，关掉就删掉那一项，已有用户自己的配置时不覆盖。
- **授权交给用户。** 继续任务时从不传跳过权限确认的参数，Antigravity 的授权请求转给用户决定。
- **数据留在本机。** 接力自己不连任何服务器，诊断导出不含标题、文件夹、账号和对话内容。
- **公开仓库里不放个人信息。** 示例数字、截图和测试数据用虚构值，不用用户真实的账号名、余额或路径。
- **`promo/` 是本地的宣传片脚本**，已写在 `.git/info/exclude`，只留在本机。仓库只提交应用源码和发布版本。

## 和用户协作

- 用中文回复，说人话，少用术语。
- 推送、打标签、发布 Release 这类对外的操作，先在对话里得到用户明确的“可以”。
- 发布流程：改 `package.json` 和 `package-lock.json` 的版本号，照 `docs/release-notes/v1.0.1.md` 的格式写中英双语的 `docs/release-notes/v<版本>.md`，提交后推送 `main` 和 `v<版本>` 标签；CI（`.github/workflows/release.yml`）会测试、打包并把安装版和便携版挂到 Release 上。
