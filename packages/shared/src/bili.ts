import { z } from "zod";

export const BVID_RE = /^BV[0-9A-Za-z]{10}$/;

export const biliPageSchema = z.object({
  cid: z.union([z.string(), z.number()]).transform((value) => String(value)),
  page: z.number().int().positive(),
  part: z.string(),
  duration: z.number().nonnegative(),
});
export type BiliPage = z.infer<typeof biliPageSchema>;

export const biliResolveResponseSchema = z.object({
  bvid: z.string().regex(BVID_RE),
  title: z.string(),
  desc: z.string(),
  pic: z.string().default(""),
  duration: z.number().nonnegative(),
  pages: z.array(biliPageSchema).min(1),
});
export type BiliResolveResponse = z.infer<typeof biliResolveResponseSchema>;

export const biliSubtitleTrackSchema = z.object({
  lan: z.string().min(1),
  lanDoc: z.string(),
  url: z.string().url(),
});
export type BiliSubtitleTrack = z.infer<typeof biliSubtitleTrackSchema>;

export const biliSubtitlesResponseSchema = z.object({
  subtitles: z.array(biliSubtitleTrackSchema),
});
export type BiliSubtitlesResponse = z.infer<typeof biliSubtitlesResponseSchema>;

export const biliSubtitleLineSchema = z.object({
  from: z.number().nonnegative(),
  to: z.number().nonnegative(),
  content: z.string(),
});
export type BiliSubtitleLine = z.infer<typeof biliSubtitleLineSchema>;

export const biliSubtitleBodySchema = z.object({
  body: z.array(biliSubtitleLineSchema),
});
export type BiliSubtitleBody = z.infer<typeof biliSubtitleBodySchema>;
