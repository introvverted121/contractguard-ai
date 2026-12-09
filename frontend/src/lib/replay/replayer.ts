import type { AuditEvent, ContractType } from "../../types/events";

export interface SampleMeta {
  sample_id: string;
  title: string;
  subtitle: string;
  contract_type: ContractType;
}

export interface RecordedEvent {
  t_ms: number;
  event: AuditEvent["event"];
  data: unknown;
}

export interface SampleRecording extends SampleMeta {
  input_text: string;
  recorded_at: string;
  chat_model: string;
  events: RecordedEvent[];
}

export interface ReplayOptions {
  speed?: number;
  maxGapMs?: number;
  signal?: AbortSignal;
}

function waitAbortable(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) {
    return Promise.resolve(!signal?.aborted);
  }
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * 按录制的相对时间戳节奏在本地模拟 SSE 事件流，不消耗任何模型 API Token。
 */
export async function replay(
  sample: SampleRecording,
  onEvent: (event: AuditEvent) => void,
  opts: ReplayOptions = {},
): Promise<void> {
  const speed = opts.speed ?? 1.5;
  const maxGapMs = opts.maxGapMs ?? 800;
  let prevT = 0;

  for (const item of sample.events) {
    if (opts.signal?.aborted) {
      return;
    }
    const rawGap = Math.max(0, item.t_ms - prevT);
    prevT = item.t_ms;
    const delay = Math.min(maxGapMs, Math.round(rawGap / speed));
    const ok = await waitAbortable(delay, opts.signal);
    if (!ok || opts.signal?.aborted) {
      return;
    }
    onEvent({ event: item.event, data: item.data } as AuditEvent);
  }
}
