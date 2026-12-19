#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ShellClient, VoiceClient } from './clients.js';
import { createHandlers, emoteShape, gestureShape, lookShape, speakShape } from './tools.js';

const VERSION = '0.1.0';

export const INSTRUCTIONS = `You have a face and a voice: the Johnny 5 avatar on the user's desktop.
- After each reply, call speak with a short spoken version (one to three sentences). Do not read out code, tables, links or long lists; summarise them.
- Pick an emotion that fits what you say. Use gestures sparingly: nod to agree, shake to disagree, think while working something out.
- Use emote or look_at on their own for non-verbal reactions, e.g. look_at "user" when you finish.
- If speak reports that the voice service or the window is not running, mention it once and carry on in text.`;

async function main() {
  const voice = new VoiceClient(process.env.JOHNNY5_VOICE_URL ?? 'http://127.0.0.1:5577');
  const shell = new ShellClient(process.env.JOHNNY5_SHELL_URL ?? 'http://127.0.0.1:3939');
  const speed = process.env.JOHNNY5_SPEED ? Number(process.env.JOHNNY5_SPEED) : undefined;
  const h = createHandlers(voice, shell, { voice: process.env.JOHNNY5_VOICE || undefined, speed });

  const server = new McpServer({ name: 'johnny5', version: VERSION }, { instructions: INSTRUCTIONS });
  server.registerTool('speak', {
    title: 'Speak',
    description: 'Say something out loud through the Johnny 5 avatar, with lip-sync, an optional facial expression and gesture. Returns when speech finishes.',
    inputSchema: speakShape,
  }, h.speak);
  server.registerTool('emote', {
    title: 'Emote',
    description: 'Change the avatar\'s facial expression without speaking.',
    inputSchema: emoteShape,
  }, h.emote);
  server.registerTool('gesture', {
    title: 'Gesture',
    description: 'Play a short head or face gesture: nod, shake, tilt, think, wink, raise_brows or shrug.',
    inputSchema: gestureShape,
  }, h.gesture);
  server.registerTool('look_at', {
    title: 'Look at',
    description: 'Point the avatar\'s eyes and head: at the user, a direction, the mouse pointer, or x/y coordinates.',
    inputSchema: lookShape,
  }, h.look_at);
  server.registerTool('stop_speaking', {
    title: 'Stop speaking',
    description: 'Stop the current speech and clear anything queued.',
    inputSchema: {},
  }, h.stop_speaking);

  await server.connect(new StdioServerTransport());
  console.error(`johnny5-mcp ${VERSION} ready (voice ${voice.baseUrl}, window ${shell.baseUrl})`);
}

main().catch((e) => {
  console.error('johnny5-mcp failed to start:', e);
  process.exit(1);
});
