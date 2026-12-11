import { useEffect, useRef } from "react";
import { loadTurnstileScript, turnstileSiteKey } from "../lib/contribution/turnstile";

interface TurnstileWidgetProps {
  onToken: (token: string) => void;
}

export function TurnstileWidget({ onToken }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;
  const siteKey = turnstileSiteKey();

  useEffect(() => {
    if (siteKey === null) return;
    let disposed = false;
    let widgetId: string | null = null;
    void loadTurnstileScript()
      .then(() => {
        if (disposed || containerRef.current === null || window.turnstile === undefined) return;
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token) => onTokenRef.current(token),
          "expired-callback": () => onTokenRef.current(""),
          "error-callback": () => onTokenRef.current(""),
        });
      })
      .catch(() => {
        onTokenRef.current("");
      });
    return () => {
      disposed = true;
      if (widgetId !== null && window.turnstile !== undefined) window.turnstile.remove(widgetId);
    };
  }, [siteKey]);

  if (siteKey === null) return null;
  return <div ref={containerRef} data-testid="turnstile-widget" />;
}
