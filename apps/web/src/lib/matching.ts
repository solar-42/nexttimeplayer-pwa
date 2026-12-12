import {
  trackKeyOf,
  type BiliResolveResponse,
  type SetlistEntry,
  type Track,
  type TrackSetlistMatch,
} from "@nexttimeplayer/shared";
import Fuse from "fuse.js";

const NOISE_WORDS = ["房东的猫", "官方", "完整版", "4k", "1080p", "高码率"];
const SIMILARITY_FLOOR = 0.6;
const PART_WEIGHT = 1.3;
const TITLE_DESC_WEIGHT = 1;

export interface BiliSource {
  label: string;
  url: string;
  resolve: BiliResolveResponse;
}

interface Corpus {
  text: string;
  weight: number;
}

interface RawTrack {
  bvid: string;
  cid: string;
  page: number;
  title: string;
  durationSeconds: number;
  sourceIndex: number;
  sourceLabel: string;
  sourceUrl: string;
  coverPic: string;
  corpus: Corpus[];
}

export function normalizeTitle(input: string): string {
  let text = input.normalize("NFKC").toLowerCase();
  for (const word of NOISE_WORDS) text = text.replaceAll(word, "");
  return text.replace(/[\s\p{P}\p{S}]+/gu, "");
}

function scoreEntry(songTitle: string, corpus: Corpus[]): number {
  const normalizedSong = normalizeTitle(songTitle);
  if (normalizedSong.length === 0) return 0;
  let best = 0;
  for (const { text, weight } of corpus) {
    const normalizedText = normalizeTitle(text);
    if (normalizedText.length === 0) continue;
    if (normalizedText.includes(normalizedSong)) {
      best = Math.max(best, normalizedSong.length * weight);
      continue;
    }
    const fuse = new Fuse([normalizedText], {
      includeScore: true,
      threshold: 1 - SIMILARITY_FLOOR,
      ignoreLocation: true,
    });
    const hit = fuse.search(normalizedSong)[0];
    if (hit?.score === undefined) continue;
    const similarity = 1 - hit.score;
    if (similarity >= SIMILARITY_FLOOR) {
      best = Math.max(best, similarity * normalizedSong.length * weight);
    }
  }
  return best;
}

function rawTracksOf(sources: BiliSource[]): RawTrack[] {
  const raw: RawTrack[] = [];
  sources.forEach((source, sourceIndex) => {
    const { resolve } = source;
    const descriptionCorpus: Corpus = {
      text: `${resolve.title} ${resolve.desc}`,
      weight: TITLE_DESC_WEIGHT,
    };
    const singlePage = resolve.pages.length === 1;
    for (const page of resolve.pages) {
      const part = page.part.trim();
      raw.push({
        bvid: resolve.bvid,
        cid: page.cid,
        page: page.page,
        title: singlePage ? resolve.title || part : part || resolve.title,
        durationSeconds: page.duration || (singlePage ? resolve.duration : 0),
        sourceIndex,
        sourceLabel: source.label,
        sourceUrl: source.url,
        coverPic: resolve.pic,
        // 分P标题自身已足够具体；描述通常罗列整场歌单，混入会按长度压过 part 权重，
        // 造成各分P互相串词。仅当分P标题为空时回退到视频标题+描述。
        corpus: part.length > 0 ? [{ text: part, weight: PART_WEIGHT }] : [descriptionCorpus],
      });
    }
  });
  return raw;
}

interface MatchCandidate {
  entry: SetlistEntry;
  songTitle: string;
  score: number;
}

export function buildQueue(eventId: string, sources: BiliSource[], setlist: SetlistEntry[]): Track[] {
  const scored = rawTracksOf(sources).map((raw) => {
    let best: MatchCandidate | null = null;
    for (const entry of setlist) {
      for (const part of entry.parts) {
        const score = scoreEntry(part.title, raw.corpus);
        if (score > 0 && (best === null || score > best.score)) {
          best = { entry, songTitle: part.title, score };
        }
      }
    }
    return { raw, match: best };
  });

  const winnerByEntry = new Map<string, number>();
  scored.forEach((item, index) => {
    if (item.match === null) return;
    const previous = winnerByEntry.get(item.match.entry.id);
    if (previous === undefined || item.match.score > (scored[previous]?.match?.score ?? 0)) {
      winnerByEntry.set(item.match.entry.id, index);
    }
  });

  const tracks = scored.map((item, index) => {
    let setlistMatch: TrackSetlistMatch | null = null;
    if (item.match !== null) {
      setlistMatch = {
        entryId: item.match.entry.id,
        position: item.match.entry.position,
        songTitle: item.match.songTitle,
        isAlternate: winnerByEntry.get(item.match.entry.id) !== index,
      };
    }
    const { raw } = item;
    return {
      trackKey: trackKeyOf(raw.bvid, raw.cid),
      bvid: raw.bvid,
      cid: raw.cid,
      page: raw.page,
      title: raw.title,
      durationSeconds: raw.durationSeconds,
      eventId,
      sourceIndex: raw.sourceIndex,
      sourceLabel: raw.sourceLabel,
      sourceUrl: raw.sourceUrl,
      coverPic: raw.coverPic,
      setlistMatch,
    } satisfies Track;
  });

  const matched = tracks.filter((t) => t.setlistMatch !== null);
  const unmatched = tracks.filter((t) => t.setlistMatch === null);
  matched.sort(
    (a, b) =>
      (a.setlistMatch?.position ?? 0) - (b.setlistMatch?.position ?? 0) ||
      a.sourceIndex - b.sourceIndex ||
      a.page - b.page,
  );
  unmatched.sort((a, b) => a.sourceIndex - b.sourceIndex || a.page - b.page);
  return [...matched, ...unmatched];
}
