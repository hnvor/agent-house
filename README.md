# Agent House

A cutaway 3D house in the browser where every resident is a real Claude Code session. You hire people, give them tasks by text or voice, and watch who is working, who is stuck and who is waiting for your permission.

![The house: two residents ask for permission, one has finished a page](docs/house.jpg)

*Screenshot with scripted agents (`npm run demo`), not a live model.*

## What is interesting here

- **The state of an agent is visible without opening a chat.** A resident types at the desk while working, walks to the edge of the room and waves when a permission is needed, and gets a bubble with Allow / No.
- **One agent can change the world it lives in.** The Admin has its own MCP server (`look`, `catalog`, `build`, `undo`, `reload`). It takes a picture of a room, builds, looks again and corrects its own work.
- **The Admin can also edit the game's code while you play.** `reload` checks the syntax, reloads your page and returns start-up errors to the agent. The last ten versions that ran without errors are kept, and a small rescue screen that does not depend on the rest of the code can bring one back.
- **Finished pages become things.** When a resident saves a page, it hangs as a frame on the archive wall and opens in a sandboxed iframe.
- **Speech recognition stays on your computer** (Whisper large-v3 on the GPU, optional).

There is also a farm, a kitchen, digging for crystals, a first-person walk and Snake on the arcade machine, because it is a game too.

## Run it

Needs Node.js 20.11 or newer. Try it without a Claude account first:

```
npm run demo
```

The demo uses `fake-claude.mjs`, a scripted stand-in that speaks the same protocol. Give a resident a message with the word `permission`, `page` or `crash`.

With real agents you need [Claude Code](https://claude.com/claude-code) installed and signed in:

```
npm start
```

The server prints a one-time link and opens it in your browser. It shuts down by itself a minute after the tab is closed and nobody is working. Agents spend your Claude usage limits.

| Variable | Meaning |
|---|---|
| `CLAUDE_BIN` | path to the CLI, by default `~/.local/bin/claude` |
| `PORT` | 4522 by default |
| `OFFICE_DATA` | where the house, chats and agents' folders are kept, by default this folder |
| `AGENT_CHROME=1` | let agents use Claude in Chrome |
| `NO_OPEN=1` | do not open the browser |

Developed and tested on Windows 11. The macOS and Linux branches in `platform.mjs` have not been run yet.

### Voice

Windows with a Vulkan GPU: run `npm install`, then put [ggml-large-v3-q5_0.bin](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-q5_0.bin) (1.1 GB) into `voice/`. Tap `V` to talk, or hold it. Recordings are not saved. Everything else works without this step.

## How it works

```
browser (Three.js)  <- server-sent events -  serve.mjs  <- stream-json ->  one claude process per resident
        ^                                        |
        '---- look / build ---- admin.mjs (MCP) -'------ only the Admin has these tools
```

| File | Role |
|---|---|
| `serve.mjs`, `gate.mjs` | HTTP server and access |
| `sessions.mjs` | processes, permission requests, sleep and resume |
| `admin.mjs`, `world.js` | the Admin's MCP tools: server half and page half |
| `game.js`, `chat.js` | the house, items and farm; residents and conversations |
| `gfx.js`, `batch.js` | rendering: room light is computed in the shader from one small texture, static parts are merged into large chunks |

There is no build step and no framework.

## Security

The server starts processes that can touch your disk, so the interesting question is who may press Allow. Checking `Host` and `Origin` stops other websites, but any local program, including an agent with a terminal, can forge both headers and approve its own request.

- The server prints a one-time link. The browser exchanges it for an `HttpOnly`, `SameSite=Strict` cookie, and nothing except the Admin's MCP endpoint, which has its own key, answers without it.
- New residents ask about everything by default.
- Pages written by agents are served with a `sandbox` policy.

`npm test` starts the real server with scripted agents and runs these attacks against it.

**What this does not solve:** agents run as your user. One that you allow to run arbitrary commands could read the browser's data or another process. Against that you need a container or a separate account.

## Credits

[Three.js](https://threejs.org) (MIT), Rubik (OFL), furniture and kitchen by [KayKit](https://kaylousberg.itch.io) (CC0), people, animals and plants by [Quaternius](https://quaternius.com) (CC0), electronics by [Kenney](https://kenney.nl) (CC0). Licence texts are in `licenses/`.

Built with Claude Code. Not affiliated with Anthropic.
