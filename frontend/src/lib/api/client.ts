import { fetchEventSource } from "@microsoft/fetch-event-source";
import type {
  AuditEvent,
  ByokTestResult,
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

export function streamAudit(
  body: { text: string; contract_type: ContractType },
  cfg: ByokConfig,
  onEvent: (ev: AuditEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  return streamSse<AuditEvent>("/api/v1/audit", body, cfg, onEvent, signal);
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
  return streamSse<FollowUpEvent>("/api/v1/followup", body, cfg, onEvent, signal);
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
