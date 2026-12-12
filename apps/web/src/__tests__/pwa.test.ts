import { describe, expect, it, vi } from "vitest";
import { setupServiceWorker, type ContainerLike, type RegistrationLike, type ServiceWorkerLike } from "../lib/pwa";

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
  return { worker, install };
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
