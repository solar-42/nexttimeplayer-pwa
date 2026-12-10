import { createApiApp } from "@nexttimeplayer/api";

const app = createApiApp();

export const onRequest: PagesFunction = (context) => app.fetch(context.request);
