import type { AuditState } from "../state/auditReducer";
import { CheckCircleIcon } from "./Icons";

interface AuditProgressBarProps {
  state: AuditState;
}

export function AuditProgressBar({ state }: AuditProgressBarProps) {
  const totalClauses = state.clauses.length;
  const suspectCount = state.triage?.suspect_clause_ids.length ?? 0;
  const auditedCount = Object.keys(state.results).length;
  const ruleCount = state.triage?.rule_findings.length ?? 0;

  let pct = 8;
  let stepLabel = "正在初始化流式通道与条款切分…";
  let activeStage = 1;

  if (state.clauses.length > 0 && !state.triage) {
    pct = 26;
    activeStage = 2;
    stepLabel = `已切分 ${totalClauses} 条条款，正在抽取全局要素并执行确定性规则预扫…`;
  } else if (state.triage && !state.summary) {
    activeStage = 3;
    if (suspectCount > 0) {
      pct = 40 + Math.round((auditedCount / suspectCount) * 48);
      stepLabel = `并发深审与防幻觉校验中（已完成 ${auditedCount} / ${suspectCount} 条疑似条款，规则触发 ${ruleCount} 项）…`;
    } else {
      pct = 88;
      stepLabel = "未命中高危疑似条款，正在完成缺失保护条款核查…";
    }
  } else if (state.summary || state.status === "done") {
    pct = 100;
    activeStage = 4;
    stepLabel = `全部审查完成：共审阅 ${totalClauses} 条条款（深审 ${auditedCount} 条 · 规则校验 ${ruleCount} 项 · 缺失提醒 ${state.missing.length} 项）`;
  }

  if (state.status === "error" && !state.summary) {
    stepLabel = state.failMessage || "审查过程中止";
  }

  const stages = [
    { id: 1, title: "条款切分", hint: totalClauses > 0 ? `${totalClauses} 条` : "准备中" },
    { id: 2, title: "粗筛与规则", hint: state.triage ? `${suspectCount} 疑似` : "待运行" },
    {
      id: 3,
      title: "并发精审校验",
      hint: suspectCount > 0 ? `${auditedCount}/${suspectCount}` : state.triage ? "0 条" : "待运行",
    },
    { id: 4, title: "缺失核查汇总", hint: state.summary ? "已完成" : "待完成" },
  ];

  return (
    <section className="no-print rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-800">{stepLabel}</span>
        <span className="font-mono text-[11px] font-semibold text-emerald-700">{pct}%</span>
      </div>

      <div
        role="progressbar"
        aria-label="合同审查流水线进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100"
      >
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            state.status === "error"
              ? "bg-red-500"
              : pct === 100
                ? "bg-emerald-600"
                : "bg-slate-900"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>

      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stages.map((st) => {
          const done = activeStage > st.id || pct === 100;
          const current = activeStage === st.id && pct < 100 && state.status !== "error";
          return (
            <div
              key={st.id}
              className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-[11px] ${
                done
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-900"
                  : current
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-500"
              }`}
            >
              <span className="inline-flex items-center gap-1 font-medium">
                {done && <CheckCircleIcon className="h-3 w-3 text-emerald-600" />}
                {st.title}
              </span>
              <span className="font-mono opacity-85">{st.hint}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}