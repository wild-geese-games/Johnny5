# Third-party sources

Johnny 5 is MIT licensed. Everything it builds on is MIT, Apache-2.0 or
BSD licensed, all compatible with MIT. Nothing below is vendored into this
repository unless the table says "adapted code".

| Project | Licence | How Johnny 5 uses it |
| --- | --- | --- |
| [Desktop Mascot MCP](https://github.com/rennosuke-haresu/desktop-mascot-mcp) by rennosuke-haresu, commit `c56e1e6` | MIT, © 2025 rennosuke-haresu | **Adapted code.** The shell's transparent window and Ctrl+, mode toggle (`shell/src/main/window.ts`), the local HTTP control server (`shell/src/main/httpServer.ts`) and the shape of the `speak` tool (`mcp/src/tools.ts`) are adapted from it. Its VRM renderer and Japanese TTS are not used. |
| [Kokoro](https://github.com/hexgrad/kokoro) by hexgrad (`kokoro` 0.9.x) and the [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) weights | Apache-2.0 | Dependency of `johnny5-voice`, installed from PyPI. The weights download from Hugging Face on first run. We read its per-phoneme durations (`pred_dur`) for lip-sync. |
| [misaki](https://github.com/hexgrad/misaki) | Apache-2.0 | Kokoro's English phonemiser (installed with Kokoro). Our viseme table covers its English phoneme set. |
| [Humanoit](https://github.com/azakhary/humanoit) by Avetis Zakharyan and contributors | MIT (code) | **Not included.** Users build and export their own character with it. Johnny 5 is tested against commit `29ef3b4d429ff6211194d36fe369158e784d0e1c` (2026-12-19); stay on that version until the export test passes on a newer one. Humanoit's private add-on packs are not used or supported. |
| Epic Games MetaHuman data (downloaded locally by Humanoit Companion) | Epic's own terms, **not** open source | **Never bundled or committed.** A character exported from it lives only on the user's machine and is loaded at runtime from a path in `johnny5.config.json`. `.gitignore` blocks `.glb`, `.fbx`, `.uasset` and `.dna` files. |
| [three.js](https://github.com/mrdoob/three.js) | MIT | Renders the user's GLB character in the shell. |
| [Electron](https://github.com/electron/electron) | MIT | The desktop window. |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk) | MIT | The MCP server. |
| [zod](https://github.com/colinhacks/zod) | MIT | Tool input schemas. |
| [FastAPI](https://github.com/fastapi/fastapi), [uvicorn](https://github.com/encode/uvicorn) | MIT, BSD-3-Clause | The voice service's HTTP API. |
| [NumPy](https://numpy.org) | BSD-3-Clause | Lip-sync track maths. |
| [esbuild](https://github.com/evanw/esbuild), [TypeScript](https://github.com/microsoft/TypeScript), [Vitest](https://github.com/vitest-dev/vitest), [pytest](https://github.com/pytest-dev/pytest) | MIT / Apache-2.0 | Build and test tools only. |

The viseme names (`sil`, `PP`, `FF`, ... `U`) follow the widely used Oculus
viseme convention; the phoneme table, mouth poses and blending code are our own.
The 52 face channel names are Apple's ARKit blendshape names, used as an
interoperability convention.
