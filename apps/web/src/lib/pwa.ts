export interface ServiceWorkerLike {
  state: ServiceWorkerState;
  postMessage: (message: unknown) => void;
  addEventListener: (type: "statechange", listener: () => void) => void;
}

export interface RegistrationLike {
  waiting: ServiceWorkerLike | null;
  installing: ServiceWorkerLike | null;
  update?: () => Promise<void>;
  addEventListener: (type: "updatefound", listener: () => void) => void;
}

export interface ContainerLike {
  controller: unknown | null;
  register: (url: string) => Promise<RegistrationLike>;
  getRegistration?: (scope?: string) => Promise<RegistrationLike | null>;
  addEventListener: (type: "controllerchange", listener: () => void) => void;
}

export interface UpdateHandle {
  applyUpdate: () => void;
  dispose: () => void;
}

export interface SetupOptions {
  onUpdateReady: () => void;
  container?: ContainerLike | null;
  reload?: () => void;
  registerUrl?: string;
}

// skipWaiting 后新 SW 未能在时限内接管（消息丢失/激活失败）时兜底刷新，避免横幅卡死
const UPDATE_FALLBACK_MS = 5_000;
// 手动检查时 update() 只负责发起校验，新 worker 下载完成须监听 installing 状态，通常数秒内可知
const UPDATE_CHECK_WAIT_MS = 4_000;

function defaultContainer(): ContainerLike | null {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  return navigator.serviceWorker as unknown as ContainerLike;
}

export function setupServiceWorker(options: SetupOptions): UpdateHandle {
  const container = options.container !== undefined ? options.container : defaultContainer();
  const reload = options.reload ?? (() => window.location.reload());
  const registerUrl = options.registerUrl ?? "/sw.js";
  if (container === null) {
    return { applyUpdate: () => undefined, dispose: () => undefined };
  }
  let registration: RegistrationLike | null = null;
  let waiting: ServiceWorkerLike | null = null;
  let disposed = false;
  let updateRequested = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  const hadController = container.controller !== null;
  const clearFallback = () => {
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };
  const forceReload = () => {
    if (disposed) return;
    clearFallback();
    reload();
  };
  container.addEventListener("controllerchange", () => {
    // 用户主动应用更新时无条件刷新；首次安装（无旧 controller）且未请求更新则保持安静
    if (!disposed && (hadController || updateRequested)) forceReload();
  });
  const watch = (worker: ServiceWorkerLike | null | undefined) => {
    if (!worker) return;
    worker.addEventListener("statechange", () => {
      // controller 已存在说明这是更新而非首次安装；此时新 worker 装好才提示刷新
      if (worker.state === "installed" && container.controller !== null) {
        waiting = worker;
        options.onUpdateReady();
      }
    });
  };
  void container
    .register(registerUrl)
    .then((reg) => {
      if (disposed) return;
      registration = reg;
      if (reg.waiting) {
        waiting = reg.waiting;
        options.onUpdateReady();
      }
      reg.addEventListener("updatefound", () => watch(reg.installing));
    })
    .catch(() => undefined);
  return {
    applyUpdate: () => {
      if (disposed) return;
      updateRequested = true;
      const target = waiting ?? registration?.waiting ?? null;
      // 没有可激活的 waiting worker（可能已在别处激活/失效）：直接刷新拿新版本
      if (target === null) {
        forceReload();
        return;
      }
      target.postMessage("SKIP_WAITING");
      if (fallbackTimer === null) {
        fallbackTimer = setTimeout(forceReload, UPDATE_FALLBACK_MS);
      }
    },
    dispose: () => {
      disposed = true;
      clearFallback();
    },
  };
}

export type AppUpdateState = "latest" | "available" | "unreachable" | "unsupported";

export interface AppUpdateResult {
  state: AppUpdateState;
  waiting: ServiceWorkerLike | null;
}

// 手动检查应用更新（独立安装的 PWA 没有浏览器刷新入口，设置页需要主动触发校验）。
// update() 只发起校验并立即返回；发现新 worker 后还要等它下载完进入 waiting，才能提示重启。
export async function checkForAppUpdate(options?: {
  container?: ContainerLike | null;
  timeoutMs?: number;
}): Promise<AppUpdateResult> {
  const container = options?.container !== undefined ? options.container : defaultContainer();
  if (container === null) return { state: "unsupported", waiting: null };
  const timeoutMs = options?.timeoutMs ?? UPDATE_CHECK_WAIT_MS;
  let registration: RegistrationLike | null = null;
  try {
    registration = (await container.getRegistration?.("/")) ?? null;
    if (registration === null) registration = await container.register("/sw.js");
  } catch {
    return { state: "unsupported", waiting: null };
  }
  const settled = (): AppUpdateResult | null =>
    registration?.waiting !== null && registration?.waiting !== undefined
      ? { state: "available", waiting: registration.waiting }
      : null;
  const preexisting = settled();
  if (preexisting !== null) return preexisting;
  try {
    await registration.update?.();
  } catch {
    return { state: "unreachable", waiting: null };
  }
  const afterUpdate = settled();
  if (afterUpdate !== null) return afterUpdate;
  const installing = registration.installing;
  if (installing === null) return { state: "latest", waiting: null };
  return await new Promise<AppUpdateResult>((resolve) => {
    const finish = (result: AppUpdateResult) => {
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      finish(registration.waiting !== null ? { state: "available", waiting: registration.waiting } : { state: "latest", waiting: null });
    }, timeoutMs);
    installing.addEventListener("statechange", () => {
      if (installing.state === "redundant") {
        finish({ state: "latest", waiting: null });
        return;
      }
      // 首次安装（尚无 controller）进入 installed 只代表离线能力就绪，不是新版本
      if (installing.state === "installed" && container.controller !== null) {
        finish({ state: "available", waiting: installing });
      } else if (installing.state === "installed") {
        finish({ state: "latest", waiting: null });
      }
    });
  });
}

// 激活 waiting worker 并在接管后刷新；消息丢失时兜底强刷，避免用户停在旧版本
export function applyAppUpdate(waiting: ServiceWorkerLike, reload: () => void = () => window.location.reload()): void {
  waiting.postMessage("SKIP_WAITING");
  setTimeout(reload, UPDATE_FALLBACK_MS);
}

export interface HardRefreshOptions {
  container?: ContainerLike | null;
  cacheStorage?: Pick<CacheStorage, "keys" | "delete"> | null;
  reload?: () => void;
}

// 强制刷新：注销 SW 并清掉应用外壳缓存，回到网络拉取最新 index 与资源；
// 音频缓存（audio-v1）与封面缓存（ntp-covers-v1）是用户数据，必须保留。
export async function hardRefreshApp(options: HardRefreshOptions = {}): Promise<void> {
  const container = options.container !== undefined ? options.container : defaultContainer();
  const cacheStorage =
    options.cacheStorage !== undefined ? options.cacheStorage : typeof caches !== "undefined" ? caches : null;
  const reload = options.reload ?? (() => window.location.reload());
  const registrations = (
    container as unknown as { getRegistrations?: () => Promise<Array<{ unregister: () => Promise<boolean> }>> } | null
  )?.getRegistrations;
  try {
    const list = (await registrations?.call(container)) ?? [];
    await Promise.all(list.map((registration) => registration.unregister().catch(() => undefined)));
  } catch {
    // 注销失败不阻塞清缓存与刷新
  }
  try {
    const keys = (await cacheStorage?.keys()) ?? [];
    await Promise.all(
      keys
        .filter((key) => key.startsWith("app-shell-") || key.startsWith("workbox-"))
        .map((key) => cacheStorage?.delete(key).catch(() => undefined)),
    );
  } catch {
    // 缓存清理失败时仍刷新，SW 会在下次启动重新核对
  }
  reload();
}
