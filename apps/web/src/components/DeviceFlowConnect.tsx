import { useEffect, useRef, useState } from "react";
import { githubAuth, githubClientId, tokenStorage } from "../lib/contribution/auth";

export interface GithubSession {
  token: string;
  login: string | null;
}

interface DeviceFlowConnectProps {
  online: boolean;
  onSessionChange: (session: GithubSession | null) => void;
}

const PRIMARY_CLASS =
  "min-h-11 rounded-full bg-accent/[0.12] px-4 py-2 text-sm font-medium text-accent-text disabled:opacity-50";
const SECONDARY_CLASS = "min-h-11 rounded-full border border-line px-4 py-2 text-sm";

function errorCode(err: unknown): string | null {
  if (typeof err === "object" && err !== null && "code" in err) {
    const code: unknown = err.code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

function connectErrorMessage(err: unknown): string {
  switch (errorCode(err)) {
    case "expired_token":
      return "授权已过期，请重新连接";
    case "access_denied":
      return "GitHub 授权被拒绝，请重新连接";
    case "invalid_token":
      return "GitHub 令牌已失效，请重新连接";
    default:
      return "连接 GitHub 失败，请检查网络后重试";
  }
}

// Device Flow 连接入口：连接 → 展示设备码并轮询 → 显示身份与断开。
// 未配置 VITE_GITHUB_CLIENT_ID 的自托管构建不渲染任何内容，仍走无账号通道。
export function DeviceFlowConnect({ online, onSessionChange }: DeviceFlowConnectProps) {
  const clientId = githubClientId();
  const [session, setSession] = useState<GithubSession | null>(() => {
    const token = tokenStorage.read();
    return token === null ? null : { token, login: null };
  });
  const [grant, setGrant] = useState<{ userCode: string; verificationUri: string } | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [remember, setRemember] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const rememberRef = useRef(remember);
  rememberRef.current = remember;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (clientId === null || session === null || session.login !== null) return;
    let cancelled = false;
    const token = session.token;
    githubAuth.fetchViewerLogin(token).then(
      (login) => {
        if (!cancelled) {
          setSession((current) => (current === null || current.token !== token ? current : { token, login }));
        }
      },
      () => {
        // 身份拉取失败不阻塞断开；预览时会再次校验令牌
      },
    );
    return () => {
      cancelled = true;
    };
  }, [clientId, session]);

  async function handleConnect() {
    if (clientId === null || connecting) return;
    setError(null);
    setGrant(null);
    setCopied(false);
    setConnecting(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const started = await githubAuth.startDeviceFlow(clientId);
      if (controller.signal.aborted) return;
      setGrant({ userCode: started.user_code, verificationUri: started.verification_uri });
      const token = await githubAuth.pollDeviceToken({
        clientId,
        deviceCode: started.device_code,
        intervalSeconds: started.interval,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const login = await githubAuth.fetchViewerLogin(token);
      if (controller.signal.aborted) return;
      tokenStorage.save(token, rememberRef.current);
      const next: GithubSession = { token, login };
      setSession(next);
      setGrant(null);
      setConnecting(false);
      onSessionChange(next);
    } catch (err) {
      if (controller.signal.aborted) return;
      setConnecting(false);
      setGrant(null);
      setError(connectErrorMessage(err));
    }
  }

  async function handleCopy() {
    if (grant === null) return;
    try {
      await navigator.clipboard.writeText(grant.userCode);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  function handleDisconnect() {
    abortRef.current?.abort();
    tokenStorage.clear();
    setSession(null);
    setGrant(null);
    setConnecting(false);
    setCopied(false);
    setError(null);
    onSessionChange(null);
  }

  if (clientId === null) return null;

  return (
    <div className="space-y-2 rounded-lg border border-line p-3 text-sm">
      {session !== null ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>{session.login === null ? "已连接：GitHub 账户" : `已连接：@${session.login}`}</p>
          <button type="button" className={SECONDARY_CLASS} onClick={handleDisconnect}>
            断开
          </button>
        </div>
      ) : grant !== null ? (
        <div className="space-y-2">
          <p className="text-xs text-ink-2">在 GitHub 页面输入以下设备码完成授权，本页会自动等待结果：</p>
          <p className="font-mono text-xl font-bold tracking-[0.2em]">{grant.userCode}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={SECONDARY_CLASS} onClick={() => void handleCopy()}>
              {copied ? "已复制" : "复制代码"}
            </button>
            <a
              className={`${SECONDARY_CLASS} inline-flex items-center text-accent-text`}
              href={grant.verificationUri}
              target="_blank"
              rel="noreferrer"
            >
              打开 GitHub 授权页
            </a>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            记住令牌（保存在本机，存在泄露风险）
          </label>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-ink-2">
            连接 GitHub 后将以你的账户署名提交 PR；令牌仅保存在本机浏览器，可随时断开清除。
          </p>
          <button
            type="button"
            className={PRIMARY_CLASS}
            disabled={!online || connecting}
            onClick={() => void handleConnect()}
          >
            {connecting ? "正在连接…" : "连接 GitHub"}
          </button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
