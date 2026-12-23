# AgentRelay

[中文](README.md)

Coding agents often stop halfway: the usage limit runs out, or the app restarts. AgentRelay watches for those tasks in the background and, once the quota is back, continues them in the same conversation.

Works with **Codex**, **Claude**, **Antigravity** and **WorkBuddy**. Windows only.

![Track page](docs/track-en.png)

Each app has a lane. Orange stripes show the wait, a blue ring marks an expected quota reset and a green play icon marks a continuation. Select the right column for quota or credit details.

**New in 1.0.4** — Open Health at the top of the window for per-app scan times, quota sources and pending tasks. When recent Claude Desktop sessions have no identifiable quota stop, AgentRelay shows a hint and leaves the conversations alone.

## Download

Get one of these from [Releases](../../releases):

- `AgentRelay-Setup-<version>.exe` installs the app with Start menu and desktop shortcuts.
- `AgentRelay-Portable-<version>.exe` runs without installing.

Python and Node.js are not needed. The installer is not code-signed, so Windows may show "Windows protected your PC" the first time: choose "More info", then "Run anyway".

## How to use it

1. Install and open AgentRelay. **There is nothing to sign in to**, and it never touches your passwords.
2. Keep signing in to and using Codex, Claude, Antigravity or WorkBuddy as usual. On first start AgentRelay lists the apps it found on this computer.
3. Close the window and AgentRelay stays in the tray. A task that runs out of quota shows up on the track; once the quota is back, AgentRelay continues it in the same conversation through the app's own, already signed-in program.

## What it does

- **Continues tasks once quota is back.** At the reset time it sends a short message in the original conversation asking the agent to carry on without redoing finished work. You can change the message.
- **Continues tasks cut off by an app restart** (Codex for now).
- **Ask-first mode** if you would rather click "Continue now" yourself.
- **Unlimited continuation.** Choose "Unlimited" under Settings → Continuation. Codex, Claude and Antigravity then continue the original task after you manually switch to a usable account, without the daily attempt cap. AgentRelay never switches accounts, sends one continuation per interruption, and still respects pause, quiet hours, excluded folders, disabled accounts and permission prompts. WorkBuddy still needs you to paste and send.
- **Remaining quota.** Codex and Antigravity report theirs through their own programs. Claude's 5-hour and weekly usage needs "Show Claude quota" turned on in Settings (see below). WorkBuddy shows the credits spent today and over 7 days, and an estimated balance once you enter yours (see below).
- **Notifications** when a task stops, continues or fails, and when quota runs low.
- **Tray icon** with pause for 1 hour, 8 hours, or until you resume.
- **Quiet hours**, for example no automatic continues at night.
- **No endless retries.** A task is continued automatically at most a few times a day (3 by default), then handed to you.
- **Excluded folders** for tasks that should be left alone.
- **Permission requests go to you.** When Antigravity wants to run a command or edit a file while continuing, you decide. AgentRelay never approves for you.
- **History and diagnostics.** Export diagnostics without accounts or conversation content when reporting a problem.
- Chinese and English, light and dark appearance, start at sign-in.
- The track can show 6, 18 or 36 hours. History has search and filters, and an individual task can be snoozed.

## How each app is continued

| App | How | Needs |
|---|---|---|
| Codex | Checks the latest turn and queue before sending. An existing queued message blocks a duplicate. | Codex desktop app, open |
| Claude | Automatic: `claude --bg --resume` continues the session in the background. No permission-skipping flags are ever passed. | The `claude` command (Claude Code) |
| Antigravity | Automatic: loads the conversation through `agy acp` and sends the message. Asks you about permissions. | The `agy` command |
| WorkBuddy | Choose **Copy message and open**, paste and send in WorkBuddy, then use **Sent · Recheck** to check the interruption. This only reads local WorkBuddy records. | WorkBuddy desktop app |

### Claude's remaining quota

Enable **Show Claude quota** under **Settings → Apps to watch → Claude**. AgentRelay uses the signed-in Claude Code [`/usage` command](https://code.claude.com/docs/en/commands). It checks for a standalone installation and the Windows Desktop bundle. You can continue working in Desktop. This query disables tools and session persistence and does not require a user prompt or a custom status line.

- The track shows the **remaining** share of the 5-hour and 7-day (all models) limits. Click the Claude lane or use **Claude plan usage** in the tray menu for usage, local reset times and the source.
- Readings refresh about every five minutes. **Refresh quota** in the dialog checks Claude only and never resumes tasks. If a check fails, the last reading is marked as such for up to 30 minutes. Expired windows are hidden.
- Claude Code reports the plan it is signed into. A warning appears if the latest Desktop session points to another account. Local requests may be shown without percentages. They are never converted to remaining quota.
- **Show usage in the terminal too** is optional. It saves a script in `%APPDATA%\AgentRelay` and backs up Claude Code settings before adding a `statusLine` entry. It respects existing custom status lines. Turn it off to remove AgentRelay's entry. Existing installations keep their status line.
- Quota readings inform the dashboard and notifications only. Interrupted sessions continue according to the reset time in the original error.

![Claude plan details with sample data](docs/claude-plan-en.png)

### WorkBuddy's credits

WorkBuddy keeps the credit balance on its servers, behind its sign-in, which AgentRelay never touches. It does record what each request cost in its local session files, matching its own usage list. So:

- **Today and 7 days** are worked out from those records and are exact.
- **About** is an estimate: enter the "available credits" from WorkBuddy's Settings, Plan and credits page once, and AgentRelay subtracts what was spent since. Buying credits, expiry and plan refreshes are not in the local records, so enter it again after those. Hover over the estimate to see when it was entered.

Left alone: sub-agents, archived conversations, and sessions other programs started in the background (Codex `exec` sessions, Claude SDK sessions).

## About several accounts

AgentRelay **never** switches accounts for you.

"Continue after switching accounts" is off by default. Many services do not allow rotating several accounts to stretch usage limits, and doing so may get accounts disabled. Check the provider's terms before turning it on; it is your responsibility.

If a provider disables an account, AgentRelay only tells you and does not try to work around it. Appeal through the app as it describes.

## Using it with Cockpit Tools

[Cockpit Tools](https://github.com/jlcodes99/cockpit-tools) is an account manager for AI tools. After it switches accounts or restarts Codex, its session resume sends a continue prompt to the conversations that were cut off.

Both can run at the same time:

| Situation | Who continues the task |
|---|---|
| Codex after a switch or restart through Cockpit Tools | Cockpit Tools goes first. AgentRelay allows 3 minutes in standard mode or 20 seconds in Unlimited mode, then checks the turn and queue again |
| Codex waiting for quota on the same account | AgentRelay |
| Claude, WorkBuddy and the other apps | AgentRelay |

This helps avoid duplicate sends. AgentRelay detects a running `cockpit-tools.exe` automatically.

Suggested setup:

1. In Cockpit Tools, turn on session resume for your Codex instance under multi-instance, session resume.
2. In AgentRelay, turn on "Continue after switching accounts" for Codex as the fallback when Cockpit Tools does not pick a task up.

AgentRelay never switches accounts and never asks Cockpit Tools to switch; that stays your decision. Keep the note above in mind: rotating accounts to stretch usage limits may break the terms of service and get accounts disabled.

## Privacy

- Everything stays on this computer. AgentRelay itself connects to no server; quota checks and continues go through each app's own program.
- Other apps' databases are opened read-only.
- To notice an account change it keeps only a hash of the account, never the email or tokens.
- Settings and history live in `%APPDATA%\AgentRelay`.

## Building from source

Needs Node.js 22.13 or newer.

```powershell
npm install
npm start
```

`npm start -- --demo` opens the window with sample data. `npm start -- --demo --self-test` checks the demo window automatically. `npm test` runs the tests, `npm run dist` builds the installer and the portable app into `dist`. `node test/live.js` runs the real Codex and Claude programs against a local fake API in throwaway profiles, so no account or quota is used.

For a demo-only screenshot use `npx electron scripts/screenshots.js --plan --lang=en --suffix=-en`. To verify a full automatic refresh cycle with a signed-in Claude Code account, run `npx electron test/claude-live.js --installed --cycle`. This needs the same version of AgentRelay installed and skips all task scanning and continuation. If you add `--screenshot` the real data stays in the local `dist` folder.

To release, bump the version in `package.json` and push a tag such as `v1.0.2`. GitHub Actions tests, builds and attaches the installers to the release. Release notes live under `docs/release-notes/`.

## License

[MIT](LICENSE). AgentRelay is not affiliated with OpenAI, Anthropic, Google or Tencent; their names belong to their owners.
