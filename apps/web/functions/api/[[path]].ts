import { createApiApp, type ApiEnv } from "@nexttimeplayer/api";

const app = createApiApp();

// 必须显式传入 executionCtx：Hono 的 c.executionCtx 在缺失时会抛错，
// 导致边缘缓存回填的 waitUntil 静默丢失（响应返回后写入被运行时取消）。
// env 透传 gh 代提交所需的 secrets/KV（§8.8）；PagesFunction 的 env 为 unknown，此处断言为 ApiEnv。
export const onRequest: PagesFunction = (context) =>
  app.fetch(context.request, context.env as ApiEnv, {
    waitUntil: (promise) => context.waitUntil(promise),
    passThroughOnException: () => {},
    props: {},
  });
