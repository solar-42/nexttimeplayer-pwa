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

afterEach(cleanup);
