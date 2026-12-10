export const DATASET_ID = "fddm" as const;
export const RELEASE_OWNER = "solar-42" as const;
export const RELEASE_REPO = "fddm" as const;
export const RELEASE_LATEST_URL = `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest/download/latest.json`;
export const RELEASE_ASSET_BASE = `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/latest/download/`;
export const SYNC_CHECK_INTERVAL_MS = 30 * 60 * 1000;
