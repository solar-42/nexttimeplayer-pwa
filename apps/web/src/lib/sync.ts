export interface SyncOutcome {
  status: "up-to-date" | "updated" | "error" | "throttled";
  releaseVersion: number | null;
  error?: string;
}

export async function syncNow(_opts: { force?: boolean } = {}): Promise<SyncOutcome> {
  return { status: "throttled", releaseVersion: null };
}
