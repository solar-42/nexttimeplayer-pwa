import { useEffect, useState } from "react";
import { Link } from "react-router";
import { EmptyState } from "../components/EmptyState";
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

  if (!ready) return <p className="text-sm text-ink-2">加载中…</p>;

  return (
    <article className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-serif-cn text-2xl font-bold">我的贡献</h1>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleRefresh()}
          className="min-h-11 rounded-full border border-line px-4 text-sm disabled:opacity-50"
        >
          {busy ? "刷新中…" : "刷新状态"}
        </button>
      </header>
      {notice ? (
        <p role="alert" className="text-sm text-accent">
          {notice}
        </p>
      ) : null}
      {rows.length === 0 ? (
        <EmptyState title="还没有贡献记录" hint="在演出详情页提交资料修正或视频补充后会显示在这里" />
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-line bg-surface p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{row.title}</p>
                <span className="shrink-0 rounded bg-line px-1.5 py-0.5 text-xs text-ink-2">
                  {STATUS_LABELS[row.status] ?? row.status}
                </span>
              </div>
              <p className="mt-1 space-x-3 text-xs text-ink-2">
                <span>
                  {row.channel === "github" ? "GitHub 署名" : "无账号代提交"} ·{" "}
                  {new Date(row.createdAt).toISOString().slice(0, 10)}
                </span>
                <a href={row.prUrl} target="_blank" rel="noreferrer" className="text-accent">
                  PR #{row.prNumber}
                </a>
                <Link to={`/events/${row.recordId}`} className="text-accent">
                  查看演出
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}
