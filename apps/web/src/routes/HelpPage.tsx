import type { ReactNode } from "react";
import { PageHeader } from "../components/PageHeader";
import { InsetGroup } from "../components/ui/InsetGroup";
import { SITE_NAME, SITE_URL } from "../lib/site";

function Illustration({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox="0 0 320 150"
      className="mx-auto w-full max-w-sm text-ink-2"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** 手机框 + 分享图标 → 主屏幕图标 */
function PhoneIllustration() {
  return (
    <Illustration label="手机浏览器点分享按钮，添加到主屏幕示意图">
      {/* 手机框 */}
      <rect x="52" y="14" width="72" height="122" rx="12" />
      <line x1="78" y1="26" x2="98" y2="26" />
      {/* 页面内容线条 */}
      <line x1="66" y1="44" x2="110" y2="44" opacity="0.45" />
      <line x1="66" y1="56" x2="98" y2="56" opacity="0.45" />
      {/* 分享图标（方框+向上箭头），高亮 */}
      <g className="text-accent-text" stroke="currentColor">
        <path d="M88 108V84" />
        <path d="M79 92l9-9 9 9" />
        <path d="M74 98v18a4 4 0 0 0 4 4h20a4 4 0 0 0 4-4V98" />
      </g>
      {/* 箭头 */}
      <path d="M140 75h34" />
      <path d="M164 65l10 10-10 10" />
      {/* 主屏幕图标网格 */}
      <g opacity="0.55">
        <rect x="196" y="30" width="26" height="26" rx="7" />
        <rect x="234" y="30" width="26" height="26" rx="7" />
        <rect x="196" y="68" width="26" height="26" rx="7" />
        <rect x="234" y="68" width="26" height="26" rx="7" />
      </g>
      {/* 新增的应用图标，高亮 */}
      <g className="text-accent-text" stroke="currentColor">
        <rect x="196" y="106" width="26" height="26" rx="7" />
        <path d="M206 113v12l9-6z" fill="currentColor" stroke="none" />
      </g>
      <line x1="234" y1="119" x2="260" y2="119" opacity="0.45" />
    </Illustration>
  );
}

/** 微信窗口 + 右上角「…」菜单 → 浏览器打开 */
function WeChatIllustration() {
  return (
    <Illustration label="微信内点右上角菜单，选择在浏览器打开示意图">
      {/* 微信窗口 */}
      <rect x="52" y="14" width="96" height="122" rx="12" />
      <line x1="52" y1="40" x2="148" y2="40" opacity="0.45" />
      <line x1="66" y1="58" x2="120" y2="58" opacity="0.45" />
      <line x1="66" y1="72" x2="108" y2="72" opacity="0.45" />
      {/* 右上角 … 高亮 */}
      <g className="text-accent-text" fill="currentColor" stroke="none">
        <circle cx="118" cy="27" r="2.6" />
        <circle cx="128" cy="27" r="2.6" />
        <circle cx="138" cy="27" r="2.6" />
      </g>
      {/* 箭头 */}
      <path d="M164 75h30" />
      <path d="M184 65l10 10-10 10" />
      {/* 弹出菜单 */}
      <rect x="210" y="34" width="72" height="82" rx="10" />
      <line x1="224" y1="56" x2="268" y2="56" opacity="0.45" />
      <line x1="224" y1="94" x2="256" y2="94" opacity="0.45" />
      {/* 「在浏览器打开」一行高亮 */}
      <g className="text-accent-text" stroke="currentColor">
        <rect x="218" y="64" width="56" height="18" rx="5" />
        <circle cx="246" cy="73" r="5" />
        <path d="M241 73h10M246 68c2.4 3.2 2.4 6.8 0 10M246 68c-2.4 3.2-2.4 6.8 0 10" />
      </g>
    </Illustration>
  );
}

/** 桌面浏览器窗口 + 地址栏安装图标 */
function DesktopIllustration() {
  return (
    <Illustration label="桌面浏览器地址栏点安装图标示意图">
      {/* 浏览器窗口 */}
      <rect x="36" y="22" width="248" height="106" rx="12" />
      <line x1="36" y1="50" x2="284" y2="50" opacity="0.45" />
      <circle cx="52" cy="36" r="3" opacity="0.55" />
      <circle cx="64" cy="36" r="3" opacity="0.55" />
      <circle cx="76" cy="36" r="3" opacity="0.55" />
      {/* 地址栏 */}
      <rect x="92" y="28" width="150" height="16" rx="8" opacity="0.55" />
      <line x1="104" y1="36" x2="176" y2="36" opacity="0.45" />
      {/* 地址栏右侧安装图标（显示器+向下箭头），高亮 */}
      <g className="text-accent-text" stroke="currentColor">
        <rect x="252" y="26" width="22" height="16" rx="3" />
        <path d="M263 29v8" />
        <path d="M259 34l4 4 4-4" />
        <line x1="257" y1="46" x2="269" y2="46" />
      </g>
      {/* 页面内容 */}
      <line x1="56" y1="72" x2="180" y2="72" opacity="0.45" />
      <line x1="56" y1="88" x2="150" y2="88" opacity="0.45" />
      <g className="text-accent-text" stroke="currentColor">
        <rect x="56" y="100" width="26" height="20" rx="6" />
        <path d="M65 105v10l8-5z" fill="currentColor" stroke="none" />
      </g>
      <line x1="94" y1="110" x2="170" y2="110" opacity="0.45" />
    </Illustration>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="list-decimal space-y-1.5 pl-5 text-subhead text-ink">
      {items.map((item, index) => (
        <li key={index}>{item}</li>
      ))}
    </ol>
  );
}

export function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="使用说明" back={{ to: "/settings", label: "设置" }} />

      <InsetGroup title="把应用装到设备上">
        <div className="space-y-2 px-4 py-3 text-subhead text-ink">
          <p>
            {SITE_NAME}（<span className="break-all">{SITE_URL}</span>
            ）是一个 PWA 网页应用：不用去应用商店，添加到主屏幕或安装到桌面后，就能像普通 App
            一样打开，还能离线听已缓存的现场录音。
          </p>
        </div>
      </InsetGroup>

      <InsetGroup title="手机：添加到主屏幕">
        <div className="space-y-4 px-4 py-3">
          <PhoneIllustration />
          <div className="space-y-2">
            <h3 className="text-headline text-ink">iPhone / iPad（Safari）</h3>
            <Steps
              items={[
                <>用 Safari 打开 {SITE_URL}（必须是 Safari，其他浏览器没有这个入口）。</>,
                <>点底部工具栏的「分享」按钮（方框带向上箭头）。</>,
                <>在菜单里下滑，点「添加到主屏幕」。</>,
                <>确认名称后点右上角「添加」，主屏幕上就会出现应用图标。</>,
              ]}
            />
          </div>
          <div className="space-y-2">
            <h3 className="text-headline text-ink">Android（Chrome）</h3>
            <Steps
              items={[
                <>用 Chrome 打开 {SITE_URL}。</>,
                <>点右上角「⋮」菜单。</>,
                <>点「安装应用」（部分机型显示「添加到主屏幕」）。</>,
                <>按提示确认安装，桌面上就会出现应用图标。</>,
              ]}
            />
          </div>
        </div>
      </InsetGroup>

      <InsetGroup title="在微信里打开时">
        <div className="space-y-4 px-4 py-3">
          <WeChatIllustration />
          <p className="text-subhead text-ink">
            微信内置浏览器无法直接安装应用，需要先跳到系统浏览器再添加：
          </p>
          <Steps
            items={[
              <>点右上角「…」。</>,
              <>选择「在浏览器打开」（iPhone 会打开 Safari，Android 打开默认浏览器/Chrome）。</>,
              <>在浏览器里按上面「手机：添加到主屏幕」的步骤操作。</>,
            ]}
          />
        </div>
      </InsetGroup>

      <InsetGroup title="桌面浏览器：安装应用">
        <div className="space-y-4 px-4 py-3">
          <DesktopIllustration />
          <div className="space-y-2">
            <h3 className="text-headline text-ink">Chrome / Edge</h3>
            <Steps
              items={[
                <>打开 {SITE_URL}。</>,
                <>点地址栏右侧的安装图标（显示器带向下箭头）；没看到图标时，打开浏览器菜单选「安装应用」/「将此站点安装为应用」。</>,
                <>点「安装」，之后可从桌面、启动台或开始菜单打开，独立窗口运行。</>,
              ]}
            />
          </div>
          <div className="space-y-2">
            <h3 className="text-headline text-ink">Safari（macOS）</h3>
            <Steps
              items={[
                <>用 Safari 打开 {SITE_URL}。</>,
                <>菜单栏选「文件 → 添加到程序坞」（较新版本 macOS 支持）。</>,
                <>确认名称后点「添加」，程序坞里就会出现应用图标。</>,
              ]}
            />
          </div>
          <p className="text-footnote text-ink-2">
            装好后更新不用重装：打开应用，在「设置 → 应用版本」里检查更新即可。
          </p>
        </div>
      </InsetGroup>
    </div>
  );
}
