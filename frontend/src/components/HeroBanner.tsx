import { Link } from "react-router-dom";
import { CheckCircleIcon, GitCompareIcon, LockIcon, ShieldCheckIcon, SparklesIcon } from "./Icons";

interface HeroBannerProps {
  onJumpToSamples: () => void;
  onJumpToImport: () => void;
}

const TRUST_METRICS = [
  { label: "官方法条原文", value: "87 条溯源" },
  { label: "最终法条编造", value: "0.0%" },
  { label: "三域法理隔离", value: "零误套" },
  { label: "27 份消融评测", value: "F1 100%" },
];

export function HeroBanner({ onJumpToSamples, onJumpToImport }: HeroBannerProps) {
  return (
    <section className="no-print relative overflow-hidden rounded-2xl border border-slate-200/90 bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 px-5 py-5 text-white shadow-sm sm:px-6 sm:py-6">
      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
        <div className="max-w-2xl space-y-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
            <LockIcon className="h-3 w-3" />
            <span>浏览器本地解析与 PII 脱敏 · 服务端无状态零留存</span>
          </div>

          <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
            签约前 30 秒，把霸王条款与暗改坑点翻到台面上
          </h1>

          <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
            面向应届生与打工人的<strong className="font-semibold text-white">租房合同 / 正式劳动合同 / 在校生实习协议</strong>审查 Agent：
            法条级混合检索、确定性规则校验与程序化防幻觉护栏，逐字对齐原文给出合法依归与协商话术。
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onJumpToSamples}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-xs transition hover:bg-emerald-400"
            >
              <SparklesIcon className="h-3.5 w-3.5" />
              零 Key 体验 4+1 经典演示
            </button>
            <button
              type="button"
              onClick={onJumpToImport}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/20"
            >
              导入我的合同审查 ↓
            </button>
            <Link
              to="/compare"
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <GitCompareIcon className="h-3.5 w-3.5" />
              V1/V2 修订防暗坑对比 →
            </Link>
          </div>
        </div>

        <Link
          to="/eval"
          title="查看 27 份黄金/对抗消融评测基准"
          className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-white/5 p-3 transition hover:border-emerald-400/40 hover:bg-white/10 sm:grid-cols-4 lg:w-[340px] lg:grid-cols-2"
        >
          {TRUST_METRICS.map((m) => (
            <div key={m.label} className="rounded-lg bg-slate-950/50 px-2.5 py-2">
              <div className="text-[11px] text-slate-400">{m.label}</div>
              <div className="mt-0.5 text-sm font-bold text-emerald-300">{m.value}</div>
            </div>
          ))}
        </Link>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-white/10 pt-3 text-[11px] text-slate-300">
        <span className="inline-flex items-center gap-1">
          <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" />
          ① 本地解析与 PII 打码后再传输
        </span>
        <span className="inline-flex items-center gap-1">
          <ShieldCheckIcon className="h-3.5 w-3.5 text-emerald-400" />
          ② 混合检索 + 确定性规则并发精审
        </span>
        <span className="inline-flex items-center gap-1">
          <GitCompareIcon className="h-3.5 w-3.5 text-emerald-400" />
          ③ 法条白名单核验 + 改后 V2 防暗坑复核
        </span>
      </div>
    </section>
  );
}