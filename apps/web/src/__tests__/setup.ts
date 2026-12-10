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

afterEach(cleanup);
