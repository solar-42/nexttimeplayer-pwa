import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DeviceFlowError, githubAuth, githubClientId, tokenStorage } from "../lib/contribution/auth";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  tokenStorage.clear();
});

describe("githubClientId", () => {
  it("returns the env client id or null", () => {
    expect(githubClientId()).toBeNull();
    vi.stubEnv("VITE_GITHUB_CLIENT_ID", "cid-123");
    expect(githubClientId()).toBe("cid-123");
    vi.stubEnv("VITE_GITHUB_CLIENT_ID", "");
    expect(githubClientId()).toBeNull();
  });
});

describe("githubAuth.startDeviceFlow", () => {
  it("posts client_id and public_repo scope through the worker proxy", async () => {
    const grant = {
      device_code: "dc",
      user_code: "ABCD-1234",
      verification_uri: "https://github.com/login/device",
      expires_in: 900,
      interval: 5,
    };
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(grant));
    vi.stubGlobal("fetch", fetchMock);
    await expect(githubAuth.startDeviceFlow("cid-123")).resolves.toEqual(grant);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/gh/device-code");
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ client_id: "cid-123", scope: "public_repo" });
  });

  it("rejects unexpected payloads", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ device_code: 1 })));
    await expect(githubAuth.startDeviceFlow("cid")).rejects.toMatchObject({ code: "upstream" });
  });
});

describe("githubAuth.pollDeviceToken", () => {
  it("polls through authorization_pending and slow_down with injected sleep", async () => {
    const responses: Array<Record<string, unknown>> = [
      { error: "authorization_pending" },
      { error: "slow_down" },
      { access_token: "ghu_1", token_type: "bearer", scope: "public_repo" },
    ];
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json(responses.shift()));
    vi.stubGlobal("fetch", fetchMock);
    const delays: number[] = [];
    const token = await githubAuth.pollDeviceToken({
      clientId: "cid",
      deviceCode: "dc",
      intervalSeconds: 5,
      sleep: async (ms) => {
        delays.push(ms);
      },
    });
    expect(token).toBe("ghu_1");
    expect(delays).toEqual([5000, 5000, 10000]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sent = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body)) as Record<string, string>;
    expect(sent.grant_type).toBe("urn:ietf:params:oauth:grant-type:device_code");
    expect(sent.device_code).toBe("dc");
  });

  it("throws typed errors for expired and denied grants", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "expired_token" })));
    await expect(
      githubAuth.pollDeviceToken({ clientId: "cid", deviceCode: "dc", intervalSeconds: 5, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: "expired_token" });
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => Response.json({ error: "access_denied" })));
    await expect(
      githubAuth.pollDeviceToken({ clientId: "cid", deviceCode: "dc", intervalSeconds: 5, sleep: async () => {} }),
    ).rejects.toMatchObject({ code: "access_denied" });
  });

  it("stops before the first poll when the signal is already aborted", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ access_token: "ghu_1" }));
    vi.stubGlobal("fetch", fetchMock);
    const controller = new AbortController();
    controller.abort();
    await expect(
      githubAuth.pollDeviceToken({
        clientId: "cid",
        deviceCode: "dc",
        intervalSeconds: 5,
        signal: controller.signal,
        sleep: async () => {},
      }),
    ).rejects.toBeInstanceOf(DeviceFlowError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("githubAuth.fetchViewerLogin", () => {
  it("reads the login with a bearer token", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ login: "octocat" }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(githubAuth.fetchViewerLogin("ghu_1")).resolves.toBe("octocat");
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("https://api.github.com/user");
    expect((init as RequestInit).headers).toMatchObject({ Authorization: "Bearer ghu_1" });
  });

  it("maps 401 to invalid_token", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("no", { status: 401 })));
    await expect(githubAuth.fetchViewerLogin("bad")).rejects.toMatchObject({ code: "invalid_token" });
  });
});

describe("tokenStorage", () => {
  it("defaults to sessionStorage", () => {
    tokenStorage.save("ghu_session", false);
    expect(tokenStorage.read()).toBe("ghu_session");
    expect(sessionStorage.getItem("ntp.github.token")).toBe("ghu_session");
    expect(localStorage.getItem("ntp.github.token.persist")).toBeNull();
  });

  it("persists to localStorage when remembering and moves between stores", () => {
    tokenStorage.save("ghu_persist", true);
    expect(tokenStorage.read()).toBe("ghu_persist");
    expect(localStorage.getItem("ntp.github.token.persist")).toBe("ghu_persist");
    expect(sessionStorage.getItem("ntp.github.token")).toBeNull();
    tokenStorage.save("ghu_session", false);
    expect(localStorage.getItem("ntp.github.token.persist")).toBeNull();
    expect(tokenStorage.read()).toBe("ghu_session");
  });

  it("clears both stores", () => {
    tokenStorage.save("ghu_1", true);
    tokenStorage.clear();
    expect(tokenStorage.read()).toBeNull();
    expect(sessionStorage.getItem("ntp.github.token")).toBeNull();
    expect(localStorage.getItem("ntp.github.token.persist")).toBeNull();
  });
});
