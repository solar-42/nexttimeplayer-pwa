import { z } from "zod";

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const fileDescriptorSchema = z.object({
  path: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: sha256Schema,
});
export type FileDescriptor = z.infer<typeof fileDescriptorSchema>;

export const packedFileDescriptorSchema = fileDescriptorSchema.extend({
  uncompressedBytes: z.number().int().nonnegative().optional(),
});
export type PackedFileDescriptor = z.infer<typeof packedFileDescriptorSchema>;

export const deltaDescriptorSchema = z.object({
  fromVersion: z.number().int().positive(),
  fromStateSha256: sha256Schema,
  changedRecordCount: z.number().int().nonnegative(),
  file: packedFileDescriptorSchema,
});
export type DeltaDescriptor = z.infer<typeof deltaDescriptorSchema>;

export const channelSchema = z.object({
  documentType: z.literal("channel"),
  protocolVersion: z.literal(3),
  datasetId: z.literal("fddm"),
  releaseVersion: z.number().int().positive(),
  manifest: fileDescriptorSchema,
});
export type ReleaseChannel = z.infer<typeof channelSchema>;

export const manifestSchema = z
  .object({
    documentType: z.literal("manifest"),
    protocolVersion: z.literal(3),
    recordSchemaVersion: z.union([z.literal(1), z.literal(2)]),
    datasetId: z.literal("fddm"),
    releaseVersion: z.number().int().positive(),
    previousReleaseVersion: z.number().int().positive().nullable(),
    sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
    publishedAt: z.string().min(1),
    summary: z.string(),
    stateSha256: sha256Schema,
    recordCount: z.number().int().nonnegative(),
    activeRecordCount: z.number().int().nonnegative(),
    snapshot: packedFileDescriptorSchema,
    deltas: z.array(deltaDescriptorSchema),
    media: z.object({ fileCount: z.number().int().nonnegative(), totalBytes: z.number().int().nonnegative() }),
  })
  .passthrough();
export type ReleaseManifest = z.infer<typeof manifestSchema>;
