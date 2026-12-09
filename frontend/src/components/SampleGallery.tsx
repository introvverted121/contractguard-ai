import { useEffect, useState } from "react";
import type { SampleMeta, SampleRecording } from "../lib/replay/replayer";
import type { ContractType } from "../types/events";

interface SampleGalleryProps {
  onSelectSample: (sample: SampleRecording) => void;
}

const BADGE_META: Record<ContractType, { label: string; cls: string }> = {
  rental: { label: "租房合同", cls: "bg-indigo-100 text-indigo-800" },
  labor: { label: "正式劳动合同", cls: "bg-amber-100 text-amber-800" },
  internship: { label: "在校生实习协议", cls: "bg-teal-100 text-teal-800" },
};

export function SampleGallery({ onSelectSample }: SampleGalleryProps) {
  const [samples, setSamples] = useState<SampleMeta[]>([]);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/samples/index.json")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: SampleMeta[]) => {
        if (active && Array.isArray(data)) {
          setSamples(data);
        }
      })
      .catch(() => {
        // 离线回放清单加载失败时不影响主工作台手工导入
      });
    return () => {
      active = false;
    };
  }, []);

  if (samples.length === 0) {
    return null;
  }

  const handleOpen = async (meta: SampleMeta) => {
    setLoadingId(meta.sample_id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/samples/${meta.sample_id}.json`);
      if (!res.ok) {
        throw new Error(`加载示例失败（HTTP ${res.status}）`);
      }
      const recording = (await res.json()) as SampleRecording;
      onSelectSample(recording);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "加载经典样例失败。");
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            零成本经典合同样例演示（无需配置 API Key · 秒级回放）
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            点击下方任意典型合同，即刻按真实 SSE 节奏离线重演原文高亮、确定性法规校验与证据链分析。
          </p>
        </div>
        <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800">
          离线示例 · 0 Token
        </span>
      </div>

      {errorMsg && (
        <p className="mt-2 text-xs text-red-600">{errorMsg}</p>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {samples.map((s) => {
          const badge = BADGE_META[s.contract_type];
          const isClean = s.sample_id.startsWith("clean_");
          return (
            <button
              key={s.sample_id}
              type="button"
              disabled={loadingId !== null}
              onClick={() => void handleOpen(s)}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-left transition hover:border-blue-400 hover:bg-blue-50/40 disabled:opacity-60"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isClean ? "低误报对照" : "高危踩坑"}
                  </span>
                </div>
                <div className="mt-2 text-sm font-semibold text-slate-900 line-clamp-2">
                  {s.title}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 line-clamp-2">
                  {s.subtitle}
                </p>
              </div>
              <div className="mt-3 text-xs font-medium text-blue-600">
                {loadingId === s.sample_id ? "正在加载回放..." : "点击离线演示 →"}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
