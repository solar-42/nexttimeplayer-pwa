import { parseRangeHeader } from "./range";

export function serveBlobResponse(request: Request, blob: Blob, sourceHeaders?: HeadersInit): Response {
  const headers = new Headers(sourceHeaders);
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "no-store");
  const range = parseRangeHeader(request.headers.get("range"), blob.size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { "content-range": `bytes */${blob.size}` } });
  }
  if (range === null) {
    return new Response(blob, { status: 200, headers });
  }
  headers.set("content-range", `bytes ${range.start}-${range.end}/${blob.size}`);
  headers.set("content-length", String(range.end - range.start + 1));
  return new Response(blob.slice(range.start, range.end + 1), { status: 206, headers });
}
