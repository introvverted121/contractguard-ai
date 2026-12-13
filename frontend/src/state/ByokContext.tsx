import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { createByokStore, type ByokConfig } from "../lib/byok/store";

export interface ByokContextValue {
  byokConfig: ByokConfig | null;
  byokOpen: boolean;
  persistent: boolean;
  openByok: () => void;
  closeByok: () => void;
  saveByok: (cfg: ByokConfig) => void;
  clearByok: () => void;
}

const DEFAULT_FALLBACK: ByokContextValue = {
  byokConfig: null,
  byokOpen: false,
  persistent: true,
  openByok: () => {},
  closeByok: () => {},
  saveByok: () => {},
  clearByok: () => {},
};

const ByokContext = createContext<ByokContextValue>(DEFAULT_FALLBACK);

export function ByokProvider({ children }: { children: ReactNode }) {
  const store = useMemo(() => createByokStore(), []);
  const [byokConfig, setByokConfig] = useState<ByokConfig | null>(() => store.load());
  const [byokOpen, setByokOpen] = useState(false);

  const value = useMemo<ByokContextValue>(
    () => ({
      byokConfig,
      byokOpen,
      persistent: store.persistent,
      openByok: () => setByokOpen(true),
      closeByok: () => setByokOpen(false),
      saveByok: (cfg) => {
        store.save(cfg);
        setByokConfig(cfg);
      },
      clearByok: () => {
        store.clear();
        setByokConfig(null);
      },
    }),
    [byokConfig, byokOpen, store],
  );

  return <ByokContext.Provider value={value}>{children}</ByokContext.Provider>;
}

/**
 * 读取全站共享 BYOK 配置与抽屉控制器；若在孤立单元测试中未包 ByokProvider 则优雅降级为安全空壳。
 */
export function useByok(): ByokContextValue {
  return useContext(ByokContext);
}