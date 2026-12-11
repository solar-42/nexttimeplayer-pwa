import { useEffect, useState } from "react";

export interface BeforeInstallPromptEventLike extends Event {
  prompt: () => Promise<void>;
}

const DISMISS_KEY = "ntp.install.dismissed";

function isBeforeInstallPromptEvent(value: Event): value is BeforeInstallPromptEventLike {
  // Event 未声明 prompt。直接赋给 { prompt?: unknown } 会触发弱类型检查 TS2559，
  // 这里用 in 运算符收窄（TS 4.9+ 未列属性收窄），避免类型断言。
  if (!("prompt" in value)) return false;
  return typeof value.prompt === "function";
}

export function readInstallDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

function writeInstallDismissed(): void {
  try {
    localStorage.setItem(DISMISS_KEY, "1");
  } catch {
    // 忽略存储失败
  }
}

export function useInstallPrompt(): {
  canInstall: boolean;
  install: () => Promise<void>;
  dismiss: () => void;
} {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEventLike | null>(null);
  const [dismissed, setDismissed] = useState(readInstallDismissed);

  useEffect(() => {
    const onBeforeInstallPrompt = (event: Event) => {
      if (!isBeforeInstallPromptEvent(event)) return;
      event.preventDefault();
      setPromptEvent(event);
    };
    const onInstalled = () => {
      setPromptEvent(null);
      setDismissed(true);
      writeInstallDismissed();
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (promptEvent === null) return;
    await promptEvent.prompt();
    setPromptEvent(null);
  };

  const dismiss = () => {
    setDismissed(true);
    writeInstallDismissed();
  };

  return { canInstall: promptEvent !== null && !dismissed, install, dismiss };
}
