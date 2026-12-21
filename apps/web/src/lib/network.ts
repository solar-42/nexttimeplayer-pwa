import { useEffect, useState } from "react";

export interface NetworkInformationLike extends Partial<Pick<EventTarget, "addEventListener" | "removeEventListener">> {
  type?: string;
  saveData?: boolean;
}

export function isWifiLike(info: NetworkInformationLike | null | undefined): boolean {
  if (!info) return true;
  if (info.saveData === true) return false;
  if (typeof info.type === "string" && info.type !== "") return info.type === "wifi";
  return true;
}

export function getNetworkInformation(): NetworkInformationLike | null {
  if (typeof navigator === "undefined") return null;
  const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  return connection ?? null;
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}
