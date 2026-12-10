import { base64ToBytes } from "@nexttimeplayer/shared";
import type { ApiEnv } from "./env";

export const FDDM_OWNER = "solar-42";
export const FDDM_REPO = "fddm";
export const FDDM_BASE_BRANCH = "main";

const GITHUB_API = "https://api.github.com";

export class GhAppError extends Error {
  constructor(
    public readonly code: "app_not_configured" | "upstream_unreachable" | "upstream_rejected",
    message: string,
  ) {
    super(message);
    this.name = "GhAppError";
  }
}

export interface GhAppDeps {
  fetchUpstream?: typeof fetch;
  now?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function utf8ToBase64Url(text: string): string {
  return bytesToBase64Url(new TextEncoder().encode(text));
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  let binary: string;
  try {
    binary = atob(body);
  } catch {
    throw new GhAppError("app_not_configured", "私钥 PEM 无法解码");
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function derLength(length: number): Uint8Array {
  if (length < 0x80) return new Uint8Array([length]);
  const bytes: number[] = [];
  let remaining = length;
  while (remaining > 0) {
    bytes.unshift(remaining & 0xff);
    remaining >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function derWrap(tag: number, content: Uint8Array): Uint8Array {
  const length = derLength(content.length);
  const out = new Uint8Array(1 + length.length + content.length);
  out[0] = tag;
  out.set(length, 1);
  out.set(content, 1 + length.length);
  return out;
}

// AlgorithmIdentifier: rsaEncryption OID + NULL 参数
const RSA_ALGORITHM_IDENTIFIER = new Uint8Array([
  0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00,
]);

// WebCrypto importKey("pkcs8") 不接受 PKCS#1；按 PEM 标签决定是否包裹
export function privateKeyToPkcs8(pem: string): Uint8Array {
  const der = pemToDer(pem);
  const label = pem.match(/-----BEGIN ([A-Z0-9 ]+)-----/)?.[1];
  if (label !== "RSA PRIVATE KEY") return der;
  const version = new Uint8Array([0x02, 0x01, 0x00]);
  const octetString = derWrap(0x04, der);
  return derWrap(0x30, concatBytes(version, RSA_ALGORITHM_IDENTIFIER, octetString));
}

export async function createAppJwt(appId: string, privateKeyPem: string, nowMs: number): Promise<string> {
  const header = utf8ToBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = utf8ToBase64Url(
    JSON.stringify({
      iat: Math.floor(nowMs / 1000) - 60,
      exp: Math.floor(nowMs / 1000) + 540,
      iss: appId,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    privateKeyToPkcs8(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)),
  );
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

interface InstallationTokenCache {
  appId: string;
  token: string;
  expiresAtMs: number;
}

let tokenCache: InstallationTokenCache | null = null;

export function resetGhAppTokenCache(): void {
  tokenCache = null;
}

function githubHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "User-Agent": "NextTimePlayer",
    ...extra,
  };
}

async function fetchGithub(fetchUpstream: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchUpstream(url, init);
  } catch {
    throw new GhAppError("upstream_unreachable", "无法访问 GitHub API");
  }
}

export async function getInstallationToken(env: ApiEnv, deps: GhAppDeps = {}): Promise<string> {
  const appId = env.GITHUB_APP_ID;
  const privateKey = env.GITHUB_APP_PRIVATE_KEY;
  if (appId === undefined || appId === "" || privateKey === undefined || privateKey === "") {
    throw new GhAppError("app_not_configured", "GitHub App 未配置");
  }
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const nowMs = (deps.now ?? Date.now)();
  if (tokenCache !== null && tokenCache.appId === appId && tokenCache.expiresAtMs - nowMs > 5 * 60_000) {
    return tokenCache.token;
  }

  const jwt = await createAppJwt(appId, privateKey, nowMs);
  const installationsRes = await fetchGithub(fetchUpstream, `${GITHUB_API}/app/installations`, {
    headers: githubHeaders(jwt),
  });
  if (installationsRes.status !== 200) {
    throw new GhAppError("upstream_rejected", `安装列表请求失败（HTTP ${installationsRes.status}）`);
  }
  const installations: unknown = await installationsRes.json();
  const firstInstallation = Array.isArray(installations) ? installations[0] : undefined;
  const installationId = isRecord(firstInstallation) ? firstInstallation.id : undefined;
  if (typeof installationId !== "number") {
    throw new GhAppError("upstream_rejected", "未找到 fddm 的 App 安装");
  }

  const tokenRes = await fetchGithub(
    fetchUpstream,
    `${GITHUB_API}/app/installations/${installationId}/access_tokens`,
    { method: "POST", headers: githubHeaders(jwt) },
  );
  if (tokenRes.status !== 201) {
    throw new GhAppError("upstream_rejected", `安装令牌请求失败（HTTP ${tokenRes.status}）`);
  }
  const tokenBody: unknown = await tokenRes.json();
  if (!isRecord(tokenBody) || typeof tokenBody.token !== "string" || typeof tokenBody.expires_at !== "string") {
    throw new GhAppError("upstream_rejected", "安装令牌响应格式无效");
  }
  const expiresAtMs = Date.parse(tokenBody.expires_at);
  if (!Number.isFinite(expiresAtMs)) {
    throw new GhAppError("upstream_rejected", "安装令牌过期时间无效");
  }
  tokenCache = { appId, token: tokenBody.token, expiresAtMs };
  return tokenBody.token;
}

export interface RepoFile {
  sha: string;
  content: string;
}

export async function getRepoFile(token: string, path: string, deps: GhAppDeps = {}): Promise<RepoFile | null> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(
    fetchUpstream,
    `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/contents/${path}?ref=${FDDM_BASE_BRANCH}`,
    { headers: githubHeaders(token) },
  );
  if (res.status === 404) return null;
  if (res.status !== 200) {
    throw new GhAppError("upstream_rejected", `读取 ${path} 失败（HTTP ${res.status}）`);
  }
  const body: unknown = await res.json();
  if (!isRecord(body) || typeof body.sha !== "string" || typeof body.content !== "string") {
    throw new GhAppError("upstream_rejected", `读取 ${path} 响应格式无效`);
  }
  const content = new TextDecoder().decode(base64ToBytes(body.content.replace(/\s+/g, "")));
  return { sha: body.sha, content };
}

export async function getMainHeadSha(token: string, deps: GhAppDeps = {}): Promise<string> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(
    fetchUpstream,
    `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/git/ref/heads/${FDDM_BASE_BRANCH}`,
    { headers: githubHeaders(token) },
  );
  if (res.status !== 200) {
    throw new GhAppError("upstream_rejected", `读取 ${FDDM_BASE_BRANCH} 失败（HTTP ${res.status}）`);
  }
  const body: unknown = await res.json();
  const ref = isRecord(body) ? body.object : undefined;
  const sha = isRecord(ref) ? ref.sha : undefined;
  if (typeof sha !== "string") {
    throw new GhAppError("upstream_rejected", "main ref 响应格式无效");
  }
  return sha;
}

export async function createBranch(
  token: string,
  branch: string,
  fromSha: string,
  deps: GhAppDeps = {},
): Promise<void> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(fetchUpstream, `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/git/refs`, {
    method: "POST",
    headers: githubHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: fromSha }),
  });
  if (res.status !== 201) {
    throw new GhAppError("upstream_rejected", `创建分支失败（HTTP ${res.status}）`);
  }
}

export interface PutRepoFileInput {
  path: string;
  contentBase64: string;
  message: string;
  branch: string;
  sha?: string;
}

export async function putRepoFile(token: string, input: PutRepoFileInput, deps: GhAppDeps = {}): Promise<void> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(fetchUpstream, `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/contents/${input.path}`, {
    method: "PUT",
    headers: githubHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      message: input.message,
      content: input.contentBase64,
      branch: input.branch,
      ...(input.sha === undefined ? {} : { sha: input.sha }),
    }),
  });
  if (res.status !== 200 && res.status !== 201) {
    throw new GhAppError("upstream_rejected", `写入 ${input.path} 失败（HTTP ${res.status}）`);
  }
}

export async function createPullRequest(
  token: string,
  input: { title: string; body: string; head: string },
  deps: GhAppDeps = {},
): Promise<{ number: number; htmlUrl: string }> {
  const fetchUpstream = deps.fetchUpstream ?? fetch;
  const res = await fetchGithub(fetchUpstream, `${GITHUB_API}/repos/${FDDM_OWNER}/${FDDM_REPO}/pulls`, {
    method: "POST",
    headers: githubHeaders(token, { "Content-Type": "application/json" }),
    body: JSON.stringify({ title: input.title, body: input.body, head: input.head, base: FDDM_BASE_BRANCH }),
  });
  if (res.status !== 201) {
    throw new GhAppError("upstream_rejected", `创建 PR 失败（HTTP ${res.status}）`);
  }
  const body: unknown = await res.json();
  if (!isRecord(body) || typeof body.number !== "number" || typeof body.html_url !== "string") {
    throw new GhAppError("upstream_rejected", "创建 PR 响应格式无效");
  }
  return { number: body.number, htmlUrl: body.html_url };
}
