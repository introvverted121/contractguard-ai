import { useEffect, useRef, useReducer, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { AuditProgressBar } from "../components/AuditProgressBar";
import { ContractView } from "../components/ContractView";
import { FollowUpDrawer } from "../components/FollowUpDrawer";
import { HeroBanner } from "../components/HeroBanner";
import { InputPanel } from "../components/InputPanel";
import { RedactionReview, type RedactionMeta } from "../components/RedactionReview";
import { ResultPanel } from "../components/ResultPanel";
import { SampleGallery } from "../components/SampleGallery";
import { SummaryBar } from "../components/SummaryBar";
import { ApiError, negotiate, streamAudit } from "../lib/api/client";
import type { PiiKind } from "../lib/pii/redact";
import { replay, type SampleRecording } from "../lib/replay/replayer";
import { useByok } from "../state/ByokContext";
import { auditReducer, initialAuditState } from "../state/auditReducer";
import type { ClauseAudit, ContractType } from "../types/events";

type Stage = "input" | "redaction" | "result";
type MobileResultTab = "risks" | "contract";

export function WorkspacePage() {
  const navigate = useNavigate();
  const { byokConfig, openByok } = useByok();

  const [stage, setStage] = useState<Stage>("input");
  const [rawText, setRawText] = useState("");
  const [contractType, setContractType] = useState<ContractType>("rental");
  const [redactionMeta, setRedactionMeta] = useState<RedactionMeta | undefined>(undefined);
  const [replayMeta, setReplayMeta] = useState<{ title: string } | null>(null);
  const [state, dispatch] = useReducer(auditReducer, initialAuditState);

  const [mobileTab, setMobileTab] = useState<MobileResultTab>("risks");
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

    // 窄屏下自动切换到目标 Tab 再滚动定位
    setMobileTab(scrollTarget === "clause" ? "contract" : "risks");

    window.setTimeout(() => {
      const domId = scrollTarget === "clause" ? `clause-${clauseId}` : `card-${clauseId}`;
      const el = document.getElementById(domId);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 40);
  };

  const handleStartAudit = async (
    redactedText: string,
    type: ContractType,
    meta?: RedactionMeta,
  ) => {
    if (!byokConfig) {
      openByok();
      return;
    }
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    setContractType(type);
    setRedactionMeta(meta);
    setReplayMeta(null);
    setMobileTab("risks");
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

    setRawText("");
    setRedactionMeta(undefined);
    setContractType(sample.contract_type);
    setReplayMeta({ title: sample.title });
    setMobileTab("risks");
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

  const handleCompareV2 = () => {
    const isRealAuditWithRaw = replayMeta === null && rawText.trim().length > 0;
    navigate("/compare", {
      state: {
        v1Text: isRealAuditWithRaw ? rawText : state.normalizedText,
        v1AlreadyRedacted: !isRealAuditWithRaw,
        customTerms: redactionMeta?.customTerms ?? [],
        enabledKinds: (redactionMeta?.enabledKinds ?? [
          "id_card",
          "phone",
          "bank_card",
          "email",
          "wechat",
          "address",
          "party_name",
          "custom",
        ]) as PiiKind[],
        contractType,
        sourceTitle: replayMeta?.title ?? "当前已审查合同 V1",
      },
    });
  };

  const handleGenerateNegotiation = async (audit: ClauseAudit, clauseText: string) => {
    if (!byokConfig) {
      openByok();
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

  const riskCount = Object.values(state.results).filter((r) => r.risk_level !== "safe").length;

  return (
    <AppShell title="契盾 AI · ContractGuard — 合同避坑审查工作台">
      {actionToast && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-900">
          {actionToast}
        </div>
      )}

      {stage === "input" && (
        <div className="space-y-6">
          <HeroBanner
            onJumpToSamples={() => {
              document.getElementById("sample-gallery")?.scrollIntoView({ behavior: "smooth" });
            }}
            onJumpToImport={() => {
              document.getElementById("contract-import")?.scrollIntoView({ behavior: "smooth" });
            }}
          />
          <InputPanel
            byokConfig={byokConfig}
            onOpenByok={openByok}
            onTextReady={(txt) => {
              setRawText(txt);
              setStage("redaction");
            }}
            sampleGallery={<SampleGallery onSelectSample={handleStartReplay} />}
          />
        </div>
      )}

      {stage === "redaction" && (
        <RedactionReview
          rawText={rawText}
          hasByok={Boolean(byokConfig?.apiKey)}
          onBack={() => setStage("input")}
          onOpenByok={openByok}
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
            onCompareV2={handleCompareV2}
          />

          <AuditProgressBar state={state} />

          {/* 窄屏 (< lg) 粘性双 Tab 切换器 */}
          <div
            role="tablist"
            aria-label="移动端视图切换"
            className="no-print sticky top-[96px] z-20 flex rounded-xl border border-slate-200 bg-white/95 p-1 shadow-xs backdrop-blur lg:hidden"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "risks"}
              onClick={() => setMobileTab("risks")}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight") setMobileTab("contract");
              }}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                mobileTab === "risks"
                  ? "border-b-2 border-slate-900 bg-slate-900 text-white"
                  : "text-slate-600"
              }`}
            >
              风险分析 ({riskCount + state.missing.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === "contract"}
              onClick={() => setMobileTab("contract")}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setMobileTab("risks");
              }}
              className={`flex-1 rounded-lg px-3 py-2 text-xs font-semibold transition ${
                mobileTab === "contract"
                  ? "border-b-2 border-slate-900 bg-slate-900 text-white"
                  : "text-slate-600"
              }`}
            >
              脱敏合同全文 ({state.clauses.length})
            </button>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div
              className={`self-start lg:sticky lg:top-20 lg:col-span-5 lg:block ${
                mobileTab === "contract" ? "block" : "hidden"
              }`}
            >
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

            <div
              className={`lg:col-span-7 lg:block ${
                mobileTab === "risks" ? "block" : "hidden"
              }`}
            >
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

      <FollowUpDrawer
        open={followUpTarget !== null}
        audit={followUpTarget?.audit ?? null}
        clauseText={followUpTarget?.clauseText ?? ""}
        contractType={contractType}
        byokConfig={byokConfig}
        onOpenByok={openByok}
        onClose={() => setFollowUpTarget(null)}
      />
    </AppShell>
  );
}