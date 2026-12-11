import {
  buildContribution,
  generateSourceId,
  type ContributionPlan,
  type EventRecord,
} from "@nexttimeplayer/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { githubAuth, tokenStorage } from "../lib/contribution/auth";
import { getUpstreamEventFile } from "../lib/contribution/githubDirect";
import {
  contributionPrBody,
  contributionPrTitle,
  correctionChangeLines,
  type CorrectionChangeLine,
} from "../lib/contribution/prTemplate";
import { findOpenContribution, recordContribution } from "../lib/contribution/store";
import { submitBotContribution } from "../lib/contribution/submitBot";
import { submitSignedContribution } from "../lib/contribution/submitGithub";
import { turnstileSiteKey } from "../lib/contribution/turnstile";
import type { ContributionRow } from "../lib/db";
import { DeviceFlowConnect, type GithubSession } from "./DeviceFlowConnect";
import { DiffView } from "./DiffView";
import { TurnstileWidget } from "./TurnstileWidget";

type Tab = "correction" | "video";

interface PreviewState {
  plan: ContributionPlan;
  before: EventRecord;
  channel: "github" | "bot";
  baselineSha: string | null;
  login: string | null;
  changes: CorrectionChangeLine[];
  link: { label: string; url: string } | null;
}

const INPUT_CLASS = "min-h-11 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm";
const PRIMARY_CLASS =
  "min-h-11 rounded-full bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50";
const UPSTREAM_REPO = "https://github.com/solar-42/fddm";

function editRecordUrl(eventId: string): string {
  return `${UPSTREAM_REPO}/edit/main/data/events/${eventId}.json`;
}

function newRecordTemplate(id: string): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      id,
      kind: "event",
      revision: 1,
      updatedAt: new Date().toISOString(),
      sources: [],
      data: {
        title: "",
        artistIds: [],
        performanceType: "",
        originalType: "",
        status: "unknown",
        time: { date: null },
        location: { mode: "physical", city: null, region: null, venue: null, address: null },
        setlistStatus: "unknown",
        setlist: [],
        links: [],
      },
    },
    null,
    2,
  );
}

function newRecordUrl(id: string): string {
  return `${UPSTREAM_REPO}/new/main?filename=data/events/${id}.json&value=${encodeURIComponent(newRecordTemplate(id))}`;
}

function issueUrl(event: EventRecord): string {
  const title = encodeURIComponent(`资料问题：${event.data.title}`);
  const body = encodeURIComponent(`演出记录 ID：${event.id}\n\n需要修正或补充的内容：\n`);
  return `${UPSTREAM_REPO}/issues/new?title=${title}&body=${body}`;
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-2">
        {label}
      </label>
      {children}
    </div>
  );
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);
  return online;
}

export function ContributionPanel({ event }: { event: EventRecord }) {
  const online = useOnline();
  // 连接状态由 DeviceFlowConnect 通知；初始会话沿用已有令牌（旧版本连接过）
  const [githubSession, setGithubSession] = useState<GithubSession | null>(() => {
    const token = tokenStorage.read();
    return token === null ? null : { token, login: null };
  });
  const [tab, setTab] = useState<Tab>("correction");
  const [title, setTitle] = useState(event.data.title);
  const [date, setDate] = useState(event.data.time.date ?? "");
  const [city, setCity] = useState(event.data.location.city ?? "");
  const [region, setRegion] = useState(event.data.location.region ?? "");
  const [venue, setVenue] = useState(event.data.location.venue ?? "");
  const [address, setAddress] = useState(event.data.location.address ?? "");
  const [statement, setStatement] = useState("");
  const [evidenceUrl, setEvidenceUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [videoLabel, setVideoLabel] = useState("");
  const [attribution, setAttribution] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  // Turnstile token 单次有效且组件无 reset 句柄：失败重试靠 key 变化重挂载换取新挑战
  const [turnstileKey, setTurnstileKey] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [duplicate, setDuplicate] = useState<ContributionRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ prUrl: string; prNumber: number } | null>(null);
  const [newRecordId] = useState(() => generateSourceId());
  const submittingRef = useRef(false);

  function switchTab(next: Tab) {
    setTab(next);
    setPreview(null);
    setConfirmed(false);
    setSuccess(null);
    setError(null);
    setDuplicate(null);
  }

  async function handlePreview() {
    setError(null);
    setSuccess(null);
    setDuplicate(null);
    setConfirmed(false);
    try {
      const token = githubSession?.token ?? null;
      let before = event;
      let baselineSha: string | null = null;
      let login: string | null = null;
      if (token !== null) {
        const upstream = await getUpstreamEventFile(token, event.id);
        if (upstream === null) throw new Error("在线记录不存在，可能已被移除");
        before = upstream.record;
        baselineSha = upstream.sha;
        login = await githubAuth.fetchViewerLogin(token);
      }
      const sourceId = generateSourceId();
      const now = new Date().toISOString();
      let plan: ContributionPlan;
      let link: { label: string; url: string } | null = null;
      if (tab === "correction") {
        plan = buildContribution({
          scenario: "correction",
          before,
          changes: { title, date, city, region, venue, address },
          statement,
          evidenceUrl: evidenceUrl.trim() === "" ? null : evidenceUrl.trim(),
          sourceId,
          now,
        });
      } else {
        link = { label: videoLabel, url: videoUrl };
        plan = buildContribution({ scenario: "video", before, link, statement, sourceId, now });
      }
      const changes = plan.scenario === "correction" ? correctionChangeLines(before, plan.eventRecord) : [];
      setPreview({
        plan,
        before,
        channel: token === null ? "bot" : "github",
        baselineSha,
        login,
        changes,
        link,
      });
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error && err.message !== "" ? err.message : "预览生成失败");
    }
  }

  async function handleSubmit(skipDuplicateCheck = false) {
    if (preview === null || submittingRef.current) return;
    submittingRef.current = true;
    try {
      setError(null);
      if (!skipDuplicateCheck) {
        const open = await findOpenContribution(event.id);
        if (open !== null) {
          setDuplicate(open);
          return;
        }
      }
      setDuplicate(null);
      setBusy(true);
      const titleText = contributionPrTitle(preview.plan.scenario, preview.before.data.title);
      const body = contributionPrBody({
        scenario: preview.plan.scenario,
        changes: preview.changes,
        link: preview.link,
        statement,
        evidenceUrl: evidenceUrl.trim() === "" ? null : evidenceUrl.trim(),
        channel: preview.channel,
        githubLogin: preview.login,
        attribution: preview.channel === "bot" ? attribution : null,
      });
      let result: { prUrl: string; prNumber: number; branch: string };
      if (preview.channel === "github") {
        const token = githubSession?.token ?? null;
        if (token === null || preview.login === null || preview.baselineSha === null) {
          throw new Error("登录状态已失效，请刷新后重试");
        }
        result = await submitSignedContribution({
          token,
          login: preview.login,
          plan: preview.plan,
          baselineSha: preview.baselineSha,
          title: titleText,
          body,
        });
      } else {
        result = await submitBotContribution({
          plan: preview.plan,
          title: titleText,
          body,
          turnstileToken,
          statement,
        });
      }
      await recordContribution({
        recordId: event.id,
        branch: result.branch,
        prUrl: result.prUrl,
        prNumber: result.prNumber,
        channel: preview.channel,
        title: titleText,
        targetRevision: preview.plan.eventRecord.revision,
      });
      setSuccess({ prUrl: result.prUrl, prNumber: result.prNumber });
      setPreview(null);
      setConfirmed(false);
      setTurnstileToken("");
    } catch (err) {
      setError(err instanceof Error && err.message !== "" ? err.message : "提交失败，请稍后再试");
      if (preview.channel === "bot") {
        // 失败后旧 token 已被消费：清空并重挂载 Turnstile，重试时重新领取挑战
        setTurnstileToken("");
        setTurnstileKey((key) => key + 1);
      }
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  const needsTurnstile = preview !== null && preview.channel === "bot" && turnstileSiteKey() !== null;
  const submitDisabled = preview === null || !confirmed || busy || !online || (needsTurnstile && turnstileToken === "");
  const tabButton = (value: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => switchTab(value)}
      className={`min-h-11 rounded-full border px-4 text-sm ${
        tab === value ? "border-accent bg-accent text-white" : "border-line text-ink-2"
      }`}
    >
      {label}
    </button>
  );

  return (
    <section className="space-y-3 rounded-xl border border-line p-4">
      <h2 className="font-serif-cn text-lg font-bold">贡献资料</h2>
      <p className="text-xs text-ink-2">发现资料有误或缺少现场视频？在这里提交修正，审核合并后将同步上线。</p>
      {!online ? <p className="text-sm text-accent">需要联网完成贡献</p> : null}
      <DeviceFlowConnect online={online} onSessionChange={setGithubSession} />
      <div className="flex gap-2" role="tablist">
        {tabButton("correction", "资料纠错")}
        {tabButton("video", "补充视频")}
      </div>
      {tab === "correction" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id="contrib-title" label="演出标题">
            <input id="contrib-title" className={INPUT_CLASS} value={title} disabled={!online} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field id="contrib-date" label="演出日期">
            <input id="contrib-date" className={INPUT_CLASS} value={date} disabled={!online} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field id="contrib-city" label="城市">
            <input id="contrib-city" className={INPUT_CLASS} value={city} disabled={!online} onChange={(e) => setCity(e.target.value)} />
          </Field>
          <Field id="contrib-region" label="地区">
            <input id="contrib-region" className={INPUT_CLASS} value={region} disabled={!online} onChange={(e) => setRegion(e.target.value)} />
          </Field>
          <Field id="contrib-venue" label="场馆">
            <input id="contrib-venue" className={INPUT_CLASS} value={venue} disabled={!online} onChange={(e) => setVenue(e.target.value)} />
          </Field>
          <Field id="contrib-address" label="地址">
            <input id="contrib-address" className={INPUT_CLASS} value={address} disabled={!online} onChange={(e) => setAddress(e.target.value)} />
          </Field>
        </div>
      ) : (
        <div className="grid gap-3">
          <Field id="contrib-video-url" label="视频链接">
            <input id="contrib-video-url" className={INPUT_CLASS} value={videoUrl} disabled={!online} placeholder="https://www.bilibili.com/video/BV…" onChange={(e) => setVideoUrl(e.target.value)} />
          </Field>
          <Field id="contrib-video-label" label="视频标题">
            <input id="contrib-video-label" className={INPUT_CLASS} value={videoLabel} disabled={!online} onChange={(e) => setVideoLabel(e.target.value)} />
          </Field>
        </div>
      )}
      <Field id="contrib-statement" label="修改说明">
        <textarea id="contrib-statement" className={INPUT_CLASS} rows={3} value={statement} disabled={!online} placeholder="来源与依据（至少 10 个字）" onChange={(e) => setStatement(e.target.value)} />
      </Field>
      {tab === "correction" ? (
        <Field id="contrib-evidence" label="佐证链接（可选）">
          <input id="contrib-evidence" className={INPUT_CLASS} value={evidenceUrl} disabled={!online} placeholder="https://…" onChange={(e) => setEvidenceUrl(e.target.value)} />
        </Field>
      ) : null}
      <button type="button" className={PRIMARY_CLASS} disabled={!online || busy} onClick={() => void handlePreview()}>
        预览变更
      </button>
      {error ? (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      ) : null}
      {preview ? (
        <div className="space-y-3">
          <div data-testid="contribution-diff">
            <DiffView scenario={preview.plan.scenario} changes={preview.changes} link={preview.link} />
          </div>
          <p className="text-xs text-ink-2">
            {preview.channel === "github"
              ? `提交通道：GitHub 署名（@${preview.login ?? "unknown"}）`
              : "提交通道：无账号代提交（由维护者机器人代为创建 PR，显示为未验证）"}
          </p>
          {preview.channel === "bot" ? (
            <>
              <Field id="contrib-attribution" label="署名（可选）">
                <input id="contrib-attribution" className={INPUT_CLASS} value={attribution} onChange={(e) => setAttribution(e.target.value)} />
              </Field>
              <TurnstileWidget key={turnstileKey} onToken={setTurnstileToken} />
            </>
          ) : null}
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            我已确认以上内容真实准确
          </label>
          {duplicate ? (
            <div className="space-y-2 rounded-lg border border-accent p-3 text-sm">
              <p>
                该演出已有进行中的贡献{" "}
                <a href={duplicate.prUrl} target="_blank" rel="noreferrer" className="text-accent">
                  PR #{duplicate.prNumber}
                </a>
                ，仍要提交新的吗？
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={PRIMARY_CLASS}
                  onClick={() => {
                    setDuplicate(null);
                    void handleSubmit(true);
                  }}
                >
                  仍然提交
                </button>
                <button type="button" className="min-h-11 rounded-full border border-line px-4 text-sm" onClick={() => setDuplicate(null)}>
                  取消
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className={PRIMARY_CLASS} disabled={submitDisabled} onClick={() => void handleSubmit()}>
              {busy ? "提交中…" : "提交贡献"}
            </button>
          )}
        </div>
      ) : null}
      {success ? (
        <div className="space-y-1 rounded-lg border border-line bg-surface p-3 text-sm">
          <p>提交成功！PR #{success.prNumber} 已创建。</p>
          <p className="space-x-3">
            <a href={success.prUrl} target="_blank" rel="noreferrer" className="text-accent">
              查看 PR
            </a>
            <Link to="/me/contributions" className="text-accent">
              前往「我的贡献」
            </Link>
          </p>
        </div>
      ) : null}
      <div className="space-y-1 border-t border-line pt-3 text-xs text-ink-2">
        <p>也可以直接在 GitHub 上操作：</p>
        <p className="space-x-3">
          <a href={editRecordUrl(event.id)} target="_blank" rel="noreferrer" className="text-accent">
            在 GitHub 编辑本记录
          </a>
          <a href={newRecordUrl(newRecordId)} target="_blank" rel="noreferrer" className="text-accent">
            新建记录
          </a>
          <a href={issueUrl(event)} target="_blank" rel="noreferrer" className="text-accent">
            提交 Issue
          </a>
        </p>
      </div>
    </section>
  );
}
