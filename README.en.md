# AgentRelay

[中文](README.md)

Coding agents often stop halfway: the usage limit runs out, or the app restarts. AgentRelay watches for those tasks in the background and, once the quota is back, continues them in the same conversation.

Works with **Codex**, **Claude**, **Antigravity** and **WorkBuddy**. Windows only.

![Track page](docs/track-en.png)

Each app gets a lane on the track, with time running left to right. A red pin marks where a task stopped, red stripes the wait for quota, a white ring the reset, a yellow pin the continue and a green check the finish. Remaining quota sits on the right.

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
- **Notifications** when a task stops, continues or fails, and when quota runs low.
- **Tray icon** with pause for 1 hour, 8 hours, or until you resume.
- **Quiet hours**, for example no automatic continues at night.
- **No endless retries.** A task is continued automatically at most a few times a day (3 by default), then handed to you.
- **Excluded folders** for tasks that should be left alone.
- **Permission requests go to you.** When Antigravity wants to run a command or edit a file while continuing, you decide. AgentRelay never approves for you.
- **History and diagnostics.** Export diagnostics without accounts or conversation content when reporting a problem.
- Chinese and English, light and dark appearance, start at sign-in.

## How each app is continued

| App | How | Needs |
|---|---|---|
| Codex | Automatic: queues the message on the task, then wakes the task. The message is sent exactly once. | Codex desktop app, open |
| Claude | Automatic: `claude --bg --resume` continues the session in the background. No permission-skipping flags are ever passed. | The `claude` command (Claude Code) |
| Antigravity | Automatic: loads the conversation through `agy acp` and sends the message. Asks you about permissions. | The `agy` command |
| WorkBuddy | Assisted: opens the conversation with the message copied, you paste and send. WorkBuddy's command line only works with the desktop app's sign-in, and AgentRelay does not read its credentials. | WorkBuddy desktop app |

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
| Codex after a switch or restart through Cockpit Tools | Cockpit Tools goes first. AgentRelay waits 3 minutes and continues the task only if it is still stopped |
| Codex waiting for quota on the same account | AgentRelay |
| Claude, WorkBuddy and the other apps | AgentRelay |

That way no task gets the continue message twice. AgentRelay notices Cockpit Tools by `cockpit-tools.exe` running; nothing needs to be set up.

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

`npm start -- --demo` opens the window with sample data. `npm test` runs the tests, `npm run dist` builds the installer and the portable app into `dist`. `node test/live.js` runs the real Codex and Claude programs against a local fake API in throwaway profiles, so no account or quota is used.

To release, bump the version in `package.json` and push a tag such as `v1.0.1`. GitHub Actions tests, builds and attaches the installers to the release.

## License

[MIT](LICENSE). AgentRelay is not affiliated with OpenAI, Anthropic, Google or Tencent; their names belong to their owners.
