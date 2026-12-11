import type { RecordLink } from "@nexttimeplayer/shared";
import { ArrowUpRight } from "./icons";
import { Badge } from "./ui/Badge";

const isBilibili = (url: string) => /bilibili\.com|b23\.tv/.test(url);

export function LinkList({ links }: { links: RecordLink[] }) {
  if (links.length === 0) {
    return <p className="text-subhead text-ink-2">暂无关联视频，欢迎通过下方贡献面板补充。</p>;
  }
  return (
    <ul className="[&>li+li]:hairline-t">
      {links.map((link) => (
        <li key={link.url}>
          <a
            href={link.url}
            target="_blank"
            rel="noreferrer"
            className="flex min-h-11 items-center gap-2 py-2 text-body text-ink hover:bg-fill"
          >
            <Badge tone={isBilibili(link.url) ? "info" : "neutral"}>
              {isBilibili(link.url) ? "B站" : "外链"}
            </Badge>
            <span className="min-w-0 flex-1 truncate">{link.label}</span>
            <ArrowUpRight size={17} className="shrink-0 text-ink-3" />
          </a>
        </li>
      ))}
    </ul>
  );
}
