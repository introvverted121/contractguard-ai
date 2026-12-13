import type { ClauseChangeInput, CompareEvent, ContractType } from "../../types/events";
import type { ReplayOptions } from "./replayer";

export interface CompareRecordedEvent {
  t_ms: number;
  event: CompareEvent["event"];
  data: unknown;
}

export interface CompareSampleRecording {
  sample_id: string;
  title: string;
  subtitle: string;
  contract_type: ContractType;
  v1_text: string;
  v2_text: string;
  changes: ClauseChangeInput[];
  unchanged_count: number;
  recorded_at: string;
  chat_model: string;
  events: CompareRecordedEvent[];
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
 * 按录制时间戳在本地回放 V1 vs V2 合同对比 SSE 事件流（0 Token）。
 */
export async function replayCompare(
  sample: CompareSampleRecording,
  onEvent: (event: CompareEvent) => void,
  opts: ReplayOptions = {},
): Promise<void> {
  const speed = opts.speed ?? 1.5;
  const maxGapMs = opts.maxGapMs ?? 700;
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
    onEvent({ event: item.event, data: item.data } as CompareEvent);
  }
}