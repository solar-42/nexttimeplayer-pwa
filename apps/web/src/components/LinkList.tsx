import type { RecordLink } from "@nexttimeplayer/shared";

const isBilibili = (url: string) => /bilibili\.com|b23\.tv/.test(url);

export function LinkList({ links }: { links: RecordLink[] }) {
  if (links.length === 0) {
    return <p className="text-sm text-ink-2">暂无关联视频，欢迎通过贡献补充（M5 提供入口）。</p>;
  }
  return (
    <ul className="space-y-2">
      {links.map((link) => (
        <li key={link.url}>
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm hover:border-accent"
          >
            <span className="shrink-0 rounded bg-line px-1.5 py-0.5 text-xs text-ink-2">
              {isBilibili(link.url) ? "B站" : "外链"}
            </span>
            <span className="truncate">{link.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
