/**
 * Local control API for the Johnny 5 window.
 * Adapted from desktop-mascot-mcp's src/main/httpServer.ts (MIT, (c) 2025 rennosuke-haresu).
 *
 * Changes from the original: binds to 127.0.0.1 only, requires a JSON
 * content type and sends no CORS headers (so web pages in a browser cannot
 * drive the avatar), and /speak can hold its response until playback ends.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { EmoteCommand, GestureCommand, LookCommand, SpeakCommand, SpeakResult } from '../shared/protocol';
import { validateEmote, validateGesture, validateLook, validateSpeak, type Result } from './validation';

export const DEFAULT_PORT = 3939;
const MAX_BODY = 32 * 1024 * 1024; // WAV + tracks for a few minutes of speech

export interface ShellHandlers {
  speak(cmd: SpeakCommand): Promise<SpeakResult>;
  emote(cmd: EmoteCommand): void;
  gesture(cmd: GestureCommand): void;
  look(cmd: LookCommand): void;
  stop(): void;
  status(): Record<string, unknown>;
}

function send(res: ServerResponse, status: number, payload: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createRequestHandler(h: ShellHandlers) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.method === 'GET' && req.url === '/health') return send(res, 200, { status: 'ok', ...h.status() });
      if (req.method !== 'POST') return send(res, 405, { error: 'Method not allowed' });
      if (!(req.headers['content-type'] ?? '').startsWith('application/json'))
        return send(res, 415, { error: 'Content-Type must be application/json' });
      let raw: string;
      try {
        raw = await readBody(req);
      } catch {
        return send(res, 413, { error: 'Payload too large' });
      }
      let data: unknown;
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        return send(res, 400, { error: 'Invalid JSON' });
      }
      const run = <T>(r: Result<T>, fn: (v: T) => unknown) => {
        if (!r.ok) return send(res, 400, { error: r.error });
        fn(r.value);
        return send(res, 200, { success: true });
      };
      switch (req.url) {
        case '/speak': {
          const r = validateSpeak(data);
          if (!r.ok) return send(res, 400, { error: r.error });
          const result = await h.speak(r.value);
          return send(res, 200, result);
        }
        case '/emote':
          return run(validateEmote(data), (v) => h.emote(v));
        case '/gesture':
          return run(validateGesture(data), (v) => h.gesture(v));
        case '/look':
          return run(validateLook(data), (v) => h.look(v));
        case '/stop':
          h.stop();
          return send(res, 200, { success: true });
        default:
          return send(res, 404, { error: 'Not found' });
      }
    } catch (err) {
      console.error('[johnny5-shell] request failed', err);
      if (!res.headersSent) send(res, 500, { error: 'Internal error' });
    }
  };
}

export function startHttpServer(h: ShellHandlers, port = DEFAULT_PORT, host = '127.0.0.1'): Promise<Server> {
  const server = createServer(createRequestHandler(h));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}
