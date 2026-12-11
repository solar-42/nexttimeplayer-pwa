import { useEffect, useState } from "react";
import { Link } from "react-router";
import { EmptyState } from "../components/EmptyState";
import { PageHeader } from "../components/PageHeader";
import { Badge, type BadgeTone } from "../components/ui/Badge";
import { Button } from "../components/ui/Button";
import { InsetGroup } from "../components/ui/InsetGroup";
import { useCatalogStore } from "../lib/catalogStore";
import {
  listContributions,
  markPublishedContributions,
  refreshContributionStatuses,
} from "../lib/contribution/store";
import type { ContributionRow } from "../lib/db";

const STATUS_LABELS: Record<string, string> = {
  pr_open: "进行中",
  merged: "已合并 · 等待发布",
  published: "已发布",
  closed: "已关闭",
};

const STATUS_TONES: Record<string, BadgeTone> = {
  pr_open: "info",
  merged: "success",
  published: "neutral",
  closed: "danger",
};

export function ContributionsPage() {
  const events = useCatalogStore((s) => s.events);
  const [rows, setRows] = useState<ContributionRow[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const revisions = new Map(events.map((event) => [event.id, event.revision]));
      await markPublishedContributions(revisions);
      const next = await listContributions();
      if (!cancelled) {
        setRows(next);
        setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [events]);

  async function handleRefresh() {
    setBusy(true);
    setNotice(null);
    try {
      const current = await listContributions();
      const result = await refreshContributionStatuses(current);
      const revisions = new Map(useCatalogStore.getState().events.map((event) => [event.id, event.revision]));
      await markPublishedContributions(revisions);
      setRows(await listContributions());
      if (result.failed > 0) setNotice(`有 ${result.failed} 条状态刷新失败，请稍后再试`);
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <p className="text-subhead text-ink-2">加载中…</p>;

  return (
    <article className="space-y-4">
      <PageHeader
        title="我的贡献"
        actions={
          <div className="flex justify-end">
            <Button variant="plain" disabled={busy} onClick={() => void handleRefresh()}>
              {busy ? "刷新中…" : "刷新状态"}
            </Button>
          </div>
        }
      />
      {notice ? (
        <p role="alert" className="px-1 text-footnote text-danger">
          {notice}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="还没有贡献记录" hint="在演出详情页提交资料修正或视频补充后会显示在这里" />
      ) : (
        <InsetGroup>
          {rows.map((row) => (
            <div key={row.id} className="space-y-1 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 truncate text-headline text-ink">{row.title}</p>
                <Badge tone={STATUS_TONES[row.status] ?? "neutral"}>
                  {STATUS_LABELS[row.status] ?? row.status}
                </Badge>
              </div>
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-footnote text-ink-2">
                <span className="tabular">
                  {row.channel === "github" ? "GitHub 署名" : "无账号代提交"} ·{" "}
                  {new Date(row.createdAt).toISOString().slice(0, 10)}
                </span>
                <a href={row.prUrl} target="_blank" rel="noreferrer" className="text-accent-text">
                  PR #{row.prNumber}
                </a>
                <Link to={`/events/${row.recordId}`} className="text-accent-text">
                  查看演出
                </Link>
              </p>
            </div>
          ))}
        </InsetGroup>
      )}
    </article>
  );
}
