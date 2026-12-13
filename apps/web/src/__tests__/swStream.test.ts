import { describe, expect, it } from "vitest";
import { serveBlobResponse } from "../sw/stream";

function makeBlob(bytes: number[]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: "audio/mp4" });
}

describe("serveBlobResponse", () => {
  it("serves an exact 206 slice for a single range", async () => {
    const blob = makeBlob([0, 1, 2, 3, 4, 5, 6, 7]);
    const request = new Request("https://offline.local/audio/BV1/222", { headers: { range: "bytes=2-4" } });
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-4/8");
    expect(response.headers.get("content-length")).toBe("3");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([2, 3, 4]));
  });

  it("serves the whole blob without a range header", async () => {
    const blob = makeBlob([0, 1, 2, 3]);
    const request = new Request("https://offline.local/audio/BV1/222");
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([0, 1, 2, 3]));
  });

  it("answers 416 for a range starting beyond the blob", () => {
    const blob = makeBlob([0, 1, 2, 3]);
    const request = new Request("https://offline.local/audio/BV1/222", { headers: { range: "bytes=9-" } });
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe("bytes */4");
  });

  it("falls back to 200 for multi-range headers", async () => {
    const blob = makeBlob([0, 1, 2, 3]);
    const request = new Request("https://offline.local/audio/BV1/222", { headers: { range: "bytes=0-1,3-4" } });
    const response = serveBlobResponse(request, blob);
    expect(response.status).toBe(200);
  });
});
