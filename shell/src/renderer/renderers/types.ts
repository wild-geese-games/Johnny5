import type { Frame } from '../avatar';

/** Anything that can show the avatar: the placeholder face or a user's GLB character. */
export interface FaceRenderer {
  readonly name: string;
  render(frame: Frame): void;
  resize(width: number, height: number): void;
  dispose(): void;
}
