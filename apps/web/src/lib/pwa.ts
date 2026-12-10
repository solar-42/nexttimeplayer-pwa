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
  const hadController = container.controller !== null;
  container.addEventListener("controllerchange", () => {
    if (!disposed && hadController) reload();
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
      const target = waiting ?? registration?.waiting ?? null;
      target?.postMessage("SKIP_WAITING");
    },
    dispose: () => {
      disposed = true;
    },
  };
}
