// 先小探测：sidx 通常紧跟 moov 在头部，64KB 足够；解析失败再补拉到上限重试
export const HLS_INDEX_BYTES = 64 * 1024;
export const HLS_INDEX_MAX_BYTES = 256 * 1024;

interface Segment {
  start: number;
  size: number;
  seconds: number;
}

interface AudioIndex {
  initBytes: number;
  segments: Segment[];
}

// B 站 DASH 音频的头部 sidx 记录每个 fMP4 片段的字节范围和时长。
function readAudioIndex(prefix: Uint8Array, total: number, maxPartBytes: number): AudioIndex | null {
  const view = new DataView(prefix.buffer, prefix.byteOffset, prefix.byteLength);
  let sawMoov = false;
  for (let start = 0; start + 8 <= view.byteLength;) {
    const size = view.getUint32(start);
    const end = start + size;
    if (size < 8 || end > view.byteLength) return null;
    const type = view.getUint32(start + 4);
    if (start === 0 && type !== 0x66747970 /* ftyp */) return null;
    if (type === 0x6d6f6f76 /* moov */) sawMoov = true;
    if (type === 0x73696478 /* sidx */) {
      if (!sawMoov || size < 32) return null;
      const version = view.getUint8(start + 8);
      if (version !== 0 && version !== 1) return null;
      const entries = start + (version === 0 ? 32 : 40);
      if (entries > end) return null;
      const timescale = view.getUint32(start + 16);
      if (timescale === 0) return null;
      const firstOffset = version === 0 ? view.getUint32(start + 24) : Number(view.getBigUint64(start + 28));
      const count = view.getUint16(entries - 2);
      if (count === 0 || count > 4096 || entries + count * 12 !== end || firstOffset > total - end) return null;
      let offset = end + firstOffset;
      const segments: Segment[] = [];
      for (let entry = entries; entry < end; entry += 12) {
        // 高位为 1 表示另一个索引。这里只接受直接指向媒体片段的条目。
        const bytes = view.getUint32(entry);
        const ticks = view.getUint32(entry + 4);
        if (bytes === 0 || bytes >= 0x80000000 || bytes > maxPartBytes || bytes > total - offset || ticks === 0) {
          return null;
        }
        segments.push({ start: offset, size: bytes, seconds: ticks / timescale });
        offset += bytes;
      }
      const first = segments[0];
      // 在探测范围内时，确认索引确实指向独立的媒体片段。
      if (first !== undefined && first.start + 8 <= view.byteLength) {
        const firstBox = view.getUint32(first.start + 4);
        if (firstBox !== 0x6d6f6f66 /* moof */ && firstBox !== 0x73747970 /* styp */) return null;
      }
      return { initBytes: start, segments };
    }
    start = end;
  }
  return null;
}

export function audioPlaylist(
  prefix: Uint8Array,
  total: number,
  maxPartBytes: number,
  partUrl: (start: number, end: number) => string,
): string | null {
  const index = readAudioIndex(prefix, total, maxPartBytes);
  if (index === null) return null;
  return [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-PLAYLIST-TYPE:VOD",
    "#EXT-X-MEDIA-SEQUENCE:0",
    `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...index.segments.map((segment) => segment.seconds)))}`,
    `#EXT-X-MAP:URI="${partUrl(0, index.initBytes - 1)}"`,
    ...index.segments.flatMap(({ start, size, seconds }) => [
      `#EXTINF:${seconds.toFixed(6)},`,
      partUrl(start, start + size - 1),
    ]),
    "#EXT-X-ENDLIST",
    "",
  ].join("\n");
}
