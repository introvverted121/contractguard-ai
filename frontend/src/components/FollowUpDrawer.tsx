import { useEffect, useRef, useState } from "react";
import { ApiError, streamFollowup } from "../lib/api/client";
import type { ByokConfig } from "../lib/byok/store";
import type { ClauseAudit, ContractType } from "../types/events";

interface FollowUpDrawerProps {
  open: boolean;
  audit: ClauseAudit | null;
  clauseText: string;
  contractType: ContractType;
  byokConfig: ByokConfig | null;
  onOpenByok: () => void;
  onClose: () => void;
}

interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  toolHints?: string[];
}

const QUICK_QUESTIONS = [
  "如果我签了这条，法律上真的有效吗？",
  "对方拒绝修改这条，我该怎么留证据？",
  "这条最坏情况下我要赔多少？",
];

function toolLabel(name: string): string {
  if (name === "search_legal_kb") return "正在检索法条…";
  if (name === "run_rule_calculator") return "正在计算规则…";
  return `正在调用工具 ${name}…`;
}

export function FollowUpDrawer({
  open,
  audit,
  clauseText,
  contractType,
  byokConfig,
  onOpenByok,
  onClose,
}: FollowUpDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    // 切换条款或关闭抽屉时中止在途请求并清空该条款的临时对话
    abortRef.current?.abort();
    setTurns([]);
    setInput("");
    setStreaming(false);
    setErrorMsg(null);
  }, [audit?.clause_id, open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    abortRef.current?.abort();
    onClose();
  };

  const ask = async (rawQuestion: string) => {
    if (!audit || streaming) return;
    const question = rawQuestion.trim();
    if (!question) return;

    if (!byokConfig) {
      onOpenByok();
      return;
    }

    const historyPayload = turns
      .slice(-10)
      .map((t) => ({ role: t.role, content: t.content }));

    const nextTurns: ChatTurn[] = [
      ...turns,
      { role: "user", content: question },
      { role: "assistant", content: "", toolHints: [] },
    ];
    setTurns(nextTurns);
    setInput("");
    setErrorMsg(null);
    setStreaming(true);

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;

    const assistantIdx = nextTurns.length - 1;
    let accumulated = "";
    const hints: string[] = [];

    try {
      await streamFollowup(
        {
          contract_type: contractType,
          clause_text: clauseText.slice(0, 3000),
          audit_summary: `${audit.title}：${audit.analysis}`.slice(0, 2000),
          history: historyPayload,
          question: question.slice(0, 500),
        },
        byokConfig,
        (ev) => {
          if (ev.event === "tool_call") {
            const label = toolLabel(ev.data.name);
            hints.push(label);
            setTurns((prev) =>
              prev.map((item, idx) =>
                idx === assistantIdx ? { ...item, toolHints: [...hints] } : item,
              ),
            );
          } else if (ev.event === "token") {
            accumulated += ev.data.text;
            setTurns((prev) =>
              prev.map((item, idx) =>
                idx === assistantIdx ? { ...item, content: accumulated } : item,
              ),
            );
          } else if (ev.event === "error") {
            setErrorMsg(ev.data.message);
          }
        },
        ac.signal,
      );
    } catch (err) {
      if (!ac.signal.aborted) {
        setErrorMsg(
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : "追问流式响应异常。",
        );
      }
    } finally {
      setStreaming(false);
    }
  };

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const el = dialogRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="followup-drawer-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={handleClose}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutside(e)) {
          handleClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-0 ml-auto h-full max-h-none w-full max-w-xl border-l border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h1 id="followup-drawer-title" className="text-base font-semibold text-slate-900">
              单条款深度追问 {audit ? `（${audit.clause_id}）` : ""}
            </h1>
            {audit && <p className="mt-0.5 text-xs text-slate-500">{audit.title}</p>}
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="关闭追问抽屉"
            className="rounded-md px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            关闭
          </button>
        </header>

        <div className="border-b border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-700">
          <div className="font-medium text-slate-900">当前锁定条款：</div>
          <p className="mt-1 max-h-24 overflow-y-auto leading-relaxed">{clauseText}</p>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {turns.length === 0 && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <p className="font-medium text-slate-800">您可以直接点击常见问题，或在下方自由输入：</p>
              <div className="flex flex-wrap gap-2">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={streaming}
                    onClick={() => ask(q)}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-left text-slate-800 hover:border-blue-400 hover:bg-blue-50"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn, idx) => (
            <div
              key={idx}
              className={`flex flex-col ${
                turn.role === "user" ? "items-end" : "items-start"
              }`}
            >
              {turn.role === "assistant" && turn.toolHints && turn.toolHints.length > 0 && (
                <div className="mb-1 flex flex-wrap gap-1.5">
                  {turn.toolHints.map((hint, hi) => (
                    <span
                      key={hi}
                      className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] text-slate-700"
                    >
                      {hint}
                    </span>
                  ))}
                </div>
              )}
              <div
                className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  turn.role === "user"
                    ? "bg-blue-600 text-white"
                    : "border border-slate-200 bg-slate-50 text-slate-800"
                }`}
              >
                {turn.content || (turn.role === "assistant" && streaming ? "正在组织回答..." : "")}
              </div>
            </div>
          ))}

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
          className="border-t border-slate-200 bg-white p-4"
        >
          {turns.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={streaming}
                  onClick={() => void ask(q)}
                  className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {!byokConfig && (
            <div className="mb-2 text-xs text-amber-700">
              当前处于未配置 Key 状态（离线示例不支持在线追问），
              <button
                type="button"
                onClick={onOpenByok}
                className="font-medium text-blue-600 underline"
              >
                点此配置模型 Key
              </button>
              。
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              autoFocus
              maxLength={500}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="针对这条条款继续提问..."
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={streaming || !input.trim()}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:bg-slate-300"
            >
              {streaming ? "回答中" : "发送"}
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
