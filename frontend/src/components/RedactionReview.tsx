import { useMemo, useState } from "react";
import {
  applyRedaction,
  detectPii,
  validateTextLength,
  type PiiKind,
} from "../lib/pii/redact";
import type { ContractType } from "../types/events";
import { guessContractType } from "./segment";

export interface RedactionMeta {
  customTerms: string[];
  enabledKinds: PiiKind[];
}

interface RedactionReviewProps {
  rawText: string;
  hasByok: boolean;
  onBack: () => void;
  onOpenByok: () => void;
  onStartAudit: (
    redactedText: string,
    contractType: ContractType,
    meta?: RedactionMeta,
  ) => void;
}

const KIND_LABELS: { kind: PiiKind; label: string }[] = [
  { kind: "party_name", label: "甲乙方 / 用人单位姓名" },
  { kind: "id_card", label: "身份证号" },
  { kind: "phone", label: "手机号" },
  { kind: "bank_card", label: "银行卡号" },
  { kind: "address", label: "房屋 / 居住地址" },
  { kind: "wechat", label: "微信号" },
  { kind: "email", label: "电子邮箱" },
  { kind: "custom", label: "自定义打码词" },
];

const IDENTITY_OPTIONS: { value: ContractType; title: string; desc: string }[] = [
  {
    value: "rental",
    title: "租房合同",
    desc: "适用《民法典》租赁编 + 《住房租赁条例》，核查押金克扣、甲醛免责与天价违约金",
  },
  {
    value: "labor",
    title: "正式劳动合同（含毕业签约）",
    desc: "适用《劳动合同法》，精算试用期期限上限、80%工资底线、培训违约金与竞业补偿",
  },
  {
    value: "internship",
    title: "在校生实习协议",
    desc: "不误套《劳动合同法》试用期条款！聚焦实习押金扣证、克扣补贴、工伤免责与伪装劳动关系",
  },
];

export function RedactionReview({
  rawText,
  hasByok,
  onBack,
  onOpenByok,
  onStartAudit,
}: RedactionReviewProps) {
  const [contractType, setContractType] = useState<ContractType>(() =>
    guessContractType(rawText),
  );
  const [enabledKinds, setEnabledKinds] = useState<Set<PiiKind>>(
    () =>
      new Set([
        "id_card",
        "phone",
        "bank_card",
        "email",
        "wechat",
        "address",
        "party_name",
        "custom",
      ]),
  );
  const [customTerms, setCustomTerms] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState("");

  const hits = useMemo(() => detectPii(rawText, customTerms), [rawText, customTerms]);
  const redactedText = useMemo(
    () => applyRedaction(rawText, hits, enabledKinds),
    [rawText, hits, enabledKinds],
  );
  const lengthCheck = useMemo(() => validateTextLength(redactedText), [redactedText]);

  const countsByKind = useMemo(() => {
    const map: Record<PiiKind, number> = {
      id_card: 0,
      phone: 0,
      bank_card: 0,
      email: 0,
      wechat: 0,
      address: 0,
      party_name: 0,
      custom: 0,
    };
    for (const h of hits) {
      map[h.kind] += 1;
    }
    return map;
  }, [hits]);

  const toggleKind = (kind: PiiKind) => {
    setEnabledKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });
  };

  const addCustomTerm = () => {
    const val = customInput.trim();
    if (!val || customTerms.includes(val)) return;
    setCustomTerms((prev) => [...prev, val]);
    setCustomInput("");
  };

  const handleSubmit = () => {
    if (!lengthCheck.ok) return;
    if (!hasByok) {
      onOpenByok();
      return;
    }
    onStartAudit(redactedText, contractType, {
      customTerms,
      enabledKinds: Array.from(enabledKinds),
    });
  };

  return (
    <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">隐私脱敏与合同身份确认台</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            请确认合同身份与本地敏感信息打码结果；以下替换完全在浏览器本地完成，金额与条款编号自动保留。
          </p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          ← 返回修改原文
        </button>
      </div>

      <div>
        <div className="mb-2 text-sm font-medium text-slate-800">1. 选择您的合同身份（已按文本预选）</div>
        <div className="grid gap-3 md:grid-cols-3">
          {IDENTITY_OPTIONS.map((opt) => {
            const active = contractType === opt.value;
            return (
              <label
                key={opt.value}
                className={`cursor-pointer rounded-xl border p-3.5 transition ${
                  active
                    ? "border-blue-600 bg-blue-50/70 ring-1 ring-blue-600"
                    : "border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="contractType"
                    value={opt.value}
                    checked={active}
                    onChange={() => setContractType(opt.value)}
                  />
                  <span className="text-sm font-semibold text-slate-900">{opt.title}</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{opt.desc}</p>
              </label>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          <div className="text-sm font-medium text-slate-800">
            2. 本地 PII 识别与开关（共命中 {hits.length} 处）
          </div>
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
            {KIND_LABELS.map(({ kind, label }) => (
              <label
                key={kind}
                className="flex cursor-pointer items-center justify-between rounded-md px-2 py-1 text-xs hover:bg-white"
              >
                <span className="flex items-center gap-2 text-slate-800">
                  <input
                    type="checkbox"
                    checked={enabledKinds.has(kind)}
                    onChange={() => toggleKind(kind)}
                  />
                  {label}
                </span>
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-700">
                  {countsByKind[kind]}
                </span>
              </label>
            ))}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <div className="text-xs font-medium text-slate-700">补充自定义打码词（如公司名/房东花名）</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomTerm();
                  }
                }}
                placeholder="输入需要隐藏的敏感词"
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={addCustomTerm}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-900"
              >
                添加
              </button>
            </div>
            {customTerms.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {customTerms.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onClick={() => setCustomTerms((prev) => prev.filter((x) => x !== term))}
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-700 hover:bg-red-50 hover:text-red-700"
                  >
                    {term} ×
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col lg:col-span-7">
          <div className="mb-2 flex items-center justify-between text-sm font-medium text-slate-800">
            <span>3. 即将发给模型的脱敏文本预览</span>
            <span className="text-xs font-normal text-slate-500">
              {redactedText.length.toLocaleString()} / 30,000 字符
            </span>
          </div>
          <pre className="max-h-96 flex-1 overflow-y-auto whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3.5 font-sans text-xs leading-relaxed text-slate-800">
            {redactedText}
          </pre>
        </div>
      </div>

      {!lengthCheck.ok && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {lengthCheck.message}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
        {!hasByok && (
          <span className="text-xs text-amber-700">
            尚未配置模型 API Key，点击右侧按钮将先打开 BYOK 配置抽屉
          </span>
        )}
        <button
          type="button"
          disabled={!lengthCheck.ok}
          onClick={handleSubmit}
          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
        >
          {hasByok ? "确认已脱敏，开始 AI 避坑审查" : "配置 API Key 并开始审查"}
        </button>
      </div>
    </section>
  );
}
