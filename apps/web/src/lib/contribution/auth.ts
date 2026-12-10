import { z } from "zod";

const PROXY_TIMEOUT_MS = 10_000;

export class DeviceFlowError extends Error {
  constructor(
    public readonly code: "expired_token" | "access_denied" | "invalid_token" | "aborted" | "upstream",
    message: string,
  ) {
    super(message);
    this.name = "DeviceFlowError";
  }
}

const deviceCodeSchema = z.object({
  device_code: z.string().min(1),
  user_code: z.string().min(1),
  verification_uri: z.string().min(1),
  expires_in: z.number().int().positive(),
  interval: z.number().int().positive(),
});
export type DeviceCodeGrant = z.infer<typeof deviceCodeSchema>;

const deviceTokenResponseSchema = z.object({
  access_token: z.string().optional(),
  token_type: z.string().optional(),
  scope: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

const viewerSchema = z.object({
  login: z.string().min(1),
});

export function githubClientId(): string | null {
  const value: unknown = import.meta.env.VITE_GITHUB_CLIENT_ID;
  return typeof value === "string" && value !== "" ? value : null;
}

export interface PollDeviceTokenOptions {
  clientId: string;
  deviceCode: string;
  intervalSeconds: number;
  signal?: AbortSignal;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function ensureNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) throw new DeviceFlowError("aborted", "已取消授权");
}

export const githubAuth = {
  async startDeviceFlow(clientId: string): Promise<DeviceCodeGrant> {
    const res = await fetch("/api/gh/device-code", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ client_id: clientId, scope: "public_repo" }),
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
    if (!res.ok) throw new DeviceFlowError("upstream", `device-code -> HTTP ${res.status}`);
    const parsed = deviceCodeSchema.safeParse(await res.json());
    if (!parsed.success) throw new DeviceFlowError("upstream", "device-code 响应格式无效");
    return parsed.data;
  },

  async pollDeviceToken(options: PollDeviceTokenOptions): Promise<string> {
    const sleep = options.sleep ?? defaultSleep;
    let intervalMs = options.intervalSeconds * 1000;
    for (;;) {
      ensureNotAborted(options.signal);
      await sleep(intervalMs);
      ensureNotAborted(options.signal);
      const res = await fetch("/api/gh/device-token", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client_id: options.clientId,
          device_code: options.deviceCode,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        }),
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
      });
      if (!res.ok) throw new DeviceFlowError("upstream", `device-token -> HTTP ${res.status}`);
      const parsed = deviceTokenResponseSchema.safeParse(await res.json());
      if (!parsed.success) throw new DeviceFlowError("upstream", "device-token 响应格式无效");
      const payload = parsed.data;
      if (payload.access_token !== undefined && payload.access_token !== "") return payload.access_token;
      if (payload.error === "authorization_pending") continue;
      if (payload.error === "slow_down") {
        intervalMs += 5_000;
        continue;
      }
      if (payload.error === "expired_token") throw new DeviceFlowError("expired_token", "授权码已过期，请重新发起");
      if (payload.error === "access_denied") throw new DeviceFlowError("access_denied", "已拒绝授权");
      throw new DeviceFlowError("upstream", `device-token 失败：${payload.error ?? "unknown"}`);
    }
  },

  async fetchViewerLogin(token: string): Promise<string> {
    const res = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "User-Agent": "NextTimePlayer",
      },
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
    if (res.status === 401) throw new DeviceFlowError("invalid_token", "GitHub 令牌无效或已过期");
    if (!res.ok) throw new DeviceFlowError("upstream", `user -> HTTP ${res.status}`);
    const parsed = viewerSchema.safeParse(await res.json());
    if (!parsed.success) throw new DeviceFlowError("upstream", "user 响应缺少 login");
    return parsed.data.login;
  },
};

const SESSION_KEY = "ntp.github.token";
const PERSIST_KEY = "ntp.github.token.persist";

function safeGet(storage: () => Storage, key: string): string | null {
  try {
    const value = storage().getItem(key);
    return value !== null && value !== "" ? value : null;
  } catch {
    return null;
  }
}

function safeSet(storage: () => Storage, key: string, value: string | null): void {
  try {
    if (value === null) storage().removeItem(key);
    else storage().setItem(key, value);
  } catch {
    // 隐私模式等场景存储不可用时静默降级
  }
}

export const tokenStorage = {
  read(): string | null {
    return safeGet(() => sessionStorage, SESSION_KEY) ?? safeGet(() => localStorage, PERSIST_KEY);
  },
  save(token: string, remember: boolean): void {
    if (remember) {
      safeSet(() => localStorage, PERSIST_KEY, token);
      safeSet(() => sessionStorage, SESSION_KEY, null);
    } else {
      safeSet(() => sessionStorage, SESSION_KEY, token);
      safeSet(() => localStorage, PERSIST_KEY, null);
    }
  },
  clear(): void {
    safeSet(() => sessionStorage, SESSION_KEY, null);
    safeSet(() => localStorage, PERSIST_KEY, null);
  },
};
