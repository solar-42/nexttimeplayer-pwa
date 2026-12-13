import "@testing-library/jest-dom/vitest";
import "fake-indexeddb/auto";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { Blob as NodeBlob } from "node:buffer";
import {
  CompressionStream as NodeCompressionStream,
  DecompressionStream as NodeDecompressionStream,
} from "node:stream/web";

// 浏览器与 Workers 原生提供 Blob.stream()、CompressionStream、DecompressionStream；
// jsdom 的 Blob 缺少 stream()，也没有压缩流实现。这里改用 Node 版本，使测试环境与运行时能力对齐。
globalThis.Blob = NodeBlob as unknown as typeof globalThis.Blob;
globalThis.CompressionStream = NodeCompressionStream as unknown as typeof globalThis.CompressionStream;
globalThis.DecompressionStream = NodeDecompressionStream as unknown as typeof globalThis.DecompressionStream;

// Node 24 在全局暴露了一个没有方法的 localStorage 桩，且会屏蔽 jsdom 的真实 Storage；
// 歌词偏好记忆等逻辑依赖可用的 Web Storage，这里补一份内存实现。
if (typeof globalThis.localStorage?.clear !== "function") {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear: () => {
      store.clear();
    },
    getItem: (key) => store.get(key) ?? null,
    key: (index) => [...store.keys()][index] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
  globalThis.localStorage = storage;
}

// jsdom 没有 Cache Storage；SW 缓存逻辑依赖 caches.open/match/put/delete/keys。
// 这里提供一份按名字分桶的内存实现，完整消费响应体后原子提交缓存条目。
class MemoryCache {
  private store = new Map<string, Response>();

  async match(input: string | Request): Promise<Response | undefined> {
    const key = typeof input === "string" ? new URL(input, "https://ntp.test").href : input.url;
    return this.store.get(key)?.clone();
  }

  async put(input: string | Request, response: Response): Promise<void> {
    const key = typeof input === "string" ? new URL(input, "https://ntp.test").href : input.url;
    const body = response.body === null ? null : await response.arrayBuffer();
    this.store.set(key, new Response(body, {
      status: response.status, statusText: response.statusText, headers: response.headers,
    }));
  }

  async delete(input: string | Request): Promise<boolean> {
    const key = typeof input === "string" ? new URL(input, "https://ntp.test").href : input.url;
    return this.store.delete(key);
  }

  async keys(): Promise<string[]> {
    return [...this.store.keys()];
  }
}

class MemoryCacheStorage {
  private cachesByName = new Map<string, MemoryCache>();

  async open(name: string): Promise<MemoryCache> {
    let cache = this.cachesByName.get(name);
    if (!cache) {
      cache = new MemoryCache();
      this.cachesByName.set(name, cache);
    }
    return cache;
  }

  async keys(): Promise<string[]> {
    return [...this.cachesByName.keys()];
  }

  async delete(name: string): Promise<boolean> {
    return this.cachesByName.delete(name);
  }

  async match(input: string | Request): Promise<Response | undefined> {
    for (const cache of this.cachesByName.values()) {
      const hit = await cache.match(input);
      if (hit) return hit;
    }
    return undefined;
  }
}

if (typeof globalThis.caches === "undefined") {
  Object.defineProperty(globalThis, "caches", {
    value: new MemoryCacheStorage(),
    configurable: true,
    writable: true,
  });
}

afterEach(cleanup);
