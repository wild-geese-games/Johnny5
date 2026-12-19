/**
 * Split text into speakable pieces of up to `max` characters, breaking at
 * sentence ends where possible. The first piece is kept short so the avatar
 * starts talking quickly while the rest is synthesised.
 */
export function splitForSpeech(text: string, max = 300, firstMax = 160): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)\s*/g) ?? [clean];
  const out: string[] = [];
  let cur = '';
  const limit = () => (out.length === 0 ? firstMax : max);
  const push = () => {
    if (cur.trim()) out.push(cur.trim());
    cur = '';
  };
  for (const s of sentences) {
    if (s.length > limit()) {
      push();
      // A very long sentence: break at commas, then at spaces.
      let rest = s;
      while (rest.length > limit()) {
        const lim = limit();
        let cut = Math.max(rest.lastIndexOf(', ', lim), rest.lastIndexOf('; ', lim));
        if (cut < lim / 3) cut = rest.lastIndexOf(' ', lim);
        if (cut <= 0) cut = lim;
        out.push(rest.slice(0, cut + 1).trim());
        rest = rest.slice(cut + 1);
      }
      cur = rest;
    } else if ((cur + s).length > limit()) {
      push();
      cur = s;
    } else {
      cur += s;
    }
  }
  push();
  return out;
}
