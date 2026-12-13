import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useByok } from "../state/ByokContext";
import { Disclaimer } from "./Disclaimer";
import { BarChartIcon, BrandShieldIcon, GitCompareIcon, KeyIcon, ScaleIcon } from "./Icons";

interface AppShellProps {
  title: string;
  maxWidthClass?: string;
  children: ReactNode;
}

const NAV_ITEMS = [
  { to: "/", label: "合同审查", icon: ScaleIcon, badge: null },
  { to: "/compare", label: "合同对比", icon: GitCompareIcon, badge: "新" },
  { to: "/eval", label: "评测基准", icon: BarChartIcon, badge: null },
] as const;

export function AppShell({ title, maxWidthClass = "max-w-7xl", children }: AppShellProps) {
  const location = useLocation();
  const { byokConfig, openByok } = useByok();

  useEffect(() => {
    document.title = title;
  }, [title]);

  const isActive = (path: string) => {
    if (path === "/") return location.pathname === "/";
    return location.pathname.startsWith(path);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur">
        <div className={`mx-auto flex ${maxWidthClass} items-center justify-between gap-3 px-4 py-2.5`}>
          <div className="flex items-center gap-3">
            <Link to="/" className="group flex items-center gap-2.5">
              <BrandShieldIcon className="h-7 w-7 shrink-0 transition-transform group-hover:scale-105" />
              <div className="leading-tight">
                <div className="text-sm font-bold tracking-tight text-slate-900 sm:text-base">
                  契盾 AI <span className="font-normal text-slate-500">· ContractGuard</span>
                </div>
                <div className="hidden text-[11px] text-slate-500 sm:block">
                  租房 / 劳动 / 实习签约避坑审查与防暗坑核验
                </div>
              </div>
            </Link>
          </div>

          <nav aria-label="主导航" className="hidden items-center gap-1 md:flex">
            {NAV_ITEMS.map(({ to, label, icon: Icon, badge }) => {
              const active = isActive(to);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? "page" : undefined}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-slate-900 text-white shadow-xs"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                  {badge && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-semibold ${
                        active ? "bg-emerald-400 text-slate-950" : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={openByok}
            className={`inline-flex max-w-[190px] items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition sm:max-w-[240px] ${
              byokConfig
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                : "border-slate-300 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50"
            }`}
          >
            <KeyIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">
              {byokConfig ? `${byokConfig.chatModel}` : "配置模型 Key (BYOK)"}
            </span>
          </button>
        </div>

        {/* 移动端单行紧凑导航栏 */}
        <nav
          aria-label="移动端主导航"
          className="flex border-t border-slate-100 bg-slate-50/70 px-2 py-1 md:hidden"
        >
          {NAV_ITEMS.map(({ to, label, icon: Icon, badge }) => {
            const active = isActive(to);
            return (
              <Link
                key={to}
                to={to}
                aria-current={active ? "page" : undefined}
                className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition ${
                  active
                    ? "border-b-2 border-slate-900 bg-white text-slate-900 shadow-2xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
                {badge && (
                  <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-semibold text-emerald-800">
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className={`mx-auto w-full ${maxWidthClass} flex-1 px-4 py-5 sm:py-6`}>{children}</main>

      <Disclaimer />
    </div>
  );
}