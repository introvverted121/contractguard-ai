export interface MetricBarItem {
  label: string;
  hint?: string;
  lowerIsBetter?: boolean;
  values: {
    config: string;
    label: string;
    value: number;
  }[];
}

const BAR_COLORS: Record<string, string> = {
  baseline: "bg-slate-400",
  v1_bm25: "bg-amber-500",
  v2_full: "bg-emerald-600",
};

const BADGE_COLORS: Record<string, string> = {
  baseline: "bg-slate-100 text-slate-700",
  v1_bm25: "bg-amber-50 text-amber-800",
  v2_full: "bg-emerald-50 text-emerald-800 font-semibold",
};

export function MetricBars({ items }: { items: MetricBarItem[] }) {
  return (
    <div className="space-y-5">
      {items.map((item) => (
        <div
          key={item.label}
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
        >
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{item.label}</h3>
            <span className="text-xs text-slate-500">
              {item.hint ?? (item.lowerIsBetter ? "越低越好" : "越高越好")}
            </span>
          </div>

          <div className="space-y-2.5">
            {item.values.map((entry) => {
              const pct = Math.max(0, Math.min(100, entry.value * 100));
              const barColor =
                item.lowerIsBetter && entry.config === "baseline"
                  ? "bg-rose-500"
                  : (BAR_COLORS[entry.config] ?? "bg-blue-600");
              const badgeColor =
                BADGE_COLORS[entry.config] ?? "bg-slate-100 text-slate-700";

              return (
                <div key={entry.config} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-4 flex items-center gap-2 sm:col-span-3">
                    <span className={`rounded px-2 py-0.5 font-mono ${badgeColor}`}>
                      {entry.config}
                    </span>
                    <span className="hidden truncate text-slate-500 md:inline">
                      {entry.label}
                    </span>
                  </div>
                  <div className="col-span-6 sm:col-span-7">
                    <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                        style={{ width: `${pct.toFixed(1)}%` }}
                      />
                    </div>
                  </div>
                  <div className="col-span-2 text-right font-mono font-medium text-slate-800">
                    {pct.toFixed(1)}%
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
