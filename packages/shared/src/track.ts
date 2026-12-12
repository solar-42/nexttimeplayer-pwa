export interface TrackSetlistMatch {
  entryId: string;
  position: number;
  songTitle: string;
  isAlternate: boolean;
}

export interface Track {
  trackKey: string;
  bvid: string;
  cid: string;
  page: number;
  title: string;
  durationSeconds: number;
  eventId: string;
  sourceIndex: number;
  sourceLabel: string;
  sourceUrl: string;
  coverPic?: string;
  setlistMatch: TrackSetlistMatch | null;
}

export const trackKeyOf = (bvid: string, cid: string): string => `${bvid}:${cid}`;
