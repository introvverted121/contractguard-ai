import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ByokDrawer } from "./ByokDrawer";

describe("ByokDrawer model auto-discovery", () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    });
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute("open");
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("fetches and filters models when API key is provided and allows selecting one", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          supported: true,
          chat_models: ["Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3"],
          vision_models: ["Qwen/Qwen3-VL-32B-Instruct"],
          embed_models: ["BAAI/bge-m3"],
          indexed_embed_models: ["BAAI/bge-m3"],
          all_models: ["Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3"],
          error: null,
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const onSave = vi.fn();
    render(
      <ByokDrawer
        open={true}
        initialConfig={null}
        persistent={true}
        onSave={onSave}
        onClear={() => {}}
        onClose={() => {}}
      />,
    );

    const keyInput = screen.getByLabelText(/API Key/);
    fireEvent.change(keyInput, { target: { value: "sk-auto-discover-123456" } });
    fireEvent.blur(keyInput);

    await waitFor(() => {
      expect(screen.getByText(/已识别 2 个对话模型/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /选择模型/ }));
    const dsOption = await screen.findByRole("button", { name: /deepseek-ai\/DeepSeek-V3/ });
    fireEvent.click(dsOption);

    const modelInput = screen.getByLabelText(/对话模型/) as HTMLInputElement;
    expect(modelInput.value).toBe("deepseek-ai/DeepSeek-V3");

    fireEvent.click(screen.getByRole("button", { name: "保存并应用" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        chatModel: "deepseek-ai/DeepSeek-V3",
        apiKey: "sk-auto-discover-123456",
      }),
    );
  });

  test("shows graceful message when provider does not support /models", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            supported: false,
            chat_models: [],
            vision_models: [],
            embed_models: [],
            indexed_embed_models: [],
            all_models: [],
            error: "该服务商接口未开放模型列表，可直接从常用推荐中选择或手动输入模型 ID",
          }),
          { status: 200 },
        ),
      ),
    );

    render(
      <ByokDrawer
        open={true}
        initialConfig={null}
        persistent={true}
        onSave={() => {}}
        onClear={() => {}}
        onClose={() => {}}
      />,
    );

    const keyInput = screen.getByLabelText(/API Key/);
    fireEvent.change(keyInput, { target: { value: "sk-no-models-endpoint-123" } });
    fireEvent.blur(keyInput);

    await waitFor(() => {
      expect(screen.getByText(/未开放模型列表/)).toBeInTheDocument();
    });
  });

  test("shows error message on 401 invalid API key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ code: "invalid_api_key", message: "API Key 无效或无访问权限" }),
          { status: 401 },
        ),
      ),
    );

    render(
      <ByokDrawer
        open={true}
        initialConfig={null}
        persistent={true}
        onSave={() => {}}
        onClear={() => {}}
        onClose={() => {}}
      />,
    );

    const keyInput = screen.getByLabelText(/API Key/);
    fireEvent.change(keyInput, { target: { value: "sk-bad-key-123456" } });
    fireEvent.blur(keyInput);

    await waitFor(() => {
      expect(screen.getByText(/API Key 无效或无访问权限/)).toBeInTheDocument();
    });
  });
});