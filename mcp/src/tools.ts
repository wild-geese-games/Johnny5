/**
 * Johnny 5 MCP tools. The speak tool's shape follows desktop-mascot-mcp's
 * speak tool (MIT, (c) 2025 rennosuke-haresu): text plus optional emotion
 * and gesture, answering "OK" with notes when a part is unavailable.
 */
import { z } from 'zod';
import { ServiceError, type ShellClient, type VoiceClient } from './clients.js';
import { EMOTIONS, GESTURES, LOOK_TARGETS } from './protocol.js';
import { splitForSpeech } from './text.js';

export type ToolResult = {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};
const ok = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface Defaults { voice?: string; speed?: number }

export const speakShape = {
  text: z.string().min(1).max(4000).describe('What to say, in natural spoken English. Keep it conversational: no markdown, code or URLs.'),
  emotion: z.enum(EMOTIONS).optional().describe('Facial expression while speaking. Default neutral.'),
  intensity: z.number().min(0).max(1).optional().describe('Strength of the expression, 0..1. Default 0.7.'),
  gesture: z.enum(GESTURES).optional().describe('A head or face gesture as speech starts.'),
  voice: z.string().optional().describe('Kokoro voice id, e.g. am_michael, af_heart, bf_emma. Default from JOHNNY5_VOICE.'),
  speed: z.number().min(0.5).max(2).optional().describe('Speaking rate. Default 1.'),
};
export const emoteShape = {
  emotion: z.enum(EMOTIONS),
  intensity: z.number().min(0).max(1).optional().describe('0..1, default 0.7'),
  duration: z.number().min(0).max(600).optional().describe('Seconds to hold before relaxing. Omit to hold until changed.'),
};
export const gestureShape = { gesture: z.enum(GESTURES) };
export const lookShape = {
  target: z.enum(LOOK_TARGETS).optional().describe('"user" looks at the person; "left"/"right" are as the person sees the screen; "cursor" follows the mouse pointer.'),
  x: z.number().min(-1).max(1).optional().describe('-1 screen left .. 1 screen right (the user\'s view), when no target is given'),
  y: z.number().min(-1).max(1).optional().describe('-1 down .. 1 up, when no target is given'),
  duration: z.number().min(0).max(600).optional().describe('Seconds before looking back at the user. Omit to hold.'),
};

type Args<S extends z.ZodRawShape> = z.infer<z.ZodObject<S>>;

/** Fixed defaults, or a function that reads them (e.g. from the app's settings) before each speak. */
export type DefaultsSource = Defaults | (() => Promise<Defaults>);

export function createHandlers(voice: VoiceClient, shell: ShellClient, defaultsSource: DefaultsSource = {}) {
  return {
    async speak(a: Args<typeof speakShape>): Promise<ToolResult> {
      const parts = splitForSpeech(a.text);
      if (!parts.length) return fail('Nothing to say: text is empty.');
      const defaults = typeof defaultsSource === 'function' ? await defaultsSource().catch((): Defaults => ({})) : defaultsSource;
      const v = a.voice ?? defaults.voice;
      const speed = a.speed ?? defaults.speed;
      let seconds = 0;
      let shellUp = true;
      // Synthesis of piece n+1 overlaps playback of piece n.
      let next = voice.synthesize(parts[0], v, speed);
      for (let i = 0; i < parts.length; i++) {
        let synth;
        try {
          synth = await next;
        } catch (e) {
          return fail(`Could not synthesise speech: ${why(e)}. Start it with: johnny5-voice (see README).`);
        }
        if (i + 1 < parts.length) {
          next = voice.synthesize(parts[i + 1], v, speed);
          next.catch(() => undefined); // handled when awaited
        }
        seconds += synth.duration;
        if (!shellUp) continue;
        try {
          await shell.speak({
            audio_wav_base64: synth.audio_wav_base64,
            tracks: synth.tracks,
            text: parts[i],
            emotion: i === 0 ? a.emotion : undefined,
            intensity: a.intensity,
            gesture: i === 0 ? a.gesture : undefined,
            wait: i === parts.length - 1,
          });
        } catch (e) {
          if (e instanceof ServiceError && e.unreachable) shellUp = false;
          else return fail(`The avatar window rejected the speech: ${why(e)}`);
        }
      }
      if (!shellUp) return ok(`OK (avatar window not running; synthesised ${seconds.toFixed(1)} s of speech but nothing was played)`);
      return ok(`OK (spoke ${seconds.toFixed(1)} s)`);
    },

    async emote(a: Args<typeof emoteShape>): Promise<ToolResult> {
      try {
        await shell.emote(a);
        return ok('OK');
      } catch (e) {
        return fail(why(e));
      }
    },

    async gesture(a: Args<typeof gestureShape>): Promise<ToolResult> {
      try {
        await shell.gesture(a);
        return ok('OK');
      } catch (e) {
        return fail(why(e));
      }
    },

    async look_at(a: Args<typeof lookShape>): Promise<ToolResult> {
      if (!a.target && (a.x === undefined || a.y === undefined)) return fail('Give a target, or both x and y.');
      try {
        await shell.look(a);
        return ok('OK');
      } catch (e) {
        return fail(why(e));
      }
    },

    async stop_speaking(): Promise<ToolResult> {
      try {
        await shell.stop();
        return ok('OK');
      } catch (e) {
        return fail(why(e));
      }
    },
  };
}
