import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ByokDrawer } from "../components/ByokDrawer";
import { ContractView } from "../components/ContractView";
import { Disclaimer } from "../components/Disclaimer";
import { FollowUpDrawer } from "../components/FollowUpDrawer";
import { InputPanel } from "../components/InputPanel";
import { RedactionReview } from "../components/RedactionReview";
import { ResultPanel } from "../components/ResultPanel";
import { SampleGallery } from "../components/SampleGallery";
import { SummaryBar } from "../components/SummaryBar";
import { ApiError, negotiate, streamAudit } from "../lib/api/client";
import { createByokStore, type ByokConfig } from "../lib/byok/store";
import { replay, type SampleRecording } from "../lib/replay/replayer";
import { auditReducer, initialAuditState } from "../state/auditReducer";
import type { ClauseAudit, ContractType } from "../types/events";

type Stage = "input" | "redaction" | "result";

export function WorkspacePage() {
  const store = useMemo(() => createByokStore(), []);
  const [byokConfig, setByokConfig] = useState<ByokConfig | null>(() => store.load());
  const [byokOpen, setByokOpen] = useState(false);

  const [stage, setStage] = useState<Stage>("input");
  const [rawText, setRawText] = useState("");
  const [contractType, setContractType] = useState<ContractType>("rental");
  const [replayMeta, setReplayMeta] = useState<{ title: string } | null>(null);
  const [state, dispatch] = useReducer(auditReducer, initialAuditState);

  const [activeClauseId, setActiveClauseId] = useState<string | null>(null);
  const [flashClauseId, setFlashClauseId] = useState<string | null>(null);
  const [negotiatingClauseId, setNegotiatingClauseId] = useState<string | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<{
    audit: ClauseAudit;
    clauseText: string;
  } | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (flashTimerRef.current) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const triggerLocate = (clauseId: string, scrollTarget: "clause" | "card") => {
    setActiveClauseId(clauseId);
    setFlashClauseId(clauseId);
    if (flashTimerRef.current) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlashClauseId(null);
    }, 1200);

    const domId = scrollTarget === "clause" ? `clause-${clauseId}` : `card-${clauseId}`;
    const el = document.getElementById(domId);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const handleStartAudit = async (redactedText: string, type: ContractType) => {
    if (!byokConfig) {
      setByokOpen(true);
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setContractType(type);
    setReplayMeta(null);
    setStage("result");
    setActiveClauseId(null);
    setActionToast(null);
    dispatch({ type: "start" });

    try {
      await streamAudit(
        { text: redactedText, contract_type: type },
        byokConfig,
        (ev) => dispatch({ type: "event", event: ev }),
        ac.signal,
      );
    } catch (err) {
      if (ac.signal.aborted) {
        return;
      }
      const msg =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "流式审查连接异常中断。";
      dispatch({ type: "fail", message: msg });
    }
  };

  const handleStartReplay = async (sample: SampleRecording) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setContractType(sample.contract_type);
    setReplayMeta({ title: sample.title });
    setStage("result");
    setActiveClauseId(null);
    setActionToast(null);
    dispatch({ type: "start" });

    try {
      await replay(
        sample,
        (ev) => dispatch({ type: "event", event: ev }),
        { speed: 1.5, maxGapMs: 800, signal: ac.signal },
      );
    } catch {
      if (!ac.signal.aborted) {
        dispatch({ type: "fail", message: "离线样例回放中断。" });
      }
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    dispatch({ type: "fail", message: "已由用户手动中止审查。" });
  };

  const handleResetToInput = () => {
    abortRef.current?.abort();
    dispatch({ type: "reset" });
    setReplayMeta(null);
    setActiveClauseId(null);
    setActionToast(null);
    setStage("input");
  };

  const handleGenerateNegotiation = async (audit: ClauseAudit, clauseText: string) => {
    if (!byokConfig) {
      setByokOpen(true);
      return;
    }
    setNegotiatingClauseId(audit.clause_id);
    setActionToast(null);
    try {
      const res = await negotiate(
        {
          contract_type: contractType,
          clause_text: clauseText,
          analysis: audit.analysis,
        },
        byokConfig,
      );
      dispatch({ type: "patch_negotiation", clauseId: audit.clause_id, negotiation: res });
    } catch (err) {
      setActionToast(
        err instanceof ApiError ? `话术生成失败：${err.message}` : "话术生成请求失败。",
      );
    } finally {
      setNegotiatingClauseId(null);
    }
  };

  const handleOpenFollowUp = (audit: ClauseAudit, clauseText: string) => {
    setActionToast(null);
    setFollowUpTarget({ audit, clauseText });
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link to="/" className="text-base font-bold tracking-tight text-slate-900">
              契盾 AI <span className="font-normal text-slate-500">· ContractGuard</span>
            </Link>
            <span className="hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600 sm:inline-block">
              租房 / 劳动 / 实习合同避坑审查
            </span>
          </div>

          <nav className="flex items-center gap-2 text-xs font-medium">
            <Link
              to="/eval"
              className="rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              评测基准（Eval）
            </Link>
            <button
              type="button"
              onClick={() => setByokOpen(true)}
              className={`rounded-lg border px-3 py-1.5 transition ${
                byokConfig
                  ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                  : "border-blue-300 bg-blue-50 text-blue-800 hover:bg-blue-100"
              }`}
            >
              {byokConfig ? `已配置：${byokConfig.chatModel}` : "配置模型 Key (BYOK)"}
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        {actionToast && (
          <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            {actionToast}
          </div>
        )}

        {stage === "input" && (
          <InputPanel
            byokConfig={byokConfig}
            onOpenByok={() => setByokOpen(true)}
            onTextReady={(txt) => {
              setRawText(txt);
              setStage("redaction");
            }}
            sampleGallery={<SampleGallery onSelectSample={handleStartReplay} />}
          />
        )}

        {stage === "redaction" && (
          <RedactionReview
            rawText={rawText}
            hasByok={Boolean(byokConfig?.apiKey)}
            onBack={() => setStage("input")}
            onOpenByok={() => setByokOpen(true)}
            onStartAudit={handleStartAudit}
          />
        )}

        {stage === "result" && (
          <div className="space-y-4">
            <SummaryBar
              state={state}
              contractType={contractType}
              isReplay={replayMeta !== null}
              replayTitle={replayMeta?.title}
              onStopStream={handleStopStream}
              onResetToInput={handleResetToInput}
            />

            <div className="grid gap-5 lg:grid-cols-12">
              <div className="lg:col-span-5 lg:sticky lg:top-20 self-start">
                <ContractView
                  normalizedText={state.normalizedText}
                  clauses={state.clauses}
                  results={state.results}
                  safeIds={state.safeIds}
                  activeClauseId={activeClauseId}
                  flashClauseId={flashClauseId}
                  onSelectClause={(cid) => triggerLocate(cid, "card")}
                />
              </div>

              <div className="lg:col-span-7">
                <ResultPanel
                  state={state}
                  activeClauseId={activeClauseId}
                  negotiatingClauseId={negotiatingClauseId}
                  onLocateClause={(cid) => triggerLocate(cid, "clause")}
                  onGenerateNegotiation={handleGenerateNegotiation}
                  onOpenFollowUp={handleOpenFollowUp}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      <Disclaimer />

      <ByokDrawer
        open={byokOpen}
        initialConfig={byokConfig}
        persistent={store.persistent}
        onSave={(cfg) => {
          store.save(cfg);
          setByokConfig(cfg);
        }}
        onClear={() => {
          store.clear();
          setByokConfig(null);
        }}
        onClose={() => setByokOpen(false)}
      />

      <FollowUpDrawer
        open={followUpTarget !== null}
        audit={followUpTarget?.audit ?? null}
        clauseText={followUpTarget?.clauseText ?? ""}
        contractType={contractType}
        byokConfig={byokConfig}
        onOpenByok={() => setByokOpen(true)}
        onClose={() => setFollowUpTarget(null)}
      />
    </div>
  );
}
