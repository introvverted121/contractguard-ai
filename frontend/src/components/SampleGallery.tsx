import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { SampleMeta, SampleRecording } from "../lib/replay/replayer";
import type { ContractType } from "../types/events";
import { GitCompareIcon } from "./Icons";

interface SampleGalleryProps {
  onSelectSample: (sample: SampleRecording) => void;
}

const BADGE_META: Record<ContractType, { label: string; cls: string; bar: string }> = {
  rental: {
    label: "租房合同",
    cls: "bg-indigo-100 text-indigo-800",
    bar: "border-t-indigo-500",
  },
  labor: {
    label: "正式劳动合同",
    cls: "bg-amber-100 text-amber-800",
    bar: "border-t-amber-500",
  },
  internship: {
    label: "在校生实习协议",
    cls: "bg-teal-100 text-teal-800",
    bar: "border-t-teal-500",
  },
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
    <section
      id="sample-gallery"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            零成本经典合同样例演示（无需 API Key · 秒级回放）
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            点击任意典型合同或修订对比样例，按真实流式节奏离线重演原文高亮、法条校验与暗坑排查。
          </p>
        </div>
        <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-800">
          离线演示 · 0 Token
        </span>
      </div>

      {errorMsg && <p className="mt-2 text-xs text-red-600">{errorMsg}</p>}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {samples.map((s) => {
          const badge = BADGE_META[s.contract_type];
          const isClean = s.sample_id.startsWith("clean_");
          return (
            <button
              key={s.sample_id}
              type="button"
              disabled={loadingId !== null}
              onClick={() => void handleOpen(s)}
              className={`flex flex-col justify-between rounded-xl border border-t-4 border-slate-200 bg-slate-50/70 p-3.5 text-left transition hover:-translate-y-0.5 hover:border-blue-400 hover:bg-blue-50/40 hover:shadow-xs disabled:opacity-60 ${badge.bar}`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <span className="text-[11px] font-medium text-slate-500">
                    {isClean ? "低误报对照" : "高危踩坑"}
                  </span>
                </div>
                <div className="mt-2 line-clamp-2 text-sm font-semibold text-slate-900">
                  {s.title}
                </div>
                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
                  {s.subtitle}
                </p>
              </div>
              <div className="mt-3 text-xs font-semibold text-blue-700">
                {loadingId === s.sample_id ? "正在加载回放..." : "点击离线演示 →"}
              </div>
            </button>
          );
        })}

        <Link
          to="/compare?demo=compare_rental_v1_v2"
          className="flex flex-col justify-between rounded-xl border border-t-4 border-emerald-300 border-t-emerald-600 bg-gradient-to-b from-emerald-50/80 to-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-emerald-500 hover:shadow-xs"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                <GitCompareIcon className="h-3 w-3" />
                V1 vs V2 对比
              </span>
              <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                新功能
              </span>
            </div>
            <div className="mt-2 line-clamp-2 text-sm font-semibold text-slate-900">
              租房合同修订防暗坑演示
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
              房东表面删去违约金，暗塞退租保洁费与单方涨租 15% 新坑，增量复审省 75% 开销。
            </p>
          </div>
          <div className="mt-3 text-xs font-semibold text-emerald-700">
            进入对比演示 →
          </div>
        </Link>
      </div>
    </section>
  );
}