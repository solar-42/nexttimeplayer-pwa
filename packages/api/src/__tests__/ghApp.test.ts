import { beforeEach, describe, expect, it } from "vitest";
import type { ApiEnv } from "../env";
import {
  createAppJwt,
  createBranch,
  createPullRequest,
  getInstallationToken,
  getMainHeadSha,
  getRepoFile,
  privateKeyToPkcs8,
  putRepoFile,
  resetGhAppTokenCache,
} from "../ghApp";

// 测试专用 RSA 密钥对（2048 位，openssl 生成，仅用于本仓库测试，禁止在生产使用）
const PKCS1_KEY = `-----BEGIN RSA PRIVATE KEY-----
MIIEogIBAAKCAQEApevjHOhNUwT17wvzpVsmEN5475NQRgnwQfcngqBMpFpFize9
HJc99/IGEyku7xsTB/2tPqmCBdnKWmzgY1bOQfS4gGkxQejbmKaxUwNe2r2U4faB
gbsSVG2sVfnurM1f0Xisip7uAphOdFXJvFbLuY3sqVA5BI2OiiRnyGgSNVZm8BFo
O0YHq+8o7MQF3t4Dx00y579ZtWUVUwoUc7gBiEpSAdjhi2bwFQaX2GvVrn+raPW4
umy37ZBLoVgFKdMLGR/INhM5Sj5vHPUfrjSKQOqbzIH4zLLBEP9qgulsMUO0xN93
V/IkZVjNnqcehlQ1A1nkFHjg+5SEqknSPwy6zwIDAQABAoIBAAIfWpmTXFjrwtqR
ZFYmlf3WbYrKjYQX2SjVdBSkKqmlNYHUDWlfCp/k4WUhlq2F/yPbQ5gUq/e3qb3U
gJpTxfIJG2E4M4Bm7bGe6p66pQPAQvnj1ZtV02hRjPVn5F7ms4tSM2S5JwlYhTHQ
uQHOl5wZOSYI2dtIlTrp+9YfC953BCalB4AjRkV0TJi1wy4Z/kzMYm7+rd/2hR/c
8IAbd9Z/9BQr4+L+Fi9zjpW1jex4J4jw+wJusVUwsLvxA6BMQeB3SWRxVsXYKhW6
2Qampw/paK446qzb/ozIk5yHa3PNwVrZfCT/zINs0HD/MnLzJxenK29fANg4WW8o
VBVqG+ECgYEA1amWapz+DpavlLk4NhYIYAoV1dMmMddYnRNbGFl03v4fabMfQIte
D//eyEA2g85INtYB1Mu90/Bb5SxQY56+skQWqnIEmus1WkmHwmSlZ8f/sm+lJURI
V77KmD6NISJqJJqnB+vhNf5f5iGbhba6w0UlXqnXV/tvLoCucQ1l/pUCgYEAxsyM
8dZ7eNMUj7nUxcRhet3Oe3Jho0nYnxw0zScPorF2EKYaiUWOqKXnPjcrOrJ15C5Z
gCs8SlavrmazaWMqrL9E5wb6Kl413X+Cb96sW3TScg+2HNoVczbiAHzqIUNcxBI3
vIxqbM6a5NoOo93pSs5TxEykxjzs3FAC2/SgztMCgYA/60oafvjqOF4yqe6ND65V
vO6nV1G322qhIyc/c5OpGnEfV/zjfE4ZjzyAv+UPLWkhLojBtmoFu4RiXQ13oAgA
oKn/N7j096SwbAr3NtDc6VIveYL4USMrTOKjBSOHZBpI9RM/JWvskTrzR96U9AOP
Y2I4narUoV2zlb+aBp4auQKBgCzerlFHX8b9nX5zKxsYIAhjV991CaSZXlNLQn+r
eVP3SfaoBwVEtdZK286nFRLChOljrL/JAmqk9jIe7A+1WkRzR1H9uSkm6nF7/izR
zYU28OjdsvUAJCdFE+2YRCAN3DpFAl+EMeEtILjWnsdNpwJDX5TG18oGpk9zn7GV
nVYRAoGActBnCvDiSeAzR9W6tVoi3iAyYAkHePqAadlpAGDexkR8dl5XaQP8J413
5aNpPwHrC+bfMOkA5VZs1PDg35hPqb74/sekpU+Iub6itYops3a7ry1WV2vp1OYH
ejQK4jRJ6sImFUukurdiTgLzw8PHfj1QudueY4rmjnBzbMEYjNA=
-----END RSA PRIVATE KEY-----`;

const PKCS8_KEY = `-----BEGIN PRIVATE KEY-----
MIIEvAIBADANBgkqhkiG9w0BAQEFAASCBKYwggSiAgEAAoIBAQCl6+Mc6E1TBPXv
C/OlWyYQ3njvk1BGCfBB9yeCoEykWkWLN70clz338gYTKS7vGxMH/a0+qYIF2cpa
bOBjVs5B9LiAaTFB6NuYprFTA17avZTh9oGBuxJUbaxV+e6szV/ReKyKnu4CmE50
Vcm8Vsu5jeypUDkEjY6KJGfIaBI1VmbwEWg7Rger7yjsxAXe3gPHTTLnv1m1ZRVT
ChRzuAGISlIB2OGLZvAVBpfYa9Wuf6to9bi6bLftkEuhWAUp0wsZH8g2EzlKPm8c
9R+uNIpA6pvMgfjMssEQ/2qC6WwxQ7TE33dX8iRlWM2epx6GVDUDWeQUeOD7lISq
SdI/DLrPAgMBAAECggEAAh9amZNcWOvC2pFkViaV/dZtisqNhBfZKNV0FKQqqaU1
gdQNaV8Kn+ThZSGWrYX/I9tDmBSr97epvdSAmlPF8gkbYTgzgGbtsZ7qnrqlA8BC
+ePVm1XTaFGM9WfkXuazi1IzZLknCViFMdC5Ac6XnBk5JgjZ20iVOun71h8L3ncE
JqUHgCNGRXRMmLXDLhn+TMxibv6t3/aFH9zwgBt31n/0FCvj4v4WL3OOlbWN7Hgn
iPD7Am6xVTCwu/EDoExB4HdJZHFWxdgqFbrZBqanD+lorjjqrNv+jMiTnIdrc83B
Wtl8JP/Mg2zQcP8ycvMnF6crb18A2DhZbyhUFWob4QKBgQDVqZZqnP4Olq+UuTg2
FghgChXV0yYx11idE1sYWXTe/h9psx9Ai14P/97IQDaDzkg21gHUy73T8FvlLFBj
nr6yRBaqcgSa6zVaSYfCZKVnx/+yb6UlREhXvsqYPo0hImokmqcH6+E1/l/mIZuF
trrDRSVeqddX+28ugK5xDWX+lQKBgQDGzIzx1nt40xSPudTFxGF63c57cmGjSdif
HDTNJw+isXYQphqJRY6opec+Nys6snXkLlmAKzxKVq+uZrNpYyqsv0TnBvoqXjXd
f4Jv3qxbdNJyD7Yc2hVzNuIAfOohQ1zEEje8jGpszprk2g6j3elKzlPETKTGPOzc
UALb9KDO0wKBgD/rShp++Oo4XjKp7o0PrlW87qdXUbfbaqEjJz9zk6kacR9X/ON8
ThmPPIC/5Q8taSEuiMG2agW7hGJdDXegCACgqf83uPT3pLBsCvc20NzpUi95gvhR
IytM4qMFI4dkGkj1Ez8la+yROvNH3pT0A49jYjidqtShXbOVv5oGnhq5AoGALN6u
UUdfxv2dfnMrGxggCGNX33UJpJleU0tCf6t5U/dJ9qgHBUS11krbzqcVEsKE6WOs
v8kCaqT2Mh7sD7VaRHNHUf25KSbqcXv+LNHNhTbw6N2y9QAkJ0UT7ZhEIA3cOkUC
X4Qx4S0guNaex02nAkNflMbXygamT3OfsZWdVhECgYBy0GcK8OJJ4DNH1bq1WiLe
IDJgCQd4+oBp2WkAYN7GRHx2XldpA/wnjXflo2k/AesL5t8w6QDlVmzU8ODfmE+p
vvj+x6SlT4i5vqK1iimzdruvLVZXa+nU5gd6NAriNEnqwiYVS6S6t2JOAvPDw8d+
PVC5255jiuaOcHNswRiM0A==
-----END PRIVATE KEY-----`;

const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEApevjHOhNUwT17wvzpVsm
EN5475NQRgnwQfcngqBMpFpFize9HJc99/IGEyku7xsTB/2tPqmCBdnKWmzgY1bO
QfS4gGkxQejbmKaxUwNe2r2U4faBgbsSVG2sVfnurM1f0Xisip7uAphOdFXJvFbL
uY3sqVA5BI2OiiRnyGgSNVZm8BFoO0YHq+8o7MQF3t4Dx00y579ZtWUVUwoUc7gB
iEpSAdjhi2bwFQaX2GvVrn+raPW4umy37ZBLoVgFKdMLGR/INhM5Sj5vHPUfrjSK
QOqbzIH4zLLBEP9qgulsMUO0xN93V/IkZVjNnqcehlQ1A1nkFHjg+5SEqknSPwy6
zwIDAQAB
-----END PUBLIC KEY-----`;

const APP_ID = "123456";
const NOW = Date.parse("2026-12-11T08:00:00.000Z");
const appEnv: ApiEnv = { GITHUB_APP_ID: APP_ID, GITHUB_APP_PRIVATE_KEY: PKCS1_KEY };

type Route = {
  match: (url: string, init?: RequestInit) => boolean;
  handle: (url: string, init?: RequestInit) => Response;
};

function routedFetch(routes: Route[]): { fetch: typeof fetch; calls: Array<{ url: string; init?: RequestInit }> } {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const route = routes.find((entry) => entry.match(url, init));
    if (!route) return new Response("not found", { status: 404 });
    return route.handle(url, init);
  }) as typeof fetch;
  return { fetch: fn, calls };
}

function pemToDer(pem: string): Uint8Array {
  const body = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(padded + "=".repeat((4 - (padded.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function decodeAndVerifyJwt(jwt: string): Promise<{
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
  valid: boolean;
}> {
  const parts = jwt.split(".");
  expect(parts).toHaveLength(3);
  const headerPart = parts[0] ?? "";
  const payloadPart = parts[1] ?? "";
  const signaturePart = parts[2] ?? "";
  const header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(headerPart))) as Record<string, unknown>;
  const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payloadPart))) as Record<string, unknown>;
  const key = await crypto.subtle.importKey(
    "spki",
    pemToDer(PUBLIC_KEY),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    base64UrlToBytes(signaturePart),
    new TextEncoder().encode(`${headerPart}.${payloadPart}`),
  );
  return { header, payload, valid };
}

describe("createAppJwt", () => {
  it("signs an RS256 JWT that verifies with the fixture public key", async () => {
    const jwt = await createAppJwt(APP_ID, PKCS1_KEY, NOW);
    const { header, payload, valid } = await decodeAndVerifyJwt(jwt);
    expect(valid).toBe(true);
    expect(header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(payload).toEqual({
      iat: Math.floor(NOW / 1000) - 60,
      exp: Math.floor(NOW / 1000) + 540,
      iss: APP_ID,
    });
  });

  it("wraps PKCS#1 into PKCS#8 and passes PKCS#8 through unchanged", async () => {
    const fromPkcs1 = await createAppJwt(APP_ID, PKCS1_KEY, NOW);
    const fromPkcs8 = await createAppJwt(APP_ID, PKCS8_KEY, NOW);
    expect((await decodeAndVerifyJwt(fromPkcs1)).valid).toBe(true);
    expect((await decodeAndVerifyJwt(fromPkcs8)).valid).toBe(true);
    // RSASSA-PKCS1-v1_5 是确定性签名：同一密钥材料两种编码应产出逐字节相同的 JWT
    expect(fromPkcs1).toBe(fromPkcs8);
    expect(privateKeyToPkcs8(PKCS8_KEY)).toEqual(pemToDer(PKCS8_KEY));
  });
});

describe("getInstallationToken", () => {
  beforeEach(() => {
    resetGhAppTokenCache();
  });

  it("exchanges an app JWT for an installation token and caches it", async () => {
    let installationsCalls = 0;
    let tokenCalls = 0;
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url) => url === "https://api.github.com/app/installations",
        handle: () => {
          installationsCalls += 1;
          return Response.json([{ id: 777 }]);
        },
      },
      {
        match: (url) => url === "https://api.github.com/app/installations/777/access_tokens",
        handle: () => {
          tokenCalls += 1;
          return Response.json({ token: "ghs_bot", expires_at: "2026-12-11T09:00:00Z" }, { status: 201 });
        },
      },
    ]);
    const deps = { fetchUpstream: upstream, now: () => NOW };
    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_bot");
    expect(installationsCalls).toBe(1);
    expect(tokenCalls).toBe(1);
    const auth = (calls[0]?.init?.headers as Record<string, string>).Authorization;
    expect(auth?.startsWith("Bearer eyJ")).toBe(true);

    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_bot");
    expect(installationsCalls).toBe(1);
    expect(tokenCalls).toBe(1);
  });

  it("refreshes the token when it enters the 5 minute margin", async () => {
    let clock = NOW;
    let tokenCalls = 0;
    const { fetch: upstream } = routedFetch([
      { match: (url) => url === "https://api.github.com/app/installations", handle: () => Response.json([{ id: 777 }]) },
      {
        match: (url) => url === "https://api.github.com/app/installations/777/access_tokens",
        handle: () => {
          tokenCalls += 1;
          return Response.json({ token: `ghs_${tokenCalls}`, expires_at: "2026-12-11T09:00:00Z" }, { status: 201 });
        },
      },
    ]);
    const deps = { fetchUpstream: upstream, now: () => clock };
    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_1");
    clock = Date.parse("2026-12-11T08:56:00Z");
    expect(await getInstallationToken(appEnv, deps)).toBe("ghs_2");
    expect(tokenCalls).toBe(2);
  });

  it("throws app_not_configured without app credentials", async () => {
    await expect(
      getInstallationToken({}, { fetchUpstream: routedFetch([]).fetch, now: () => NOW }),
    ).rejects.toMatchObject({ code: "app_not_configured" });
  });

  it("maps an unreachable GitHub to upstream_unreachable", async () => {
    const failing = (async () => {
      throw new Error("offline");
    }) as typeof fetch;
    await expect(getInstallationToken(appEnv, { fetchUpstream: failing, now: () => NOW })).rejects.toMatchObject({
      code: "upstream_unreachable",
    });
  });
});

describe("repo helpers", () => {
  it("getRepoFile decodes base64 containing newlines and maps 404 to null", async () => {
    const content = "{\"title\":\"长春\"}";
    const encoded = Buffer.from(content, "utf8").toString("base64");
    const wrapped = `${encoded.slice(0, 8)}\n${encoded.slice(8)}`;
    const { fetch: upstream } = routedFetch([
      {
        match: (url) => url.includes("/contents/data/events/abc.json"),
        handle: () => Response.json({ sha: "eventsha", content: wrapped, encoding: "base64" }),
      },
    ]);
    expect(await getRepoFile("ghs_bot", "data/events/abc.json", { fetchUpstream: upstream })).toEqual({
      sha: "eventsha",
      content,
    });
    expect(await getRepoFile("ghs_bot", "data/events/abc.json", { fetchUpstream: routedFetch([]).fetch })).toBeNull();
  });

  it("writes branches, files and pull requests against solar-42/fddm", async () => {
    const { fetch: upstream, calls } = routedFetch([
      { match: (url) => url.endsWith("/git/ref/heads/main"), handle: () => Response.json({ object: { sha: "headsha" } }) },
      { match: (url) => url.endsWith("/git/refs"), handle: () => Response.json({}, { status: 201 }) },
      {
        match: (url, init) => url.includes("/contents/data/events/abc.json") && init?.method === "PUT",
        handle: () => Response.json({}, { status: 200 }),
      },
      {
        match: (url, init) => url.includes("/contents/data/sources/new.json") && init?.method === "PUT",
        handle: () => Response.json({}, { status: 201 }),
      },
      {
        match: (url) => url.endsWith("/pulls"),
        handle: () => Response.json({ number: 42, html_url: "https://github.com/solar-42/fddm/pull/42" }, { status: 201 }),
      },
    ]);
    expect(await getMainHeadSha("ghs_bot", { fetchUpstream: upstream })).toBe("headsha");
    await createBranch("ghs_bot", "bot/contribute/abc-1", "headsha", { fetchUpstream: upstream });
    await putRepoFile(
      "ghs_bot",
      {
        path: "data/events/abc.json",
        contentBase64: "eyJ9",
        message: "资料修正: t (r1→r2)",
        branch: "bot/contribute/abc-1",
        sha: "eventsha",
      },
      { fetchUpstream: upstream },
    );
    const pr = await createPullRequest(
      "ghs_bot",
      { title: "资料修正：t", body: "正文", head: "bot/contribute/abc-1" },
      { fetchUpstream: upstream },
    );
    expect(pr).toEqual({ number: 42, htmlUrl: "https://github.com/solar-42/fddm/pull/42" });

    const branchCall = calls.find((call) => call.url.endsWith("/git/refs"));
    expect(JSON.parse(String(branchCall?.init?.body))).toEqual({
      ref: "refs/heads/bot/contribute/abc-1",
      sha: "headsha",
    });
    const putCall = calls.find((call) => call.url.includes("/contents/data/events/abc.json"));
    expect(putCall?.url).toBe("https://api.github.com/repos/solar-42/fddm/contents/data/events/abc.json");
    expect(JSON.parse(String(putCall?.init?.body))).toEqual({
      message: "资料修正: t (r1→r2)",
      content: "eyJ9",
      branch: "bot/contribute/abc-1",
      sha: "eventsha",
    });
    const prCall = calls.find((call) => call.url.endsWith("/pulls"));
    expect(JSON.parse(String(prCall?.init?.body))).toEqual({
      title: "资料修正：t",
      body: "正文",
      head: "bot/contribute/abc-1",
      base: "main",
    });
  });

  it("omits sha when creating a brand new file", async () => {
    const { fetch: upstream, calls } = routedFetch([
      {
        match: (url, init) => url.includes("/contents/data/sources/new.json") && init?.method === "PUT",
        handle: () => Response.json({}, { status: 201 }),
      },
    ]);
    await putRepoFile(
      "ghs_bot",
      { path: "data/sources/new.json", contentBase64: "eyJ9", message: "feat: new", branch: "bot/contribute/x-1" },
      { fetchUpstream: upstream },
    );
    const sent = JSON.parse(String(calls[0]?.init?.body)) as Record<string, unknown>;
    expect("sha" in sent).toBe(false);
    expect(sent.branch).toBe("bot/contribute/x-1");
  });
});
