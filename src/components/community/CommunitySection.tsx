"use client";

/**
 * 实测分区
 * ========
 *
 * 放在工作台右栏，排在「装备准备度」之后、「来源与时效」之前。
 *
 * ── 位置本身就是可信度声明 ──
 *
 * 它**必须**排在有出处的硬情报之后。若提到「准入与许可」上面，
 * 读者会先读到"我 10 月 15 号进去了"、后读到"这条线当前禁止进入"——
 * 顺序反过来，结论就反过来了。
 *
 * ── 这个组件不做任何鉴权判断 ──
 *
 * 拿到的 props 已经过 `buildCommunityView` 过滤。这里只负责渲染，
 * 因为它跑在浏览器里，任何判断在这里都是可以被绕过的。
 */

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  ENTRY_OUTCOME_LABEL,
  VISIBILITY_LABEL,
  type EntryOutcome,
  type Visibility,
} from "@/lib/community/schema";
import type { CommunityDTO, DiffItemDTO, ReportDTO } from "@/lib/community/dto";
// CROWD_LABEL 住在情报层的 schema 里。**不复刻一份到这边** ——
// 人流量标签抄两遍，早晚会出现"卡片说『少』、实测表单说『稀少』"。
// 该模块本来就已经因为 CROWD_LEVELS 进了客户端包，这次导入不增加体积。
import { CROWD_LABEL } from "@/lib/schema";

const ENTRY_ORDER: EntryOutcome[] = [
  "ticketed",
  "permitted",
  "guided",
  "slipped",
  "turned_back",
  "aborted",
];

const VIS_ORDER: Visibility[] = ["public", "circle", "private"];

const CROWD_ORDER = ["none", "few", "moderate", "many", "packed"] as const;

const DIFF_STYLE: Record<DiffItemDTO["kind"], { cls: string; icon: string }> = {
  match: { cls: "text-ok", icon: "✓" },
  mismatch: { cls: "text-warn", icon: "≠" },
  unknown: { cls: "text-ink-faint", icon: "?" },
  conflict: { cls: "text-danger", icon: "⚠" },
};

export function CommunitySection({
  routeId,
  data,
}: {
  routeId: string;
  data: CommunityDTO;
}) {
  const [mode, setMode] = useState<"idle" | "join" | "report">("idle");
  const visible = data.reports.length;
  const hidden = data.hiddenFromViewer;

  /*
    计数文案必须区分三件事，而不是两件。

    「可见 0 条」有两种完全不同的原因：真的没人写过，或者有人写了但你看不到。
    把它们合并成"还没有人留下实测"就是在**假装没有** —— 而这个项目
    最基本的纪律是「未知就写 null，绝不猜」「'未核实'与'没问题'是两件事」。
    （这条是被真浏览器验证抓出来的：七藏沟那条 circle 档的实测，
      未登录时页面显示"还没有人留下实测"。）
  */
  const countText =
    visible > 0
      ? `共 ${visible} 条${hidden > 0 ? ` · 另有 ${hidden} 条不对你可见` : ""}`
      : hidden > 0
        ? `有 ${hidden} 条，但对你不公开`
        : "还没有人留下实测";

  return (
    <section>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide text-ink-faint">
          实测
        </h2>
        <span className="text-[12px] text-ink-faint">{countText}</span>
      </div>

      <div className="rounded-lg border border-line bg-white p-3.5 shadow-[var(--shadow-card)]">
        {/*
          身份区 —— 三态。
          未启用时**不显示任何入口**，只说明原因；这不是错误，是配置。
        */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-[11.5px] text-ink-faint">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-ink-faint/40" />
            <b className="font-medium text-ink-soft">用户实测 · 未经核实</b>
            <span>不是情报，也不进来源列表</span>
          </span>

          {data.enabled ? (
            data.viewer ? (
              <span className="flex items-center gap-2 text-[11.5px] text-ink-faint">
                <span>以「{data.viewer.name}」的身份</span>
                <button
                  type="button"
                  onClick={() => setMode(mode === "report" ? "idle" : "report")}
                  className="rounded-full bg-brand-soft px-2.5 py-1 font-medium text-brand transition hover:bg-brand/15"
                >
                  {mode === "report" ? "收起" : "我也走过"}
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setMode(mode === "join" ? "idle" : "join")}
                className="rounded-full bg-brand-soft px-2.5 py-1 text-[11.5px] font-medium text-brand transition hover:bg-brand/15"
              >
                {mode === "join" ? "收起" : "用邀请码进入 · 我也走过"}
              </button>
            )
          ) : null}
        </div>

        {!data.enabled && (
          <p className="mt-2.5 rounded-md border border-dashed border-line bg-paper px-2.5 py-2 text-[11.5px] leading-relaxed text-ink-faint">
            交流功能未开启。在项目根目录的 <code className="font-mono">.env.local</code> 里加一行{" "}
            <code className="font-mono">HIKEER_INVITE_CODE=你的口令</code> 然后重启服务即可。
            没配口令时写入接口一律关闭 —— <b className="font-medium text-ink-soft">失败关闭</b>，
            而不是默认敞开。
          </p>
        )}

        {data.enabled && mode === "join" && <JoinForm onDone={() => setMode("idle")} />}
        {data.enabled && data.viewer && mode === "report" && (
          <ReportForm routeId={routeId} data={data} onDone={() => setMode("idle")} />
        )}

        {/* 报告列表 */}
        {visible > 0 && (
          <div className="mt-3 space-y-3 border-t border-line-soft pt-3">
            {data.reports.map((r) => (
              <ReportItem
                key={r.id}
                report={r}
                enabled={data.enabled && data.viewer !== null}
                viewerLoggedIn={data.enabled && data.viewer !== null}
              />
            ))}
          </div>
        )}

        {visible === 0 && data.enabled && (
          <p className="mt-2.5 text-[12px] text-ink-faint">
            走过这条线的话，留下一条实测 —— 天数和里程会和库里的数据自动对一遍账。
          </p>
        )}

        {/* 照片可见性说明：这里是这个功能最容易被误解的地方，必须写清楚 */}
        <p className="mt-3 border-t border-line-soft pt-2.5 text-[11px] leading-relaxed text-ink-faint">
          {data.reason}。照片一律<b className="font-medium text-ink-soft">剥离位置信息</b>
          （手机照片默认带 GPS，会把你的精确坐标公开出去）。
        </p>
      </div>
    </section>
  );
}

/* ────────────────────────  身份  ──────────────────────── */

function JoinForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/community/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, inviteCode: code }),
      });
      const body = await res.json();
      if (!res.ok) setErr(body.error ?? "进不去。");
      else {
        onDone();
        router.refresh();
      }
    } catch {
      setErr("网络请求失败。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-2.5 space-y-2 rounded-md bg-paper px-3 py-2.5">
      <div className="flex flex-wrap gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="你的昵称"
          maxLength={24}
          className="min-w-0 flex-1 rounded-md border border-line bg-white px-2.5 py-1.5 text-[12.5px] outline-none focus:border-brand"
        />
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="邀请码"
          className="min-w-0 flex-1 rounded-md border border-line bg-white px-2.5 py-1.5 text-[12.5px] outline-none focus:border-brand"
        />
        <button
          type="submit"
          disabled={busy || !name.trim() || !code.trim()}
          className="rounded-md bg-brand px-3 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-brand/90 disabled:opacity-40"
        >
          {busy ? "…" : "进入"}
        </button>
      </div>
      <p className="text-[11px] text-ink-faint">
        没有密码、没有邮箱、没有找回 —— 一枚邀请码换一个署名，仅此而已。
      </p>
      {err && <p className="text-[11.5px] text-danger">{err}</p>}
    </form>
  );
}

/* ────────────────────────  填写实测  ──────────────────────── */

function ReportForm({
  routeId,
  data,
  onDone,
}: {
  routeId: string;
  data: CommunityDTO;
  onDone: () => void;
}) {
  const router = useRouter();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [outcome, setOutcome] = useState<EntryOutcome>("ticketed");
  const [km, setKm] = useState("");
  const [alt, setAlt] = useState("");
  const [crowd, setCrowd] = useState<string>("");
  const [body, setBody] = useState("");
  const [vis, setVis] = useState<Visibility>(data.reportDefault);
  const [files, setFiles] = useState<FileList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const days =
    start && end && end >= start
      ? Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1
      : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const fd = new FormData();
      fd.set("routeId", routeId);
      fd.set("startDate", start);
      fd.set("endDate", end);
      fd.set("entryOutcome", outcome);
      fd.set("visibility", vis);
      fd.set("body", body);
      if (km) fd.set("distanceActualKm", km);
      if (alt) fd.set("maxAltitudeActualM", alt);
      if (crowd) fd.set("crowdObserved", crowd);
      for (const f of Array.from(files ?? [])) fd.append("photos", f);

      const res = await fetch("/api/community/reports", { method: "POST", body: fd });
      const out = await res.json();
      if (!res.ok) {
        setErr(out.error ?? "没能提交。");
      } else {
        if (out.pendingReview) {
          alert("已提交，但命中了审核规则，先进入待审状态 —— 只有你自己看得见，站长放行后才公开。");
        }
        onDone();
        router.refresh();
      }
    } catch {
      setErr("网络请求失败。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-2.5 space-y-3 rounded-md bg-paper px-3 py-3">
      {/* 日期 —— 用原生 date input，与 TripBar 同一做法 */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="date"
          required
          value={start}
          onChange={(e) => {
            setStart(e.target.value);
            if (!end || e.target.value > end) setEnd(e.target.value);
          }}
          className="rounded-md border border-line bg-white px-2 py-1.5 font-mono text-[12.5px] outline-none focus:border-brand"
        />
        <span className="text-ink-faint">→</span>
        <input
          type="date"
          required
          value={end}
          min={start || undefined}
          onChange={(e) => setEnd(e.target.value)}
          className="rounded-md border border-line bg-white px-2 py-1.5 font-mono text-[12.5px] outline-none focus:border-brand"
        />
        {days !== null && (
          <span className="font-mono text-[12.5px] tabular-nums text-ink-soft">{days} 天</span>
        )}
      </div>
      <p className="-mt-1.5 text-[11px] text-ink-faint">天数由起止日期算出来，不用另填一遍。</p>

      <Field label="实际怎么进去的">
        <div className="flex flex-wrap gap-1.5">
          {ENTRY_ORDER.map((o) => (
            <Chip key={o} on={outcome === o} onClick={() => setOutcome(o)}>
              {ENTRY_OUTCOME_LABEL[o]}
            </Chip>
          ))}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-2">
        <Field label="实测里程 km（可留空）">
          <input
            type="number"
            step="0.1"
            min="0"
            value={km}
            onChange={(e) => setKm(e.target.value)}
            placeholder="如 68"
            className="w-full rounded-md border border-line bg-white px-2 py-1.5 font-mono text-[12.5px] outline-none focus:border-brand"
          />
        </Field>
        <Field label="实测最高点 m（可留空）">
          <input
            type="number"
            min="0"
            value={alt}
            onChange={(e) => setAlt(e.target.value)}
            placeholder="如 5040"
            className="w-full rounded-md border border-line bg-white px-2 py-1.5 font-mono text-[12.5px] outline-none focus:border-brand"
          />
        </Field>
      </div>

      <Field label="人流量（可留空）">
        <div className="flex flex-wrap gap-1.5">
          {CROWD_ORDER.map((c) => (
            <Chip key={c} on={crowd === c} onClick={() => setCrowd(crowd === c ? "" : c)}>
              {CROWD_LABEL[c]}
            </Chip>
          ))}
        </div>
      </Field>

      <Field label="经历">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          rows={4}
          maxLength={4000}
          placeholder="路况、水点、营地、天气、遇到的人…… 具体的细节比抒情有用。"
          className="w-full resize-y rounded-md border border-line bg-white px-2.5 py-2 text-[12.5px] leading-relaxed outline-none focus:border-brand"
        />
      </Field>

      <Field label="照片（自动剥离位置信息，最多 9 张）">
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={(e) => setFiles(e.target.files)}
          className="w-full text-[11.5px] text-ink-faint file:mr-2 file:rounded-md file:border-0 file:bg-brand-soft file:px-2.5 file:py-1 file:text-[11.5px] file:font-medium file:text-brand"
        />
        <p className="mt-1 text-[11px] text-ink-faint">
          iPhone 默认存 HEIC，我们无法可靠剥离它的位置信息，<b className="font-medium text-ink-soft">会直接拒收</b> ——
          请在「设置 → 相机 → 格式」选「兼容性最佳」。
        </p>
      </Field>

      <Field label="谁能看到">
        <div className="flex flex-wrap gap-1.5">
          {VIS_ORDER.filter((v) => v === data.reportCeiling || v === "private" || (v === "circle" && data.reportCeiling === "public")).map(
            (v) => (
              <Chip key={v} on={vis === v} onClick={() => setVis(v)}>
                {VISIBILITY_LABEL[v]}
              </Chip>
            ),
          )}
        </div>
      </Field>

      <div className="flex items-center gap-2">
        <button
          type="submit"
          disabled={busy || !start || !end}
          className="rounded-md bg-brand px-3 py-1.5 text-[12.5px] font-medium text-white transition hover:bg-brand/90 disabled:opacity-40"
        >
          {busy ? "提交中…" : "提交实测"}
        </button>
        <button type="button" onClick={onDone} className="text-[12px] text-ink-faint hover:text-ink-soft">
          取消
        </button>
      </div>
      {err && <p className="text-[11.5px] leading-relaxed text-danger">{err}</p>}
    </form>
  );
}

/* ────────────────────────  展示  ──────────────────────── */

function ReportItem({
  report,
  enabled,
  viewerLoggedIn,
}: {
  report: ReportDTO;
  enabled: boolean;
  viewerLoggedIn: boolean;
}) {
  const [openComments, setOpenComments] = useState(false);
  const notable = report.diffs.filter((d) => d.kind !== "match" && d.kind !== "unknown");
  const known = report.diffs.filter((d) => d.kind === "match");

  return (
    <article
      className={`rounded-md border px-3 py-2.5 ${
        report.hasConflict ? "border-danger/25 bg-danger-soft/40" : "border-line-soft bg-paper"
      }`}
    >
      {/* 头部：日期 · 天数 · 署名 */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-mono text-[12px] tabular-nums text-ink-soft">
          {report.startDate} → {report.endDate.slice(5)}
          <span className="ml-1.5 text-ink-faint">· {report.daysActual} 天</span>
        </span>
        <span className="flex items-center gap-1.5 text-[11px] text-ink-faint">
          {report.pendingReview && (
            <span className="rounded bg-warn-soft px-1.5 py-0.5 text-warn">待审 · 仅你可见</span>
          )}
          {report.visibility !== "public" && (
            <span className="rounded bg-paper px-1.5 py-0.5">
              {VISIBILITY_LABEL[report.visibility]}
            </span>
          )}
          <b className="font-medium text-ink-soft">{report.authorName}</b>
        </span>
      </div>

      {/* 实际准入 —— 单独一行，因为它是这批数据里最要紧的一条 */}
      <p className="mt-1.5 text-[12px] text-ink-soft">
        <span className="text-ink-faint">实际准入：</span>
        {ENTRY_OUTCOME_LABEL[report.entryOutcome]}
      </p>

      {/* 对账 —— 只有不一致的才展开说 */}
      {notable.length > 0 && (
        <ul className="mt-2 space-y-1.5 border-l-2 border-warn/30 pl-2.5">
          {notable.map((d) => (
            <li key={d.key} className="text-[11.5px] leading-relaxed">
              <span className={`${DIFF_STYLE[d.kind].cls} font-medium`}>
                <span aria-hidden>{DIFF_STYLE[d.kind].icon}</span> {d.label}
              </span>
              <span className="ml-1.5 font-mono tabular-nums text-ink-soft">
                {d.actual ?? "未填"}
                {d.intel && <span className="text-ink-faint"> / 库 {d.intel}</span>}
              </span>
              <p className="mt-0.5 text-ink-faint">{renderNote(d.note)}</p>
            </li>
          ))}
        </ul>
      )}

      {report.triggersReview && (
        <p className="mt-2 rounded bg-warn-soft px-2 py-1 text-[11.5px] text-warn">
          这条实测与库里的数据有出入 —— <b className="font-medium">已标记该线待重新核实</b>。
          库里的值不会被自动改写，决定权在复核。
        </p>
      )}

      {report.body && (
        <p className="mt-2 whitespace-pre-line text-[12.5px] leading-relaxed text-ink-soft">
          {report.body}
        </p>
      )}

      {report.photos.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {report.photos.map((p) => (
            // 走鉴权路由，不是静态目录 —— 否则"仅自己可见"就是假的
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={p.id}
              src={`/api/community/photos/${p.id}`}
              alt=""
              loading="lazy"
              className="h-20 w-20 rounded-md border border-line object-cover"
            />
          ))}
        </div>
      )}

      {/*
        有图但看不到时**必须说明**。
        否则受管线路上的访客只看到文字，会以为作者没发图，
        而不是"发了，但你得先有身份"。
      */}
      {report.photosHidden > 0 && (
        <p className="mt-2 rounded-md border border-dashed border-line bg-white px-2 py-1.5 text-[11.5px] text-ink-faint">
          <span aria-hidden>▨ </span>
          另有 {report.photosHidden} 张照片
          {viewerLoggedIn ? "，仅作者本人可见" : "，用邀请码进入后可见"}
          —— 照片的档位总比文字更严一档：一句话的传播力远小于一张带营地的照片。
        </p>
      )}

      {known.length > 0 && (
        <p className="mt-1.5 text-[11px] text-ink-faint">
          与库一致：{known.map((d) => d.label).join("、")}
        </p>
      )}

      {/* 评论 */}
      <div className="mt-2 border-t border-line-soft pt-2">
        <button
          type="button"
          onClick={() => setOpenComments((v) => !v)}
          className="text-[11.5px] text-ink-faint transition hover:text-ink-soft"
        >
          {report.comments.length > 0 ? `${report.comments.length} 条回复` : "回复"}
          <span className="ml-1" aria-hidden>
            {openComments ? "▴" : "▾"}
          </span>
        </button>

        {(openComments || report.comments.length > 0) && (
          <div className="mt-1.5 space-y-1.5">
            {report.comments.map((c) => (
              <p key={c.id} className="text-[12px] leading-relaxed text-ink-soft">
                <b className="font-medium">{c.authorName}</b>
                {c.isMine && <span className="ml-1 text-[10px] text-ink-faint">（你）</span>}
                <span className="ml-1.5">{c.body}</span>
              </p>
            ))}
            {enabled && <CommentForm reportId={report.id} />}
          </div>
        )}
      </div>
    </article>
  );
}

function CommentForm({ reportId }: { reportId: string }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch(`/api/community/reports/${reportId}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const out = await res.json();
      if (!res.ok) setErr(out.error ?? "没能发出。");
      else {
        setBody("");
        router.refresh();
      }
    } catch {
      setErr("网络请求失败。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="pt-0.5">
      <div className="flex gap-1.5">
        <input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={500}
          placeholder="问点什么，或补充你知道的…"
          className="min-w-0 flex-1 rounded-md border border-line bg-white px-2 py-1 text-[12px] outline-none focus:border-brand"
        />
        <button
          type="submit"
          disabled={busy || !body.trim()}
          className="rounded-md bg-brand-soft px-2.5 py-1 text-[11.5px] font-medium text-brand transition hover:bg-brand/15 disabled:opacity-40"
        >
          回复
        </button>
      </div>
      {err && <p className="mt-1 text-[11px] text-danger">{err}</p>}
    </form>
  );
}

/* ────────────────────────  小件  ──────────────────────── */

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition ${
        on ? "bg-brand text-white" : "bg-white text-ink-soft ring-1 ring-line hover:ring-brand/40"
      }`}
    >
      {children}
    </button>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-[11px] tracking-wide text-ink-faint">{label}</div>
      {children}
    </div>
  );
}

/**
 * 对账说明里的 `**强调**` 渲染成粗体。
 *
 * 这些说明由 reconcile.ts 产出，里面刻意保留了 Markdown 式的强调，
 * 因为那段文字是**给复核者读的推理过程**，不是 UI 文案。
 * 与其在那边塞 JSX，不如在这里做一次极小的转换 —— 不引入 Markdown 库。
 */
function renderNote(note: string): React.ReactNode {
  const parts = note.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <b key={i} className="font-medium text-ink-soft">
        {p}
      </b>
    ) : (
      <span key={i}>{p}</span>
    ),
  );
}
