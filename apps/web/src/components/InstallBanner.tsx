import { useInstallPrompt } from "../lib/installPrompt";
import { Banner } from "./ui/Banner";
import { Button } from "./ui/Button";

export function InstallBanner() {
  const { canInstall, install, dismiss } = useInstallPrompt();
  if (!canInstall) return null;
  return (
    <Banner
      actions={
        <>
          <Button variant="filled" size="compact" onClick={() => void install()}>
            安装
          </Button>
          <Button variant="plain" size="compact" onClick={dismiss} aria-label="暂不安装">
            稍后
          </Button>
        </>
      }
    >
      安装到桌面，离线也能听现场录音
    </Banner>
  );
}
