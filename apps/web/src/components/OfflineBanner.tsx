import { useOnline } from "../lib/network";
import { WifiSlash } from "./icons";
import { Banner } from "./ui/Banner";

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <Banner role="status" icon={<WifiSlash size={20} />}>
      离线模式
    </Banner>
  );
}
