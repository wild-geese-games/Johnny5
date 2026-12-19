/**
 * A simple 2D face drawn from ARKit weights. It stands in until a user
 * exports their own character, and makes lip-sync easy to judge by eye.
 */
import type { Frame, Weights } from '../avatar';
import type { FaceRenderer } from './types';

const g = (w: Weights, k: string) => w[k] ?? 0;
const pair = (w: Weights, k: string) => (g(w, k + 'Left') + g(w, k + 'Right')) / 2;

export class PlaceholderRenderer implements FaceRenderer {
  readonly name = 'placeholder';
  private ctx: CanvasRenderingContext2D;
  private w = 1;
  private h = 1;
  private dpr = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(width: number, height: number) {
    this.dpr = window.devicePixelRatio || 1;
    this.w = width;
    this.h = height;
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
  }

  dispose() {}

  render({ weights: w, head, gaze }: Frame) {
    const c = this.ctx;
    const s = Math.min(this.w / 420, this.h / 520); // design units -> pixels
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);

    const cx = this.w / 2 + head.yaw * 90 * s;
    const cy = this.h * 0.46 - head.pitch * 120 * s;
    c.translate(cx, cy);
    c.rotate(-head.roll);
    c.scale(s, s);
    // Features shift further than the head outline: a cheap sense of depth.
    const fx = head.yaw * 40;
    const fy = -head.pitch * 50;

    // Head
    const grad = c.createRadialGradient(-40, -70, 30, 0, 0, 220);
    grad.addColorStop(0, '#f1d3bf');
    grad.addColorStop(1, '#c99a80');
    c.fillStyle = grad;
    c.beginPath();
    c.ellipse(0, 0, 150, 190, 0, 0, Math.PI * 2);
    c.fill();

    // Eyes
    for (const side of [-1, 1] as const) {
      const L = side < 0 ? 'Left' : 'Right'; // character's left is screen right; keep it simple: mirror
      const ex = side * 58 + fx;
      const ey = -30 + fy;
      const blink = Math.min(1, g(w, 'eyeBlink' + L) + 0.35 * g(w, 'eyeSquint' + L) + 0.2 * g(w, 'cheekSquint' + L));
      const wide = g(w, 'eyeWide' + L);
      const open = Math.max(0.02, (1 - blink) * (1 + 0.35 * wide));
      c.save();
      c.beginPath();
      c.ellipse(ex, ey, 30, 18 * open, 0, 0, Math.PI * 2);
      c.clip();
      c.fillStyle = '#fbfbf8';
      c.fillRect(ex - 32, ey - 22, 64, 44);
      const ix = ex + gaze.x * 14;
      const iy = ey - gaze.y * 9;
      c.fillStyle = '#4a6b8a';
      c.beginPath();
      c.arc(ix, iy, 11, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#111';
      c.beginPath();
      c.arc(ix, iy, 5, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = 'rgba(255,255,255,.8)';
      c.beginPath();
      c.arc(ix - 4, iy - 4, 2.5, 0, Math.PI * 2);
      c.fill();
      c.restore();
      c.strokeStyle = '#7a5543';
      c.lineWidth = 2;
      c.beginPath();
      c.ellipse(ex, ey, 30, 18 * open, 0, Math.PI, Math.PI * 2);
      c.stroke();

      // Brow: inner end near the nose, outer end at the temple.
      const inner = g(w, 'browInnerUp') - g(w, 'browDown' + L);
      const outer = g(w, 'browOuterUp' + L) - 0.5 * g(w, 'browDown' + L);
      c.strokeStyle = '#5b3b2c';
      c.lineWidth = 7;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(ex - side * 30, ey - 34 - inner * 16);
      c.quadraticCurveTo(ex, ey - 42 - (inner + outer) * 9, ex + side * 32, ey - 32 - outer * 14);
      c.stroke();
    }

    // Nose
    const sneer = pair(w, 'noseSneer');
    c.strokeStyle = 'rgba(120,80,60,.6)';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(fx * 1.1 - 4, 5 + fy);
    c.quadraticCurveTo(fx * 1.1 + 12, 42 + fy, fx * 1.1 - 8 - sneer * 4, 48 + fy - sneer * 4);
    c.stroke();

    // Mouth
    const jaw = g(w, 'jawOpen');
    const stretch = pair(w, 'mouthStretch');
    const smile = pair(w, 'mouthSmile');
    const frown = pair(w, 'mouthFrown');
    const pucker = g(w, 'mouthPucker');
    const funnel = g(w, 'mouthFunnel');
    const press = pair(w, 'mouthPress');
    const roll = (g(w, 'mouthRollLower') + g(w, 'mouthRollUpper')) / 2;
    const lower = pair(w, 'mouthLowerDown');
    const upper = pair(w, 'mouthUpperUp');
    const close = g(w, 'mouthClose');

    const mx = fx * 0.9;
    const my = 95 + fy * 0.8 + jaw * 10;
    const half = 46 * (1 + 0.3 * stretch + 0.15 * smile - 0.45 * pucker - 0.3 * funnel);
    const lipsApart = Math.max(0, 1 - 1.2 * press - 0.8 * roll - close);
    const openDown = (jaw * 46 + lower * 10) * lipsApart;
    const openUp = (upper * 8 + funnel * 6 + jaw * 4) * lipsApart;
    const corner = -smile * 14 + frown * 12;
    const round = funnel + pucker; // rounder opening

    c.fillStyle = '#5a1f22';
    c.beginPath();
    c.moveTo(mx - half, my + corner);
    c.bezierCurveTo(mx - half * (0.5 - round * 0.2), my - openUp - 4, mx + half * (0.5 - round * 0.2), my - openUp - 4, mx + half, my + corner);
    c.bezierCurveTo(mx + half * (0.6 - round * 0.2), my + openDown + 6, mx - half * (0.6 - round * 0.2), my + openDown + 6, mx - half, my + corner);
    c.fill();
    if (openDown > 8) {
      c.fillStyle = '#f4f1ea';
      c.fillRect(mx - half * 0.55, my - openUp - 3, half * 1.1, Math.min(9, openDown * 0.25));
    }
    c.strokeStyle = '#a8545a';
    c.lineWidth = 5 - 2 * roll;
    c.lineJoin = 'round';
    c.stroke();
  }
}
