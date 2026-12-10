export function hashString(input: string): number {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export function coverColors(eventId: string): [string, string] {
  const hash = hashString(eventId);
  return [`hsl(${hash % 360} 72% 55%)`, `hsl(${(hash * 7 + 130) % 360} 65% 32%)`];
}

export function coverDataUrl(eventId: string): string {
  if (typeof document === "undefined") return "";
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return "";
  const [from, to] = coverColors(eventId);
  const gradient = ctx.createLinearGradient(0, 0, 512, 512);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  return canvas.toDataURL("image/png");
}
