# Johnny 5

> Working title. Rename before any public release.

A desktop avatar that Claude speaks and emotes through. Claude calls MCP tools
(`speak`, `emote`, `gesture`, `look_at`); a local Kokoro voice turns the text
into English speech with lip-sync timing; a transparent, always-on-top window
plays the audio and animates the face in step with it.

The face is either a simple placeholder (works out of the box) or **your own**
photorealistic character exported from [Humanoit](https://github.com/azakhary/humanoit).
No character or Epic MetaHuman data ships with this repository.

![Placeholder face mid-sentence](docs/placeholder-face.png)

## How it fits together

```
Claude ──MCP──▶ johnny5-mcp ──HTTP──▶ johnny5-voice (Python, Kokoro)
                     │                   returns WAV + phoneme timings + 50 fps ARKit tracks
                     └──────HTTP──────▶ johnny5-shell (Electron window)
                                          plays audio, drives the face from the audio clock,
                                          layers emotions, gestures, blinks, gaze and idle motion
```

| Folder | What it is | Port |
| --- | --- | --- |
| `voice/` | `johnny5-voice`: Kokoro TTS service with lip-sync tracks | 127.0.0.1:5577 |
| `shell/` | `johnny5-shell`: the transparent avatar window | 127.0.0.1:3939 |
| `mcp/` | `johnny5-mcp`: the MCP server Claude talks to (stdio) | none |

All three only listen on localhost.

## The app

`shell/` is the Johnny 5 app. It lives in the tray and starts everything
else itself, so there is only one program to run:

- **Avatar**: the transparent window. Click the tray icon to show or hide it.
- **Studio**: the Humanoit character editor, built into the app. Design a
  character and press **Use for Johnny 5**; the app saves it and the avatar
  switches to it. No export or file copying.
- **Settings**: character list and GLB import, voice, speed, mouth movement,
  eye follow, helper status, and **Copy Claude setup**.
- **Helpers**: the voice service starts with the app; the Studio's editor
  server and its helper (Humanoit Companion) start when the Studio opens.
  Each is restarted if it crashes and stopped on quit. A helper that is
  already running on its port is used as it is.

Claude starts the MCP server itself. **Copy Claude setup** gives a config
entry that runs the MCP server bundled in the app, so no separate Node
install is needed.

### Building the Studio

The Studio is a clean snapshot of Humanoit at a pinned commit (no git
history), plus a small bridge file in `studio/patch/`. Build it once:

```powershell
node studio/build-studio.mjs
```

It downloads the snapshot, applies the bridge, installs Humanoit's public
npm dependencies and builds the editor into `studio/vendor/` (git-ignored).
Epic MetaHuman data is not part of it: the Studio's helper downloads that on
your own machine, after you accept Epic's terms in the editor.

## Setup

You need Python 3.12 (Kokoro's English phonemiser does not install cleanly on
3.13 yet) and Node.js 20 or newer. Commands below are for Windows PowerShell;
on macOS or Linux use `python3.12` and `source .venv/bin/activate`.

### 1. Voice

```powershell
cd voice
py -3.12 -m venv .venv
.venv\Scripts\activate
pip install -e ".[kokoro]"
johnny5-voice
```

The first run downloads Kokoro-82M (about 330 MB) from Hugging Face. The
`kokoro` extra pins `torch` below 2.16, because 2.16 removed an API that
Kokoro's English phonemiser still uses. Optional:
install [eSpeak NG](https://github.com/espeak-ng/espeak-ng/releases) so Kokoro
can pronounce words missing from its dictionary.

### 2. Window

```powershell
cd shell
npm install
npm start
```

Drag the face to move it. Press **Ctrl+,** to switch to a framed window you can
resize, and again to return to the clean overlay.

### 3. MCP server

```powershell
cd mcp
npm install
npm run build
```

Claude Code:

```powershell
claude mcp add johnny5 -- node C:\path\to\Johnny5\mcp\dist\index.js
```

Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "johnny5": {
      "command": "node",
      "args": ["C:\\path\\to\\Johnny5\\mcp\\dist\\index.js"],
      "env": { "JOHNNY5_VOICE": "am_michael" }
    }
  }
}
```

The server sends Claude instructions to speak a short version of each reply.

## Tools

| Tool | Arguments | Effect |
| --- | --- | --- |
| `speak` | `text`, optional `emotion`, `intensity`, `gesture`, `voice`, `speed` | Speaks with lip-sync. Long text is split at sentence ends and synthesised while earlier parts play. Returns when speech ends. |
| `emote` | `emotion`, optional `intensity`, `duration` | Changes expression without speaking. |
| `gesture` | `nod`, `shake`, `tilt`, `think`, `wink`, `raise_brows`, `shrug` | A short head or face movement. |
| `look_at` | `target` (`user`, `left`, `right`, `up`, `down`, `away`, `cursor`) or `x`, `y` in -1..1, optional `duration` | Moves eyes and head. `cursor` follows the mouse pointer. |
| `stop_speaking` | none | Stops speech and clears the queue. |

Emotions: `neutral`, `happy`, `sad`, `angry`, `relaxed`, `surprised`, `thinking`.

## Settings

| Variable | Default | Used by |
| --- | --- | --- |
| `JOHNNY5_VOICE` | `am_michael` | mcp: default Kokoro voice (English `a*` and `b*` voices only) |
| `JOHNNY5_SPEED` | `1` | mcp: speaking rate |
| `JOHNNY5_VOICE_URL` | `http://127.0.0.1:5577` | mcp |
| `JOHNNY5_SHELL_URL` | `http://127.0.0.1:3939` | mcp |
| `JOHNNY5_VOICE_PORT`, `JOHNNY5_VOICE_BACKEND` | `5577`, `kokoro` | voice (`dummy` needs no model) |
| `JOHNNY5_SHELL_PORT`, `JOHNNY5_CHARACTER`, `JOHNNY5_CONFIG` | `3939`, none, `shell/johnny5.config.json` | shell |

## Using your own character

Build a character in Humanoit (tested at commit `29ef3b4`), keep the export outside this repository, and point the shell at it in
`shell/johnny5.config.json` (git-ignored):

```json
{
  "character": "C:/Users/you/Johnny5Characters/me.glb",
  "morphMap": {},
  "followCursor": true,
  "lipSyncGain": 0.85
}
```

`lipSyncGain` scales mouth movement (default 0.85; try 0.6 to 1.3). `followCursor`
makes the eyes and head follow the mouse pointer when idle.

Export it as **Game-ready GLB** (neutral A-pose, Mixamo skeleton). It carries
51 ARKit face shapes as morph targets (all but `mouthClose`), which is exactly what Johnny 5's lip-sync and expressions drive,
so no mapping should be needed. `morphMap` lets you rename channels for other
exporters, e.g. `{"jawOpen": "Face_JawOpen"}`. The window logs which channels
the character lacks. If the file has no ARKit shapes the face will not move;
this is the open question the export test on a real character answers (path A:
render the GLB ourselves, as implemented here; path B: embed a pinned
Humanoit presenter instead).

**Never commit character files or anything downloaded from Epic.** The
`.gitignore` blocks the common formats.

## Development

```
cd voice && pip install -e ".[dev]" && pytest
cd shell && npm install && npm run typecheck && npm test
cd mcp && npm install && npm run typecheck && npm test
```

## Credits

Johnny 5 adapts code from Desktop Mascot MCP and builds on Kokoro, Humanoit,
three.js, Electron and the MCP SDK. Full list with licences: [THIRD_PARTY.md](THIRD_PARTY.md).

## Licence

MIT for Johnny 5's own code. See [LICENSE](LICENSE).
