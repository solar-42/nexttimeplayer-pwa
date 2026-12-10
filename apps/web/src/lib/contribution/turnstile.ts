export interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
  theme?: "auto" | "light" | "dark";
}

export interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

export function turnstileSiteKey(): string | null {
  const value: unknown = import.meta.env.VITE_TURNSTILE_SITE_KEY;
  return typeof value === "string" && value !== "" ? value : null;
}

let loader: Promise<void> | null = null;

export function loadTurnstileScript(): Promise<void> {
  if (window.turnstile !== undefined) return Promise.resolve();
  if (loader !== null) return loader;
  loader = new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      loader = null;
      reject(new Error("Turnstile 脚本加载失败"));
    };
    document.head.appendChild(script);
  });
  return loader;
}
