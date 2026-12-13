import { fetchEventSource } from "@microsoft/fetch-event-source";
import type {
  AuditEvent,
  ByokModelsResult,
  ByokTestResult,
  ClauseChangeInput,
  CompareEvent,
  ContractType,
  FollowUpEvent,
  Negotiation,
  Usage,
} from "../../types/events";
import { byokHeaders, type ByokConfig } from "../byok/store";

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

async function parseApiError(res: Response): Promise<ApiError> {
  let code = `http_${res.status}`;
  let message = res.statusText || "请求失败";
  try {
    const data = (await res.json()) as { code?: string; message?: string };
    if (data.code) code = data.code;
    if (data.message) message = data.message;
  } catch {
    // 非 JSON 响应沿用默认状态描述
  }
  return new ApiError(code, message, res.status);
}

function buildWsAuth(cfg: ByokConfig): Record<string, string> {
  const auth: Record<string, string> = {
    base_url: cfg.baseUrl.trim(),
    api_key: cfg.apiKey.trim(),
    chat_model: cfg.chatModel.trim(),
  };
  if (cfg.vision?.model?.trim()) {
    auth.vision_model = cfg.vision.model.trim();
    if (cfg.vision.baseUrl?.trim()) auth.vision_base_url = cfg.vision.baseUrl.trim();
    if (cfg.vision.apiKey?.trim()) auth.vision_api_key = cfg.vision.apiKey.trim();
  }
  if (cfg.embed?.model?.trim()) {
    auth.embed_model = cfg.embed.model.trim();
    if (cfg.embed.baseUrl?.trim()) auth.embed_base_url = cfg.embed.baseUrl.trim();
    if (cfg.embed.apiKey?.trim()) auth.embed_api_key = cfg.embed.apiKey.trim();
  }
  return auth;
}

const NON_FALLBACK_ERROR_CODES = new Set([
  "byok_missing",
  "unsafe_base_url",
  "busy",
  "validation_error",
  "kb_unavailable",
  "invalid_frame",
  "auth_error",
]);

function errorStatusFromCode(code: string): number {
  if (code === "byok_missing" || code === "auth_error") return 401;
  if (code === "busy") return 429;
  if (code === "validation_error") return 422;
  if (code === "unsafe_base_url") return 400;
  return 500;
}

async function streamSse<T extends { event: string; data: unknown }>(
  url: string,
  body: object,
  cfg: ByokConfig,
  onEvent: (ev: T) => void,
  signal: AbortSignal,
): Promise<void> {
  await fetchEventSource(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...byokHeaders(cfg),
    },
    body: JSON.stringify(body),
    signal,
    openWhenHidden: true,
    async onopen(res) {
      if (res.ok) {
        return;
      }
      throw await parseApiError(res);
    },
    onmessage(msg) {
      if (!msg.event) {
        return;
      }
      const parsed = msg.data ? (JSON.parse(msg.data) as unknown) : {};
      onEvent({ event: msg.event, data: parsed } as T);
    },
    onerror(err) {
      // 显式重抛阻止 fetchEventSource 自动重连重复消耗用户额度
      throw err;
    },
  });
}

function streamViaWebSocket<T extends { event: string; data: unknown }>(
  wsPath: string,
  body: object,
  cfg: ByokConfig,
  onEvent: (ev: T) => void,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket === "undefined" || typeof window === "undefined") {
      reject(new Error("ws_unavailable"));
      return;
    }
    if (signal.aborted) {
      resolve();
      return;
    }

    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${window.location.host}${wsPath}`;
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch (err) {
      reject(err instanceof Error ? err : new Error("ws_init_failed"));
      return;
    }

    let receivedBusinessEvent = false;
    let settled = false;

    const cleanup = () => {
      signal.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        ws.close(1000, "aborted");
      } catch {
        // 忽略关闭异常
      }
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });

    ws.onopen = () => {
      try {
        ws.send(JSON.stringify({ auth: buildWsAuth(cfg), payload: body }));
      } catch (err) {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error("ws_send_failed"));
        }
      }
    };

    ws.onmessage = (evt) => {
      if (settled || signal.aborted) return;
      try {
        const parsed = JSON.parse(String(evt.data)) as {
          event?: string;
          data?: Record<string, unknown>;
        };
        if (!parsed.event || parsed.event === "ping") {
          return;
        }
        if (parsed.event === "error") {
          const errData = parsed.data ?? {};
          const code = String(errData.code ?? "stream_error");
          const message = String(errData.message ?? "流式传输失败");
          const fatal = Boolean(errData.fatal);
          if (fatal || NON_FALLBACK_ERROR_CODES.has(code)) {
            settled = true;
            cleanup();
            try {
              ws.close(1000);
            } catch {
              // 忽略
            }
            reject(new ApiError(code, message, errorStatusFromCode(code)));
            return;
          }
        }
        receivedBusinessEvent = true;
        onEvent({ event: parsed.event, data: parsed.data ?? {} } as T);
        if (parsed.event === "done") {
          settled = true;
          cleanup();
          try {
            ws.close(1000);
          } catch {
            // 忽略
          }
          resolve();
        }
      } catch {
        // 忽略格式异常帧
      }
    };

    ws.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(
        new Error(receivedBusinessEvent ? "ws_dropped_after_data" : "ws_handshake_failed"),
      );
    };

    ws.onclose = (ev) => {
      if (settled || signal.aborted) return;
      settled = true;
      cleanup();
      if (ev.code === 1000 && receivedBusinessEvent) {
        resolve();
        return;
      }
      reject(
        new Error(
          receivedBusinessEvent ? "ws_closed_before_done" : "ws_handshake_failed",
        ),
      );
    };
  });
}

/**
 * 抗魔搭反代缓冲双通道传输：WebSocket 优先，仅在尚未收到业务事件且非服务端显式拒絶前无缝降级到加固 SSE。
 */
export async function streamViaWsOrSse<T extends { event: string; data: unknown }>(
  wsPath: string,
  ssePath: string,
  body: object,
  cfg: ByokConfig,
  onEvent: (ev: T) => void,
  signal: AbortSignal,
): Promise<void> {
  let receivedAny = false;
  const wrappedOnEvent = (ev: T) => {
    receivedAny = true;
    onEvent(ev);
  };

  try {
    await streamViaWebSocket(wsPath, body, cfg, wrappedOnEvent, signal);
    return;
  } catch (err) {
    if (signal.aborted) {
      return;
    }
    // 已收到任意业务事件或明确应用级拒绝（401/400/429），严禁重放/降级避免重复计费
    if (receivedAny || err instanceof ApiError) {
      throw err;
    }
  }

  await streamSse(ssePath, body, cfg, onEvent, signal);
}

export function streamAudit(
  body: { text: string; contract_type: ContractType },
  cfg: ByokConfig,
  onEvent: (ev: AuditEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return streamViaWsOrSse<AuditEvent>(
    "/api/v1/ws/audit",
    "/api/v1/audit",
    body,
    cfg,
    onEvent,
    signal,
  );
}

export function streamCompareAudit(
  body: {
    contract_type: ContractType;
    v2_text: string;
    changes: ClauseChangeInput[];
    unchanged_count: number;
  },
  cfg: ByokConfig,
  onEvent: (ev: CompareEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return streamViaWsOrSse<CompareEvent>(
    "/api/v1/ws/compare/audit",
    "/api/v1/compare/audit",
    body,
    cfg,
    onEvent,
    signal,
  );
}

export function streamFollowup(
  body: {
    contract_type: ContractType;
    clause_text: string;
    audit_summary: string;
    history: { role: "user" | "assistant"; content: string }[];
    question: string;
  },
  cfg: ByokConfig,
  onEvent: (ev: FollowUpEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return streamViaWsOrSse<FollowUpEvent>(
    "/api/v1/ws/followup",
    "/api/v1/followup",
    body,
    cfg,
    onEvent,
    signal,
  );
}

export async function negotiate(
  body: { contract_type: ContractType; clause_text: string; analysis: string },
  cfg: ByokConfig,
): Promise<Negotiation> {
  const res = await fetch("/api/v1/negotiate", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...byokHeaders(cfg),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw await parseApiError(res);
  }
  return (await res.json()) as Negotiation;
}

export async function testByok(cfg: ByokConfig): Promise<ByokTestResult> {
  const res = await fetch("/api/v1/byok/test", {
    method: "POST",
    headers: byokHeaders(cfg),
  });
  if (!res.ok) {
    throw await parseApiError(res);
  }
  return (await res.json()) as ByokTestResult;
}

export async function fetchByokModels(
  baseUrl: string,
  apiKey: string,
): Promise<ByokModelsResult> {
  const res = await fetch("/api/v1/byok/models", {
    method: "POST",
    headers: {
      "X-LLM-Base-URL": baseUrl.trim(),
      "X-LLM-API-Key": apiKey.trim(),
    },
  });
  if (!res.ok) {
    throw await parseApiError(res);
  }
  return (await res.json()) as ByokModelsResult;
}

export async function parseVision(
  files: Blob[],
  cfg: ByokConfig,
): Promise<{ text: string; usage: Usage }> {
  const form = new FormData();
  files.forEach((blob, idx) => {
    const mime = blob.type || "image/jpeg";
    const ext = mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
    form.append("files", blob, `page_${idx + 1}.${ext}`);
  });
  const res = await fetch("/api/v1/parse/vision", {
    method: "POST",
    headers: byokHeaders(cfg),
    body: form,
  });
  if (!res.ok) {
    throw await parseApiError(res);
  }
  return (await res.json()) as { text: string; usage: Usage };
}