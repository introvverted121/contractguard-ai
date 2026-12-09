import { afterEach, describe, expect, test, vi } from "vitest";
import { replay, type SampleRecording } from "./replayer";

describe("offline sample replayer", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("replay emits all events in order with capped gaps", async () => {
    vi.useFakeTimers();
    const got: string[] = [];
    const sample = {
      sample_id: "demo",
      title: "演示",
      subtitle: "副标题",
      contract_type: "rental",
      input_text: "合同正文",
      recorded_at: "2026-12-09T00:00:00Z",
      chat_model: "fake",
      events: [
        { t_ms: 0, event: "meta", data: {} },
        { t_ms: 10000, event: "done", data: {} },
      ],
    } as unknown as SampleRecording;

    const p = replay(sample, (e) => got.push(e.event), { maxGapMs: 800, speed: 1 });
    await vi.advanceTimersByTimeAsync(800);
    await p;
    expect(got).toEqual(["meta", "done"]);
  });

  test("abort cancels pending replay events", async () => {
    vi.useFakeTimers();
    const got: string[] = [];
    const ac = new AbortController();
    const sample = {
      sample_id: "demo",
      title: "演示",
      subtitle: "副标题",
      contract_type: "rental",
      input_text: "合同正文",
      recorded_at: "2026-12-09T00:00:00Z",
      chat_model: "fake",
      events: [
        { t_ms: 0, event: "meta", data: {} },
        { t_ms: 500, event: "clauses", data: { normalized_text: "", clauses: [] } },
        { t_ms: 1000, event: "done", data: {} },
      ],
    } as unknown as SampleRecording;

    const p = replay(sample, (e) => got.push(e.event), {
      maxGapMs: 800,
      speed: 1,
      signal: ac.signal,
    });
    await vi.advanceTimersByTimeAsync(100);
    ac.abort();
    await vi.advanceTimersByTimeAsync(2000);
    await p;
    expect(got).toEqual(["meta"]);
  });
});
