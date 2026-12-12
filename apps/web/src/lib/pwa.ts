export interface ServiceWorkerLike {
  state: ServiceWorkerState;
  postMessage: (message: unknown) => void;
  addEventListener: (type: "statechange", listener: () => void) => void;
}

export interface RegistrationLike {
  waiting: ServiceWorkerLike | null;
  installing: ServiceWorkerLike | null;
  addEventListener: (type: "updatefound", listener: () => void) => void;
}

export interface ContainerLike {
  controller: unknown | null;
  register: (url: string) => Promise<RegistrationLike>;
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
