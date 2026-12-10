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
  duration: z.number().nonnegative(),
  pages: z.array(biliPageSchema).min(1),
});
export type BiliResolveResponse = z.infer<typeof biliResolveResponseSchema>;
