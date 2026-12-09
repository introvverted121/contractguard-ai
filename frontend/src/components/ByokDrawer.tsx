import { useEffect, useRef, useState } from "react";
import { PROVIDERS } from "../config/providers";
import { ApiError, testByok } from "../lib/api/client";
import type { ByokConfig } from "../lib/byok/store";
import type { ByokTestResult } from "../types/events";

interface ByokDrawerProps {
  open: boolean;
  initialConfig: ByokConfig | null;
  persistent: boolean;
  onSave: (cfg: ByokConfig) => void;
  onClear: () => void;
  onClose: () => void;
}

function defaultForm(initial: ByokConfig | null): {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  chatModel: string;
  visionModel: string;
  visionBaseUrl: string;
  visionApiKey: string;
  embedModel: string;
  embedBaseUrl: string;
  embedApiKey: string;
} {
  if (initial) {
    return {
      providerId: initial.providerId,
      baseUrl: initial.baseUrl,
      apiKey: initial.apiKey,
      chatModel: initial.chatModel,
      visionModel: initial.vision?.model ?? "",
      visionBaseUrl: initial.vision?.baseUrl ?? "",
      visionApiKey: initial.vision?.apiKey ?? "",
      embedModel: initial.embed?.model ?? "",
      embedBaseUrl: initial.embed?.baseUrl ?? "",
      embedApiKey: initial.embed?.apiKey ?? "",
    };
  }
  const preset = PROVIDERS[0];
  return {
    providerId: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: "",
    chatModel: preset.chatModel,
    visionModel: preset.visionModel ?? "",
    visionBaseUrl: "",
    visionApiKey: "",
    embedModel: preset.embedModel ?? "",
    embedBaseUrl: "",
    embedApiKey: "",
  };
}

export function ByokDrawer({
  open,
  initialConfig,
  persistent,
  onSave,
  onClear,
  onClose,
}: ByokDrawerProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);

  const [form, setForm] = useState(() => defaultForm(initialConfig));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ByokTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  useEffect(() => {
    setForm(defaultForm(initialConfig));
  }, [initialConfig]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setTestResult(null);
      setTestError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const currentProvider = PROVIDERS.find((p) => p.id === form.providerId);

  const buildConfig = (): ByokConfig => {
    const cfg: ByokConfig = {
      providerId: form.providerId,
      baseUrl: form.baseUrl.trim(),
      apiKey: form.apiKey.trim(),
      chatModel: form.chatModel.trim(),
    };
    if (form.visionModel.trim()) {
      cfg.vision = {
        model: form.visionModel.trim(),
        ...(form.visionBaseUrl.trim() ? { baseUrl: form.visionBaseUrl.trim() } : {}),
        ...(form.visionApiKey.trim() ? { apiKey: form.visionApiKey.trim() } : {}),
      };
    }
    if (form.embedModel.trim()) {
      cfg.embed = {
        model: form.embedModel.trim(),
        ...(form.embedBaseUrl.trim() ? { baseUrl: form.embedBaseUrl.trim() } : {}),
        ...(form.embedApiKey.trim() ? { apiKey: form.embedApiKey.trim() } : {}),
      };
    }
    return cfg;
  };

  const handleProviderChange = (providerId: string) => {
    const p = PROVIDERS.find((item) => item.id === providerId);
    if (!p) return;
    setForm((prev) => ({
      ...prev,
      providerId: p.id,
      baseUrl: p.baseUrl,
      chatModel: p.chatModel,
      visionModel: p.visionModel ?? "",
      embedModel: p.embedModel ?? "",
    }));
    setTestResult(null);
    setTestError(null);
  };

  const handleTest = async () => {
    const cfg = buildConfig();
    if (!cfg.baseUrl || !cfg.apiKey || !cfg.chatModel) {
      setTestError("请先填写 BaseURL、API Key 和对话模型名称。");
      return;
    }
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      const res = await testByok(cfg);
      setTestResult(res);
    } catch (err) {
      setTestError(
        err instanceof ApiError ? err.message : "连通性测试请求失败，请检查网络或配置。",
      );
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cfg = buildConfig();
    if (!cfg.baseUrl || !cfg.apiKey || !cfg.chatModel) {
      setTestError("请填写完整 BaseURL、API Key 与对话模型。");
      return;
    }
    onSave(cfg);
    onClose();
  };

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const el = dialogRef.current;
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="byok-drawer-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={onClose}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isOutside(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isOutside(e)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className="m-0 ml-auto h-full max-h-none w-full max-w-lg border-l border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h1 id="byok-drawer-title" className="text-lg font-semibold text-slate-900">
            模型服务配置（BYOK）
          </h1>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭配置抽屉"
            className="rounded-md px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            关闭
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!persistent && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
              当前环境无法本地保存，请在新标签页打开以保存配置（本次仍可在当前会话内存中使用）。
            </div>
          )}

          <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            Key 仅保存在当前浏览器，请求时直接转发给你选择的模型服务，服务端不记录。
          </p>

          <div>
            <label htmlFor="byok-provider" className="block text-sm font-medium text-slate-700">
              服务商预设
            </label>
            <select
              id="byok-provider"
              value={form.providerId}
              onChange={(e) => handleProviderChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            >
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            {currentProvider?.note && (
              <p className="mt-1 text-xs text-slate-500">
                {currentProvider.note}
                {currentProvider.signupUrl && (
                  <>
                    {" · "}
                    <a
                      href={currentProvider.signupUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-blue-600 underline"
                    >
                      控制台申请额度
                    </a>
                  </>
                )}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="byok-baseurl" className="block text-sm font-medium text-slate-700">
              Base URL
            </label>
            <input
              id="byok-baseurl"
              type="url"
              required
              value={form.baseUrl}
              onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
              placeholder="https://api.siliconflow.cn/v1"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="byok-apikey" className="block text-sm font-medium text-slate-700">
              API Key
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="byok-apikey"
                type={showKey ? "text" : "password"}
                required
                autoFocus
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder="sk-..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((s) => !s)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-700 hover:bg-slate-50"
              >
                {showKey ? "隐藏" : "显示"}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="byok-chat-model" className="block text-sm font-medium text-slate-700">
              对话模型（Chat Model）
            </label>
            <input
              id="byok-chat-model"
              type="text"
              required
              value={form.chatModel}
              onChange={(e) => setForm({ ...form, chatModel: e.target.value })}
              placeholder="Qwen/Qwen2.5-72B-Instruct"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-800">
              高级选项：Vision 视觉与 Embedding 向量覆盖
            </summary>
            <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700">
                  Vision 视觉模型（用于扫图/拍照合同识别，留空则禁用扫图）
                </label>
                <input
                  type="text"
                  value={form.visionModel}
                  onChange={(e) => setForm({ ...form, visionModel: e.target.value })}
                  placeholder="如 Qwen/Qwen3-VL-32B-Instruct"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={form.visionBaseUrl}
                    onChange={(e) => setForm({ ...form, visionBaseUrl: e.target.value })}
                    placeholder="独立 Vision BaseURL（可选）"
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="password"
                    value={form.visionApiKey}
                    onChange={(e) => setForm({ ...form, visionApiKey: e.target.value })}
                    placeholder="独立 Vision Key（可选）"
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700">
                  Embedding 向量模型（留空则自动降级为增强 BM25 检索）
                </label>
                <input
                  type="text"
                  value={form.embedModel}
                  onChange={(e) => setForm({ ...form, embedModel: e.target.value })}
                  placeholder="如 BAAI/bge-m3 或 text-embedding-v3"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={form.embedBaseUrl}
                    onChange={(e) => setForm({ ...form, embedBaseUrl: e.target.value })}
                    placeholder="独立 Embed BaseURL（可选）"
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                  <input
                    type="password"
                    value={form.embedApiKey}
                    onChange={(e) => setForm({ ...form, embedApiKey: e.target.value })}
                    placeholder="独立 Embed Key（可选）"
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
              </div>
            </div>
          </details>

          {testError && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              测试失败：{testError}
            </div>
          )}

          {testResult && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
              <div>对话模型连通：{testResult.chat_ok ? "正常 ✓" : "失败 ✗"}</div>
              <div>
                向量检索测试：
                {testResult.embed_ok === null
                  ? "未配置（将自动降级为增强 BM25）"
                  : testResult.embed_ok
                    ? "正常 ✓"
                    : "失败（审查时自动降级为增强 BM25）"}
              </div>
              <div>视觉扫图能力：{testResult.vision_configured ? "已配置 ✓" : "未配置"}</div>
              <div>将使用的检索模式：{testResult.retrieval_mode}</div>
              {testResult.error && (
                <div className="text-amber-700">明细：{testResult.error}</div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
            <div className="flex gap-2">
              <button
                type="button"
                disabled={testing}
                onClick={handleTest}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {testing ? "测试中..." : "连通性测试"}
              </button>
              {initialConfig && (
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    onClose();
                  }}
                  className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                >
                  清除配置
                </button>
              )}
            </div>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              保存并应用
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
