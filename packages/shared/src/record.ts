import { z } from "zod";

export const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

const httpsUrlSchema = z.string().refine(
  (s) => {
    if (!s.startsWith("https://")) return false;
    try {
      new URL(s);
      return true;
    } catch {
      return false;
    }
  },
  { message: "必须是合法的 https URL" },
);

export const sourceRefSchema = z.object({
  sourceId: uuidSchema,
  locator: z.string().max(2000).nullable(),
  fields: z.array(z.string()).min(1),
});
export type SourceRef = z.infer<typeof sourceRefSchema>;

export const recordLinkSchema = z.object({
  label: z.string().min(1).max(2000),
  url: httpsUrlSchema,
  kind: z.enum(["official", "ticket", "video", "audio", "lyrics", "image", "other"]),
});
export type RecordLink = z.infer<typeof recordLinkSchema>;

export const recordShellSchema = z.object({
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  id: uuidSchema,
  kind: z.enum([
    "artist",
    "source",
    "song",
    "recording",
    "album",
    "event",
    "lyrics",
    "media",
    "tombstone",
  ]),
  revision: z.number().int().positive(),
  updatedAt: z.string().min(1),
  sources: z.array(sourceRefSchema),
  data: z.record(z.string(), z.unknown()),
});
export type PublicRecord = z.infer<typeof recordShellSchema>;

export const setlistPartSchema = z
  .object({
    songId: uuidSchema.nullable().optional(),
    title: z.string(),
    recordingId: uuidSchema.nullable().optional(),
  })
  .passthrough();

export const setlistEntrySchema = z
  .object({
    id: uuidSchema,
    position: z.number().int().positive(),
    section: z.string(),
    parts: z.array(setlistPartSchema).min(1),
    note: z.string().nullable().optional(),
  })
  .passthrough();
export type SetlistEntry = z.infer<typeof setlistEntrySchema>;

export const eventDataSchema = z
  .object({
    title: z.string(),
    artistIds: z.array(uuidSchema),
    performanceType: z.string(),
    originalType: z.string(),
    status: z.string(),
    time: z
      .object({
        date: z.string().nullable(),
        startsAt: z.string().nullable().optional(),
        timeZone: z.string().nullable().optional(),
      })
      .passthrough(),
    location: z
      .object({
        mode: z.string(),
        city: z.string().nullable(),
        region: z.string().nullable(),
        venue: z.string().nullable(),
        address: z.string().nullable(),
      })
      .passthrough(),
    setlistStatus: z.string(),
    setlist: z.array(setlistEntrySchema),
    links: z.array(recordLinkSchema),
  })
  .passthrough();
export type EventData = z.infer<typeof eventDataSchema>;

export const eventRecordSchema = recordShellSchema.extend({
  kind: z.literal("event"),
  data: eventDataSchema,
});
export type EventRecord = z.infer<typeof eventRecordSchema>;
