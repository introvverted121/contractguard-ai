import { describe, expect, test } from "vitest";
import { byokHeaders, createByokStore, type ByokConfig } from "./store";

const baseCfg: ByokConfig = {
  providerId: "siliconflow",
  baseUrl: "https://api.siliconflow.cn/v1",
  apiKey: "sk-test-12345678",
  chatModel: "Qwen/Qwen2.5-72B-Instruct",
};

describe("byok store and headers", () => {
  test("falls back to memory when storage throws", () => {
    const broken = {
      setItem() {
        throw new Error("denied");
      },
      getItem() {
        return null;
      },
      removeItem() {},
    } as unknown as Storage;

    const store = createByokStore(broken);
    expect(store.persistent).toBe(false);
    store.save(baseCfg);
    expect(store.load()).toEqual(baseCfg);
    store.clear();
    expect(store.load()).toBeNull();
  });

  test("persists with working storage", () => {
    window.localStorage.clear();
    const store = createByokStore(window.localStorage);
    expect(store.persistent).toBe(true);
    store.save(baseCfg);
    expect(createByokStore(window.localStorage).load()).toEqual(baseCfg);
    store.clear();
    expect(createByokStore(window.localStorage).load()).toBeNull();
  });

  test("headers omit empty optional groups", () => {
    expect(
      byokHeaders({
        ...baseCfg,
        vision: undefined,
        embed: { model: "BAAI/bge-m3" },
      }),
    ).toEqual({
      "X-LLM-Base-URL": baseCfg.baseUrl,
      "X-LLM-API-Key": baseCfg.apiKey,
      "X-LLM-Chat-Model": baseCfg.chatModel,
      "X-Embed-Model": "BAAI/bge-m3",
    });
  });

  test("headers include full optional overrides when provided", () => {
    expect(
      byokHeaders({
        ...baseCfg,
        vision: {
          baseUrl: "https://vision.example.com/v1",
          apiKey: "sk-vision-key",
          model: "Qwen/Qwen3-VL-32B-Instruct",
        },
        embed: {
          baseUrl: "https://embed.example.com/v1",
          apiKey: "sk-embed-key",
          model: "BAAI/bge-m3",
        },
      }),
    ).toEqual({
      "X-LLM-Base-URL": baseCfg.baseUrl,
      "X-LLM-API-Key": baseCfg.apiKey,
      "X-LLM-Chat-Model": baseCfg.chatModel,
      "X-Vision-Base-URL": "https://vision.example.com/v1",
      "X-Vision-API-Key": "sk-vision-key",
      "X-Vision-Model": "Qwen/Qwen3-VL-32B-Instruct",
      "X-Embed-Base-URL": "https://embed.example.com/v1",
      "X-Embed-API-Key": "sk-embed-key",
      "X-Embed-Model": "BAAI/bge-m3",
    });
  });
});
