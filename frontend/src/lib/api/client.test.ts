import { afterEach, describe, expect, test, vi } from "vitest";
import type { ByokConfig } from "../byok/store";
import { ApiError, fetchByokModels, streamViaWsOrSse } from "./client";

const CFG: ByokConfig = {
  providerId: "siliconflow",
  baseUrl: "https://api.siliconflow.cn/v1",
  apiKey: "sk-test-client-123456",
  chatModel: "Qwen/Qwen2.5-72B-Instruct",
};

describe("client WS+SSE transport and models discovery", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("falls back to SSE when WebSocket fails before receiving any business event", async () => {
    class MockWsFailHandshake {
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      constructor() {
        queueMicrotask(() => {
          this.onerror?.();
        });
      }
      send() {}
      close() {}
    }
    vi.stubGlobal("WebSocket", MockWsFailHandshake);

    const encoder = new TextEncoder();
    const bodyStream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode("event: meta\ndata: {\"ok\":true}\n\nevent: done\ndata: {}\n\n"));
        controller.close();
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(bodyStream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const events: { event: string; data: unknown }[] = [];
    await streamViaWsOrSse(
      "/api/v1/ws/audit",
      "/api/v1/audit",
      { text: "x", contract_type: "rental" },
      CFG,
      (ev) => events.push(ev),
      new AbortController().signal,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(events.map((e) => e.event)).toEqual(["meta", "done"]);
  });

  test("does NOT fall back to SSE when WS drops AFTER receiving a business event", async () => {
    class MockWsDropMidStream {
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      constructor() {
        queueMicrotask(() => {
          this.onopen?.();
        });
      }
      send() {
        queueMicrotask(() => {
          this.onmessage?.({ data: JSON.stringify({ event: "meta", data: { request_id: "1" } }) });
          this.onclose?.({ code: 1006 });
        });
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", MockWsDropMidStream);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const events: { event: string }[] = [];
    await expect(
      streamViaWsOrSse(
        "/api/v1/ws/audit",
        "/api/v1/audit",
        { text: "x", contract_type: "rental" },
        CFG,
        (ev) => events.push(ev),
        new AbortController().signal,
      ),
    ).rejects.toThrow("ws_closed_before_done");
    expect(events).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("does NOT fall back to SSE on fatal auth error frame", async () => {
    class MockWsAuthErr {
      onopen: (() => void) | null = null;
      onmessage: ((e: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: ((e: { code: number }) => void) | null = null;
      constructor() {
        queueMicrotask(() => {
          this.onopen?.();
        });
      }
      send() {
        queueMicrotask(() => {
          this.onmessage?.({
            data: JSON.stringify({
              event: "error",
              data: { code: "byok_missing", message: "缺 Key", fatal: true },
            }),
          });
        });
      }
      close() {}
    }
    vi.stubGlobal("WebSocket", MockWsAuthErr);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      streamViaWsOrSse(
        "/api/v1/ws/audit",
        "/api/v1/audit",
        {},
        CFG,
        () => {},
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("fetchByokModels sends base url and api key headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          supported: true,
          chat_models: ["Qwen/Qwen2.5-72B-Instruct"],
          vision_models: [],
          embed_models: [],
          indexed_embed_models: [],
          all_models: ["Qwen/Qwen2.5-72B-Instruct"],
          error: null,
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const res = await fetchByokModels("https://api.siliconflow.cn/v1", "sk-123");
    expect(res.supported).toBe(true);
    expect(res.chat_models).toEqual(["Qwen/Qwen2.5-72B-Instruct"]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/byok/models",
      expect.objectContaining({
        method: "POST",
        headers: {
          "X-LLM-Base-URL": "https://api.siliconflow.cn/v1",
          "X-LLM-API-Key": "sk-123",
        },
      }),
    );
  });
});