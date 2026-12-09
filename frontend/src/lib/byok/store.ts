export interface OptionalEndpointOverride {
  baseUrl?: string;
  apiKey?: string;
  model: string;
}

export interface ByokConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  chatModel: string;
  vision?: OptionalEndpointOverride;
  embed?: OptionalEndpointOverride;
}

export interface ByokStore {
  load: () => ByokConfig | null;
  save: (cfg: ByokConfig) => void;
  clear: () => void;
  persistent: boolean;
}

const STORAGE_KEY = "cg.byok.v1";
const PROBE_KEY = "__cg_storage_probe__";

function probeStorage(storage: Storage | null | undefined): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(PROBE_KEY, "1");
    const read = storage.getItem(PROBE_KEY);
    storage.removeItem(PROBE_KEY);
    return read === "1";
  } catch {
    return false;
  }
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * 创建 BYOK 配置存储实例；若浏览器或 iframe 禁用 localStorage，自动优雅降级为当前会话内存态。
 */
export function createByokStore(storage?: Storage | null): ByokStore {
  const target = storage === undefined ? getDefaultStorage() : storage;
  const persistent = probeStorage(target);
  let memoryFallback: ByokConfig | null = null;

  return {
    persistent,
    load() {
      if (!persistent || !target) {
        return memoryFallback;
      }
      try {
        const raw = target.getItem(STORAGE_KEY);
        if (!raw) {
          return null;
        }
        return JSON.parse(raw) as ByokConfig;
      } catch {
        return memoryFallback;
      }
    },
    save(cfg: ByokConfig) {
      memoryFallback = cfg;
      if (!persistent || !target) {
        return;
      }
      try {
        target.setItem(STORAGE_KEY, JSON.stringify(cfg));
      } catch {
        // 写入异常时保留内存副本，不阻塞当前会话使用
      }
    },
    clear() {
      memoryFallback = null;
      if (!persistent || !target) {
        return;
      }
      try {
        target.removeItem(STORAGE_KEY);
      } catch {
        // 忽略清理异常
      }
    },
  };
}

/**
 * 将前端 BYOK 配置映射为后端约定的请求头，自动省略空值及未启用的可选组。
 */
export function byokHeaders(cfg: ByokConfig): Record<string, string> {
  const headers: Record<string, string> = {
    "X-LLM-Base-URL": cfg.baseUrl.trim(),
    "X-LLM-API-Key": cfg.apiKey.trim(),
    "X-LLM-Chat-Model": cfg.chatModel.trim(),
  };

  if (cfg.vision?.model?.trim()) {
    headers["X-Vision-Model"] = cfg.vision.model.trim();
    if (cfg.vision.baseUrl?.trim()) {
      headers["X-Vision-Base-URL"] = cfg.vision.baseUrl.trim();
    }
    if (cfg.vision.apiKey?.trim()) {
      headers["X-Vision-API-Key"] = cfg.vision.apiKey.trim();
    }
  }

  if (cfg.embed?.model?.trim()) {
    headers["X-Embed-Model"] = cfg.embed.model.trim();
    if (cfg.embed.baseUrl?.trim()) {
      headers["X-Embed-Base-URL"] = cfg.embed.baseUrl.trim();
    }
    if (cfg.embed.apiKey?.trim()) {
      headers["X-Embed-API-Key"] = cfg.embed.apiKey.trim();
    }
  }

  return headers;
}
