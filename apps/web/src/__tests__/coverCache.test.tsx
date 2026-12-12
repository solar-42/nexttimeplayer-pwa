import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { coverProxyUrl, useCoverUrl } from "../lib/coverCache";

function stubCaches(store: Map<string, Response>): void {
  vi.stubGlobal("caches", {
    open: vi.fn(async () => ({
      match: async (key: string) => store.get(key),
      put: async (key: string, value: Response) => {
        store.set(key, value);
      },
    })),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useCoverUrl", () => {
  it("returns null without a pic", () => {
    const { result } = renderHook(() => useCoverUrl(""));
    expect(result.current).toBeNull();
  });

  it("fetches the proxy, stores the blob and renders a data url", async () => {
    const store = new Map<string, Response>();
    stubCaches(store);
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL) =>
        new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const pic = "http://i0.hdslb.com/bfs/archive/a.jpg";
    const proxy = coverProxyUrl(pic);
    const { result } = renderHook(() => useCoverUrl(pic));
    await waitFor(() => expect(result.current).toBe("data:image/jpeg;base64,AQID"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(proxy);
    expect(store.has(proxy)).toBe(true);
  });

  it("reuses a cached cover without hitting the network", async () => {
    const pic = "http://i0.hdslb.com/bfs/archive/b.jpg";
    const proxy = coverProxyUrl(pic);
    const store = new Map<string, Response>([
      [proxy, new Response(new Uint8Array([9]), { headers: { "content-type": "image/jpeg" } })],
    ]);
    stubCaches(store);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useCoverUrl(pic));
    await waitFor(() => expect(result.current).toBe("data:image/jpeg;base64,CQ=="));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
