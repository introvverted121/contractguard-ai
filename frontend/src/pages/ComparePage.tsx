import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { CompareDiffView } from "../components/CompareDiffView";
import { DISCLAIMER_TEXT } from "../components/Disclaimer";
import {
  AlertTriangleIcon,
  DownloadIcon,
  GitCompareIcon,
  PrinterIcon,
  SparklesIcon,
} from "../components/Icons";
import { guessContractType } from "../components/segment";
import { ApiError, streamCompareAudit } from "../lib/api/client";
import { diffContracts } from "../lib/compare/diff";
import { parseDocx } from "../lib/parse/docx";
import { parsePdf } from "../lib/parse/pdf";
import { redactPair, validateTextLength, type PiiKind } from "../lib/pii/redact";
import { replayCompare, type CompareSampleRecording } from "../lib/replay/compareReplayer";
import { downloadMarkdown, exportCompareMarkdown } from "../lib/report/exportMarkdown";
import { useByok } from "../state/ByokContext";
import { compareReducer, initialCompareState } from "../state/compareReducer";
import type { CompareVerdict, ContractType } from "../types/events";

interface CompareLocationState {
  v1Text?: string;
  v1AlreadyRedacted?: boolean;
  customTerms?: string[];
  enabledKinds?: PiiKind[];
  contractType?: ContractType;
  sourceTitle?: string;
}

const DEFAULT_KINDS: PiiKind[] = [
  "id_card",
  "phone",
  "bank_card",
  "email",
  "wechat",
  "address",
  "party_name",
  "custom",
];

const VERDICT_BANNER: Record<CompareVerdict, { label: string; cls: string }> = {
  new_trap: { label: "发现暗改新坑", cls: "bg-red-600 text-white" },
  risk_persists: { label: "仍有风险残留", cls: "bg-orange-500 text-white" },
  risk_resolved: { label: "风险已化解", cls: "bg-emerald-600 text-white" },
  neutral: { label: "仅中性微调", cls: "bg-slate-700 text-white" },
};

const CONTRACT_OPTIONS: { value: ContractType; label: string }[] = [
  { value: "rental", label: "租房合同" },
  { value: "labor", label: "正式劳动合同" },
  { value: "internship", label: "在校生实习协议" },
];

export function ComparePage() {
  const location = useLocation();
  const routeState = (location.state as CompareLocationState | null) ?? null;
  const { byokConfig, openByok } = useByok();

  const [v1Input, setV1Input] = useState(() => routeState?.v1Text ?? "");
  const [v2Input, setV2Input] = useState("");
  const [contractType, setContractType] = useState<ContractType>(
    () => routeState?.contractType ?? "rental",
  );
  const [typeManual, setTypeManual] = useState(() => Boolean(routeState?.contractType));

  const [piiEnabled, setPiiEnabled] = useState(true);
  const [customTerms, setCustomTerms] = useState<string[]>(() => routeState?.customTerms ?? []);
  const [customInput, setCustomInput] = useState("");
  const [enabledKinds] = useState<Set<PiiKind>>(
    () => new Set(routeState?.enabledKinds ?? DEFAULT_KINDS),
  );

  const [viewMode, setViewMode] = useState<"side" | "inline">("side");
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [selectedChangeIds, setSelectedChangeIds] = useState<Set<string>>(new Set());
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [demoMeta, setDemoMeta] = useState<{
    title: string;
    idByText: Record<string, string>;
  } | null>(null);

  const [compareState, dispatch] = useReducer(compareReducer, initialCompareState);
  const abortRef = useRef<AbortController | null>(null);
  const demoLoadedRef = useRef(false);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // 根据输入内容自动预选合同身份（除非用户或路由已手动锁定）
  useEffect(() => {
    if (typeManual) return;
    const sample = v2Input.trim() || v1Input.trim();
    if (sample.length >= 12) {
      setContractType(guessContractType(sample));
    }
  }, [v1Input, v2Input, typeManual]);

  const pairedRedaction = useMemo(() => {
    if (!piiEnabled) {
      return {
        v1Redacted: v1Input,
        v2Redacted: v2Input,
        v1Hits: [],
        v2Hits: [],
        totalHits: 0,
      };
    }
    return redactPair(v1Input, v2Input, enabledKinds, customTerms);
  }, [piiEnabled, v1Input, v2Input, enabledKinds, customTerms]);

  const diffResult = useMemo(() => {
    if (!pairedRedaction.v1Redacted.trim() && !pairedRedaction.v2Redacted.trim()) {
      return {
        items: [],
        changes: [],
        stats: { modified: 0, added: 0, removed: 0, unchanged: 0 },
      };
    }
    return diffContracts(pairedRedaction.v1Redacted, pairedRedaction.v2Redacted);
  }, [pairedRedaction.v1Redacted, pairedRedaction.v2Redacted]);

  // 每次 Diff 变更列表更新时，默认自动勾选前 12 条（优先改/增条款）
  useEffect(() => {
    const ordered = [
      ...diffResult.changes.filter((c) => c.change_type !== "removed"),
      ...diffResult.changes.filter((c) => c.change_type === "removed"),
    ];
    setSelectedChangeIds(new Set(ordered.slice(0, 12).map((c) => c.change_id)));
  }, [diffResult.changes]);

  const handleLoadFile = async (side: "v1" | "v2", file: File) => {
    setParseNotice(null);
    const lower = file.name.toLowerCase();
    try {
      let text = "";
      if (lower.endsWith(".docx")) {
        text = await parseDocx(file);
      } else if (lower.endsWith(".pdf")) {
        const parsed = await parsePdf(file);
        if (parsed.scannedPages.length > 0 && !parsed.text.trim()) {
          setParseNotice("检测到纯扫描件 PDF，请先到「合同审查」页用视觉模型提取文字后再粘贴对比。");
          return;
        }
        if (parsed.scannedPages.length > 0) {
          setParseNotice(
            `已提取 ${file.name} 中的电子文本；含 ${parsed.scannedPages.length} 页扫描页未自动 OCR。`,
          );
        }
        text = parsed.text;
      } else {
        setParseNotice("对比页本地解析支持 .pdf 或 .docx 文件。");
        return;
      }
      if (side === "v1") setV1Input(text);
      else setV2Input(text);
    } catch (err) {
      setParseNotice(err instanceof Error ? err.message : "本地文件解析失败。");
    }
  };

  const handleToggleSelect = (changeId: string) => {
    setSelectedChangeIds((prev) => {
      const next = new Set(prev);
      if (next.has(changeId)) {
        next.delete(changeId);
      } else if (next.size < 12) {
        next.add(changeId);
      }
      return next;
    });
  };

  const handleStartCompareAudit = async () => {
    if (!byokConfig) {
      openByok();
      return;
    }
    const v2Len = validateTextLength(pairedRedaction.v2Redacted);
    if (!v2Len.ok) {
      dispatch({ type: "fail", message: v2Len.message ?? "V2 合同正文长度不合规。" });
      return;
    }
    const chosenChanges = diffResult.changes.filter((c) => selectedChangeIds.has(c.change_id));
    if (chosenChanges.length === 0) {
      dispatch({ type: "fail", message: "请至少保留 1 条已改动条款进行增量复审。" });
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setDemoMeta(null);
    dispatch({ type: "start" });

    try {
      await streamCompareAudit(
        {
          contract_type: contractType,
          v2_text: pairedRedaction.v2Redacted,
          changes: chosenChanges,
          unchanged_count: diffResult.stats.unchanged,
        },
        byokConfig,
        (ev) => dispatch({ type: "event", event: ev }),
        ac.signal,
      );
    } catch (err) {
      if (ac.signal.aborted) return;
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "增量对比复审连接异常中断。";
      dispatch({ type: "fail", message: msg });
    }
  };

  const handleStartDemoReplay = async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setParseNotice(null);

    try {
      const res = await fetch("/samples/compare_rental_v1_v2.json");
      if (!res.ok) throw new Error(`加载对比演示样例失败（HTTP ${res.status}）`);
      const sample = (await res.json()) as CompareSampleRecording;
      setV1Input(sample.v1_text);
      setV2Input(sample.v2_text);
      setTypeManual(true);
      setContractType(sample.contract_type);
      const idByText: Record<string, string> = {};
      for (const ch of sample.changes) {
        const key = (ch.v2_text || ch.v1_text).replace(/\s+/g, "");
        if (key) idByText[key] = ch.change_id;
      }
      setDemoMeta({ title: sample.title, idByText });
      dispatch({ type: "start" });

      await replayCompare(
        sample,
        (ev) => dispatch({ type: "event", event: ev }),
        { speed: 1.5, maxGapMs: 700, signal: ac.signal },
      );
    } catch (err) {
      if (!ac.signal.aborted) {
        dispatch({
          type: "fail",
          message: err instanceof Error ? err.message : "对比演示回放失败。",
        });
      }
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("demo") === "compare_rental_v1_v2" && !demoLoadedRef.current) {
      demoLoadedRef.current = true;
      void handleStartDemoReplay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  const totalChanged =
    diffResult.stats.modified + diffResult.stats.added + diffResult.stats.removed;
  const tooManyChanges = totalChanged > 12;

  const mappedResults = useMemo(() => {
    if (!demoMeta) return compareState.results;
    const out = { ...compareState.results };
    for (const item of diffResult.items) {
      if (item.change_type === "unchanged" || out[item.change_id]) continue;
      const key = (item.v2_text || item.v1_text).replace(/\s+/g, "");
      const recordedId = demoMeta.idByText[key];
      if (recordedId && compareState.results[recordedId]) {
        out[item.change_id] = compareState.results[recordedId];
      }
    }
    return out;
  }, [demoMeta, compareState.results, diffResult.items]);

  const handleExportCompareMd = () => {
    const md = exportCompareMarkdown({
      contractType,
      summary: compareState.summary,
      unboundFindings: compareState.triage?.unbound_rule_findings ?? [],
      results: mappedResults,
      diffItems: diffResult.items,
    });
    downloadMarkdown(`contractguard-compare-${contractType}.md`, md);
  };

  return (
    <AppShell title="契盾 AI · V1/V2 合同修订防暗坑对比">
      <div className="space-y-5">
        <div className="print-only border-b border-slate-300 pb-3">
          <div className="text-lg font-bold text-slate-900">契盾 AI · 合同修订防暗坑对比报告</div>
          <p className="mt-1 text-xs text-slate-600">{DISCLAIMER_TEXT}</p>
        </div>

        {/* 顶部定位栏与 0-Key 演示入口 */}
        <section className="no-print flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 px-5 py-4 text-white shadow-2xs">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-300">
              <GitCompareIcon className="h-4 w-4" />
              <span>改前 V1 vs 改后 V2 修订防暗坑模式</span>
            </div>
            <h1 className="text-lg font-bold text-white sm:text-xl">
              对方发回修改版合同，先查表面让步下有没有暗改留坑
            </h1>
            <p className="text-xs text-slate-300">
              本地毫秒级条款对齐 + 共享映射 PII 脱敏；AI 仅精审变动条款，跨条款规则全量保真且大幅节省 Token。
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleStartDemoReplay()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-slate-950 shadow-xs transition hover:bg-emerald-400"
          >
            <SparklesIcon className="h-3.5 w-3.5" />
            一键体验 0-Key 防暗坑演示
          </button>
        </section>

        {routeState?.v1Text && (
          <div className="no-print rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900">
            已从审查工作台带入「{routeState.sourceTitle ?? "V1 合同"}」；请在右侧填入或上传对方发回的 V2 修改版。
          </div>
        )}

        {demoMeta && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-xs text-indigo-900">
            <span>
              <strong>0-Key 离线对比演示</strong> — {demoMeta.title}
            </span>
            <button
              type="button"
              onClick={() => {
                abortRef.current?.abort();
                setDemoMeta(null);
                setV1Input("");
                setV2Input("");
                dispatch({ type: "reset" });
              }}
              className="rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-700"
            >
              清空换成我自己的两版合同
            </button>
          </div>
        )}

        {parseNotice && (
          <div className="no-print rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
            {parseNotice}
          </div>
        )}

        {/* 双栏 V1 / V2 输入区 */}
        <section className="no-print grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="compare-v1-input" className="text-sm font-semibold text-slate-900">
                V1 改前原版合同
              </label>
              <label className="cursor-pointer rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
                上传 PDF / DOCX
                <input
                  type="file"
                  accept=".pdf,.docx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handleLoadFile("v1", f);
                  }}
                />
              </label>
            </div>
            <textarea
              id="compare-v1-input"
              rows={7}
              value={v1Input}
              onChange={(e) => setV1Input(e.target.value)}
              placeholder="在此粘贴协商前的 V1 合同原文，或从「合同审查」结果页一键带入..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 text-xs leading-relaxed text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-2 flex items-center justify-between gap-2">
              <label htmlFor="compare-v2-input" className="text-sm font-semibold text-slate-900">
                V2 对方改后新版合同
              </label>
              <label className="cursor-pointer rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
                上传 PDF / DOCX
                <input
                  type="file"
                  accept=".pdf,.docx"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void handleLoadFile("v2", f);
                  }}
                />
              </label>
            </div>
            <textarea
              id="compare-v2-input"
              rows={7}
              value={v2Input}
              onChange={(e) => setV2Input(e.target.value)}
              placeholder="在此粘贴对方发回修改后的 V2 合同全文..."
              className="w-full rounded-xl border border-slate-300 bg-slate-50/40 p-3 text-xs leading-relaxed text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none"
            />
          </div>
        </section>

        {/* 本地 Diff 控制条 + 共享 PII 脱敏 + 发起增量复审 */}
        <section className="no-print space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">
                修改 {diffResult.stats.modified}
              </span>
              <span className="rounded-md bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">
                新增 {diffResult.stats.added}
              </span>
              <span className="rounded-md bg-rose-100 px-2 py-0.5 font-semibold text-rose-800">
                删除 {diffResult.stats.removed}
              </span>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-600">
                未改动 {diffResult.stats.unchanged} 条（将跳过精审）
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="合同身份类型"
                value={contractType}
                onChange={(e) => {
                  setTypeManual(true);
                  setContractType(e.target.value as ContractType);
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                {CONTRACT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={onlyChanged}
                  onChange={(e) => setOnlyChanged(e.target.checked)}
                />
                <span>仅看变动</span>
              </label>

              <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("side")}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    viewMode === "side" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                  }`}
                >
                  并排对照
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("inline")}
                  className={`rounded-md px-2.5 py-1 font-medium ${
                    viewMode === "inline" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                  }`}
                >
                  统一行内
                </button>
              </div>

              <button
                type="button"
                disabled={
                  totalChanged === 0 ||
                  selectedChangeIds.size === 0 ||
                  compareState.status === "streaming"
                }
                onClick={() => void handleStartCompareAudit()}
                className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {compareState.status === "streaming"
                  ? "正在增量复审..."
                  : byokConfig
                    ? `仅对 ${selectedChangeIds.size} 条变动执行 AI 防暗坑复审`
                    : "配置 Key 并执行 AI 增量复审"}
              </button>
            </div>
          </div>

          <details className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 font-medium text-slate-700">
              <span>
                双文档共享 PII 脱敏已{piiEnabled ? "开启" : "关闭"}（本地命中{" "}
                {pairedRedaction.totalHits} 处 · 相同手机/地址编号恒定，不产生假 Diff）
              </span>
              <span className="text-[11px] text-blue-700">展开调整脱敏词</span>
            </summary>
            <div className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-2.5">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-800">
                <input
                  type="checkbox"
                  checked={piiEnabled}
                  onChange={(e) => setPiiEnabled(e.target.checked)}
                />
                <span>启用发网前本地共享映射脱敏</span>
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  placeholder="补充自定义打码词"
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = customInput.trim();
                    if (v && !customTerms.includes(v)) {
                      setCustomTerms((prev) => [...prev, v]);
                      setCustomInput("");
                    }
                  }}
                  className="rounded-md bg-slate-800 px-2.5 py-1 text-xs text-white"
                >
                  添加
                </button>
              </div>
              {customTerms.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setCustomTerms((prev) => prev.filter((x) => x !== t))}
                  className="rounded-full bg-white px-2 py-0.5 text-slate-700 ring-1 ring-slate-200 hover:text-red-600"
                >
                  {t} ×
                </button>
              ))}
            </div>
          </details>

          {tooManyChanges && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <span>
                本次变动共 {totalChanged} 条，已超过单次增量复审 12 条上限（当前已选{" "}
                {selectedChangeIds.size}/12 条，可勾选下方关键条款，或直接改用全量合同审查）。
              </span>
              <Link
                to="/"
                className="font-semibold text-blue-700 underline hover:text-blue-800"
              >
                用 V2 改走全量审查 →
              </Link>
            </div>
          )}
        </section>

        {/* 存量未变条款的 V2 法定红线警示 */}
        {compareState.triage && compareState.triage.unbound_rule_findings.length > 0 && (
          <section className="rounded-2xl border border-red-200 bg-red-50/80 p-4 text-xs text-red-950">
            <div className="flex items-center gap-1.5 font-semibold text-red-900">
              <AlertTriangleIcon className="h-4 w-4 text-red-600" />
              <span>
                V2 未改动条款中仍存在 {compareState.triage.unbound_rule_findings.length} 项存量法定红线风险
              </span>
            </div>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {compareState.triage.unbound_rule_findings.map((rf) => (
                <li key={rf.rule_id}>{rf.message}</li>
              ))}
            </ul>
          </section>
        )}

        {/* 防暗坑总览汇总卡 */}
        {(compareState.summary || compareState.failMessage || compareState.errors.length > 0) && (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
            {compareState.summary && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-full px-3 py-0.5 text-xs font-semibold ${
                        VERDICT_BANNER[compareState.summary.overall_verdict].cls
                      }`}
                    >
                      总体结论：{VERDICT_BANNER[compareState.summary.overall_verdict].label}
                    </span>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                      跳过 {compareState.summary.unchanged_count} 条未变 · 节省约{" "}
                      {compareState.summary.estimated_saved_pct}% 精审开销
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-600">
                    <span className="font-medium text-red-700">
                      暗改新坑 {compareState.summary.verdict_counts.new_trap}
                    </span>
                    <span className="font-medium text-orange-700">
                      风险残留 {compareState.summary.verdict_counts.risk_persists}
                    </span>
                    <span className="font-medium text-emerald-700">
                      风险化解 {compareState.summary.verdict_counts.risk_resolved}
                    </span>
                    <span>中性微调 {compareState.summary.verdict_counts.neutral}</span>
                    <span>
                      耗时 {(compareState.summary.latency_ms / 1000).toFixed(1)}s ·{" "}
                      {(
                        compareState.summary.usage.prompt_tokens +
                        compareState.summary.usage.completion_tokens
                      ).toLocaleString()}{" "}
                      Tokens
                    </span>
                  </div>
                </div>
                <div className="no-print flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <PrinterIcon className="h-3.5 w-3.5" />
                    打印 / 存 PDF
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCompareMd}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <DownloadIcon className="h-3.5 w-3.5" />
                    导出对比报告 (.md)
                  </button>
                </div>
              </div>
            )}

            {compareState.failMessage && (
              <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                复审中断：{compareState.failMessage}
              </div>
            )}

            {compareState.errors.length > 0 && (
              <div className="mt-2 space-y-1">
                {compareState.errors.map((e, i) => (
                  <div
                    key={`${e.code}-${i}`}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900"
                  >
                    {e.change_id ? `变动项 ${e.change_id}：` : ""}
                    {e.message}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <CompareDiffView
          items={diffResult.items}
          viewMode={viewMode}
          onlyChanged={onlyChanged}
          selectionEnabled={tooManyChanges}
          selectedIds={selectedChangeIds}
          onToggleSelect={handleToggleSelect}
          results={mappedResults}
        />
      </div>
    </AppShell>
  );
}