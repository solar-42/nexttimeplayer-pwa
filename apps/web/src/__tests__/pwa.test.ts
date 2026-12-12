import { describe, expect, it, vi } from "vitest";
import {
  applyAppUpdate,
  checkForAppUpdate,
  hardRefreshApp,
  setupServiceWorker,
  type ContainerLike,
  type RegistrationLike,
  type ServiceWorkerLike,
} from "../lib/pwa";

function makeWorker() {
  const listeners: Array<() => void> = [];
  const worker: ServiceWorkerLike = {
    state: "installing" as ServiceWorkerState,
    postMessage: vi.fn(),
    addEventListener: (_type, listener) => listeners.push(listener),
  };
  const install = () => {
    worker.state = "installed" as ServiceWorkerState;
    listeners.forEach((listener) => listener());
  };
  return { worker, install, listenerCount: () => listeners.length };
}

function makeHarness(preExistingWaiting: ServiceWorkerLike | null = null) {
  const updateFoundListeners: Array<() => void> = [];
  const controllerChangeListeners: Array<() => void> = [];
  const { worker, install } = makeWorker();
  const registration: RegistrationLike = {
    waiting: preExistingWaiting,
    installing: worker,
    addEventListener: (_type, listener) => updateFoundListeners.push(listener),
  };
  const container: ContainerLike = {
    controller: {},
    register: vi.fn(async () => registration),
    addEventListener: (_type, listener) => controllerChangeListeners.push(listener),
  };
  return {
    container,
    worker,
    install,
    updateFoundWatchers: () => updateFoundListeners.length,
    fireUpdateFound: () => updateFoundListeners.forEach((listener) => listener()),
    fireControllerChange: () => controllerChangeListeners.forEach((listener) => listener()),
  };
}

describe("setupServiceWorker", () => {
  it("calls onUpdateReady when an update installs under an existing controller", async () => {
    const harness = makeHarness();
    const onUpdateReady = vi.fn();
    setupServiceWorker({ container: harness.container, onUpdateReady, reload: vi.fn() });
    await vi.waitFor(() => expect(harness.container.register).toHaveBeenCalledWith("/sw.js"));
    await vi.waitFor(() => expect(harness.updateFoundWatchers()).toBe(1));
    harness.fireUpdateFound();
    expect(onUpdateReady).not.toHaveBeenCalled();
    harness.install();
    expect(onUpdateReady).toHaveBeenCalledTimes(1);
  });

  it("posts SKIP_WAITING on applyUpdate and reloads on controllerchange", async () => {
    const harness = makeHarness();
    const reload = vi.fn();
    const handle = setupServiceWorker({ container: harness.container, onUpdateReady: vi.fn(), reload });
    await vi.waitFor(() => expect(harness.updateFoundWatchers()).toBe(1));
    harness.fireUpdateFound();
    harness.install();
    handle.applyUpdate();
    expect(harness.worker.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
    harness.fireControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("is inert without a service worker container", () => {
    const handle = setupServiceWorker({ container: null, onUpdateReady: vi.fn() });
    expect(() => handle.applyUpdate()).not.toThrow();
    expect(() => handle.dispose()).not.toThrow();
  });

  it("reloads immediately when applyUpdate finds no waiting worker", async () => {
    const harness = makeHarness();
    const reload = vi.fn();
    const handle = setupServiceWorker({ container: harness.container, onUpdateReady: vi.fn(), reload });
    await vi.waitFor(() => expect(harness.updateFoundWatchers()).toBe(1));
    handle.applyUpdate();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("reloads on controllerchange after applyUpdate even when the page started uncontrolled", async () => {
    const waitingWorker = makeWorker().worker;
    const harness = makeHarness(waitingWorker);
    (harness.container as { controller: unknown | null }).controller = null;
    const reload = vi.fn();
    const handle = setupServiceWorker({ container: harness.container, onUpdateReady: vi.fn(), reload });
    await vi.waitFor(() => expect(harness.updateFoundWatchers()).toBe(1));
    handle.applyUpdate();
    expect(waitingWorker.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
    expect(reload).not.toHaveBeenCalled();
    harness.fireControllerChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("falls back to reloading when skipWaiting never activates the new worker", async () => {
    vi.useFakeTimers();
    try {
      const harness = makeHarness();
      const reload = vi.fn();
      const handle = setupServiceWorker({ container: harness.container, onUpdateReady: vi.fn(), reload });
      await vi.advanceTimersByTimeAsync(0);
      harness.fireUpdateFound();
      harness.install();
      handle.applyUpdate();
      expect(harness.worker.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
      expect(reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5000);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not reload when the service worker first claims the page", async () => {
    const harness = makeHarness();
    (harness.container as { controller: unknown | null }).controller = null;
    const reload = vi.fn();
    setupServiceWorker({ container: harness.container, onUpdateReady: vi.fn(), reload });
    harness.fireControllerChange();
    expect(reload).not.toHaveBeenCalled();
  });
});

function makeCheckHarness(controller: unknown | null = {}) {
  const { worker, install, listenerCount } = makeWorker();
  const registration: RegistrationLike = {
    waiting: null,
    installing: null,
    addEventListener: vi.fn(),
    update: vi.fn(async () => {
      registration.installing = worker;
    }),
  };
  const container: ContainerLike = {
    controller,
    register: vi.fn(async () => registration),
    getRegistration: vi.fn(async () => registration),
    addEventListener: vi.fn(),
  };
  return { container, registration, worker, install, listenerCount };
}

describe("checkForAppUpdate", () => {
  it("returns unsupported without a service worker container", async () => {
    expect(await checkForAppUpdate({ container: null })).toEqual({ state: "unsupported", waiting: null });
  });

  it("reports an already waiting worker as available without updating", async () => {
    const harness = makeCheckHarness();
    const waitingWorker = makeWorker().worker;
    harness.registration.waiting = waitingWorker;
    const result = await checkForAppUpdate({ container: harness.container });
    expect(result).toEqual({ state: "available", waiting: waitingWorker });
    expect(harness.registration.update).not.toHaveBeenCalled();
  });

  it("detects a newly installed worker after update()", async () => {
    const harness = makeCheckHarness();
    const pending = checkForAppUpdate({ container: harness.container, timeoutMs: 1000 });
    await vi.waitFor(() => expect(harness.listenerCount()).toBe(1));
    harness.install();
    expect(await pending).toEqual({ state: "available", waiting: harness.worker });
  });

  it("reports latest when no update appears before the timeout", async () => {
    const harness = makeCheckHarness();
    expect(await checkForAppUpdate({ container: harness.container, timeoutMs: 20 })).toEqual({
      state: "latest",
      waiting: null,
    });
  });

  it("reports unreachable when update() rejects", async () => {
    const harness = makeCheckHarness();
    vi.mocked(harness.registration.update!).mockRejectedValueOnce(new Error("offline"));
    expect(await checkForAppUpdate({ container: harness.container })).toEqual({
      state: "unreachable",
      waiting: null,
    });
  });

  it("treats the first install without a controller as latest, not an update", async () => {
    const harness = makeCheckHarness(null);
    const pending = checkForAppUpdate({ container: harness.container, timeoutMs: 1000 });
    await vi.waitFor(() => expect(harness.listenerCount()).toBe(1));
    harness.install();
    expect(await pending).toEqual({ state: "latest", waiting: null });
  });
});

describe("applyAppUpdate", () => {
  it("posts SKIP_WAITING and falls back to reloading", async () => {
    vi.useFakeTimers();
    try {
      const { worker } = makeWorker();
      const reload = vi.fn();
      applyAppUpdate(worker, reload);
      expect(worker.postMessage).toHaveBeenCalledWith("SKIP_WAITING");
      expect(reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(5000);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("hardRefreshApp", () => {
  it("unregisters workers, clears shell caches only, and reloads", async () => {
    const unregisterA = vi.fn(async () => true);
    const unregisterB = vi.fn(async () => true);
    const container = {
      controller: {},
      register: vi.fn(),
      addEventListener: vi.fn(),
      getRegistrations: vi.fn(async () => [{ unregister: unregisterA }, { unregister: unregisterB }]),
    } as unknown as ContainerLike;
    const cacheStorage = {
      keys: vi.fn(async () => ["app-shell-abc", "workbox-precache-v2", "audio-v1", "ntp-covers-v1"]),
      delete: vi.fn(async () => true),
    };
    const reload = vi.fn();
    await hardRefreshApp({ container, cacheStorage, reload });
    expect(unregisterA).toHaveBeenCalledTimes(1);
    expect(unregisterB).toHaveBeenCalledTimes(1);
    expect(cacheStorage.delete).toHaveBeenCalledWith("app-shell-abc");
    expect(cacheStorage.delete).toHaveBeenCalledWith("workbox-precache-v2");
    expect(cacheStorage.delete).not.toHaveBeenCalledWith("audio-v1");
    expect(cacheStorage.delete).not.toHaveBeenCalledWith("ntp-covers-v1");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("still reloads when unregistering fails", async () => {
    const container = {
      controller: {},
      register: vi.fn(),
      addEventListener: vi.fn(),
      getRegistrations: vi.fn(async () => {
        throw new Error("denied");
      }),
    } as unknown as ContainerLike;
    const reload = vi.fn();
    await hardRefreshApp({ container, cacheStorage: null, reload });
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
