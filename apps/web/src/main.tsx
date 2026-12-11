import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { applyTheme, bootstrapTheme, readCachedTheme, watchSystemTheme } from "./lib/theme";
import "./index.css";

bootstrapTheme();
watchSystemTheme(() => {
  if (readCachedTheme() === "system") applyTheme("system");
});

// 离线音频依赖持久化存储；启动即申请，浏览器不支持或被拒时静默降级
void navigator.storage?.persist?.().catch(() => undefined);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
