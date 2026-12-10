import { createApiApp } from "@nexttimeplayer/api";

const app = createApiApp();

// 必须显式传入 executionCtx：Hono 的 c.executionCtx 在缺失时会抛错，
// 导致边缘缓存回填的 waitUntil 静默丢失（响应返回后写入被运行时取消）。
export const onRequest: PagesFunction = (context) =>
  app.fetch(context.request, {}, {
    waitUntil: (promise) => context.waitUntil(promise),
    passThroughOnException: () => {},
    props: {},
  });
