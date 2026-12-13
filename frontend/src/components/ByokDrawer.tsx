import { useEffect, useMemo, useRef, useState } from "react";
import { PROVIDERS } from "../config/providers";
import { ApiError, fetchByokModels, testByok } from "../lib/api/client";
import type { ByokConfig } from "../lib/byok/store";
import type { ByokModelsResult, ByokTestResult } from "../types/events";
import { RefreshIcon } from "./Icons";

interface ByokDrawerProps {
  open: boolean;
  initialConfig: ByokConfig | null;
  persistent: boolean;
  onSave: (cfg: ByokConfig) => void;
  onClear: () => void;
  onClose: () => void;
}

function defaultForm(initial: ByokConfig | null) {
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
  const lastFetchedSignatureRef = useRef<string>("");

  const [form, setForm] = useState(() => defaultForm(initialConfig));
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ByokTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsResult, setModelsResult] = useState<ByokModelsResult | null>(null);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelFilter, setModelFilter] = useState("");

  useEffect(() => {
    setForm(defaultForm(initialConfig));
  }, [initialConfig]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setTestResult(null);
      setTestError(null);
      setModelsError(null);
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
      setModelPickerOpen(false);
    }
  }, [open]);

  const currentProvider = PROVIDERS.find((p) => p.id === form.providerId);
  const cnProviders = useMemo(() => PROVIDERS.filter((p) => p.category === "cn"), []);
  const globalProviders = useMemo(() => PROVIDERS.filter((p) => p.category === "global"), []);
  const customProviders = useMemo(() => PROVIDERS.filter((p) => p.category === "custom"), []);

  const loadModels = async (baseUrl: string, apiKey: string, opts?: { force?: boolean }) => {
    const cleanUrl = baseUrl.trim();
    const cleanKey = apiKey.trim();
    if (!cleanUrl || cleanKey.length < 8) return;
    const sig = `${cleanUrl}::${cleanKey}`;
    if (!opts?.force && lastFetchedSignatureRef.current === sig && modelsResult) return;
    lastFetchedSignatureRef.current = sig;

    setModelsLoading(true);
    setModelsError(null);
    try {
      const res = await fetchByokModels(cleanUrl, cleanKey);
      setModelsResult(res);
      if (res.supported && res.chat_models.length > 0) {
        setForm((prev) => {
          if (!prev.chatModel.trim()) {
            return { ...prev, chatModel: res.chat_models[0] };
          }
          return prev;
        });
      }
    } catch (err) {
      setModelsResult(null);
      setModelsError(err instanceof ApiError ? err.message : "自动识别模型列表失败，可直接手动填写");
    } finally {
      setModelsLoading(false);
    }
  };

  // 填写或粘贴完 API Key 后防抖自动探测可用模型列表
  useEffect(() => {
    if (!open) return;
    const cleanKey = form.apiKey.trim();
    const cleanUrl = form.baseUrl.trim();
    if (!cleanUrl || cleanKey.length < 12) return;
    const timer = window.setTimeout(() => {
      void loadModels(cleanUrl, cleanKey);
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form.apiKey, form.baseUrl]);

  const chatCandidates = useMemo(() => {
    const fetched = modelsResult?.supported ? modelsResult.chat_models : [];
    const fallback = currentProvider?.recommendedChatModels ?? [];
    const merged: string[] = [];
    for (const id of [...fetched, ...fallback]) {
      if (id && !merged.includes(id)) merged.push(id);
    }
    const q = modelFilter.trim().toLowerCase();
    if (!q) return merged;
    return merged.filter((m) => m.toLowerCase().includes(q));
  }, [modelsResult, currentProvider, modelFilter]);

  const isCurrentModelFetched = Boolean(
    modelsResult?.supported &&
      modelsResult.chat_models.length > 0 &&
      form.chatModel.trim() &&
      modelsResult.chat_models.includes(form.chatModel.trim()),
  );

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
    lastFetchedSignatureRef.current = "";
    setModelsResult(null);
    setModelsError(null);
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

  const hasStaticEmbed = Boolean(
    form.embedModel.trim() &&
      (form.embedModel.trim() === "BAAI/bge-m3" ||
        modelsResult?.indexed_embed_models?.includes(form.embedModel.trim())),
  );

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
          <div>
            <h1 id="byok-drawer-title" className="text-base font-semibold text-slate-900">
              模型服务配置（BYOK）
            </h1>
            <p className="text-[11px] text-slate-500">支持 12 家主流平台与自定义 OpenAI 兼容端点</p>
          </div>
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
              当前处于嵌入隐私环境，配置仅暂存当前会话内存；若需长期保存，建议在新标签页中打开应用。
            </div>
          )}

          <p className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
            API Key 仅保存在您的浏览器，单次请求时经独立加密通道透传至目标模型厂商，契盾服务端绝不落盘、不写日志。
          </p>

          <div>
            <label htmlFor="byok-provider" className="block text-sm font-medium text-slate-700">
              1. 选择大模型服务商
            </label>
            <select
              id="byok-provider"
              value={form.providerId}
              onChange={(e) => handleProviderChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            >
              <optgroup label="国内主流平台">
                {cnProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="海外与聚合平台">
                {globalProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
              <optgroup label="自定义兼容">
                {customProviders.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </optgroup>
            </select>
            {currentProvider?.note && (
              <p className="mt-1.5 text-xs text-slate-500">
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
              2. Base URL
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
            <div className="flex items-center justify-between">
              <label htmlFor="byok-apikey" className="block text-sm font-medium text-slate-700">
                3. API Key（填完自动读取可用模型）
              </label>
              <button
                type="button"
                disabled={modelsLoading || !form.baseUrl.trim() || form.apiKey.trim().length < 8}
                onClick={() => void loadModels(form.baseUrl, form.apiKey, { force: true })}
                className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-40"
              >
                <RefreshIcon className={`h-3 w-3 ${modelsLoading ? "animate-spin" : ""}`} />
                {modelsLoading ? "识别中..." : "读取可用模型"}
              </button>
            </div>
            <div className="mt-1 flex gap-2">
              <input
                id="byok-apikey"
                type={showKey ? "text" : "password"}
                required
                autoFocus
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                onBlur={() => void loadModels(form.baseUrl, form.apiKey)}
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
            {modelsError && (
              <p className="mt-1 text-xs text-red-600">{modelsError}</p>
            )}
            {modelsResult && (
              <p
                className={`mt-1 text-xs ${
                  modelsResult.supported ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {modelsResult.supported
                  ? `已识别 ${modelsResult.chat_models.length} 个对话模型` +
                    (modelsResult.vision_models.length > 0
                      ? ` · ${modelsResult.vision_models.length} 个视觉模型`
                      : "") +
                    (modelsResult.embed_models.length > 0
                      ? ` · ${modelsResult.embed_models.length} 个向量模型`
                      : "")
                  : modelsResult.error}
              </p>
            )}
          </div>

          <div className="relative">
            <div className="flex items-center justify-between">
              <label htmlFor="byok-chat-model" className="block text-sm font-medium text-slate-700">
                4. 对话模型（可点击下拉选或直接手输）
              </label>
              {chatCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setModelFilter("");
                    setModelPickerOpen((o) => !o);
                  }}
                  className="text-xs font-medium text-blue-700 hover:underline"
                >
                  {modelPickerOpen ? "收起列表" : `选择模型 (${chatCandidates.length})`}
                </button>
              )}
            </div>
            <input
              id="byok-chat-model"
              type="text"
              required
              value={form.chatModel}
              onFocus={() => {
                if (chatCandidates.length > 0) setModelPickerOpen(true);
              }}
              onChange={(e) => {
                setForm({ ...form, chatModel: e.target.value });
                setModelFilter(e.target.value);
              }}
              placeholder="Qwen/Qwen2.5-72B-Instruct"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
            {modelsResult?.supported &&
              modelsResult.chat_models.length > 0 &&
              form.chatModel.trim() &&
              !isCurrentModelFetched && (
                <p className="mt-1 text-[11px] text-amber-700">
                  当前填写的「{form.chatModel}」未出现在该 Key 返回的模型列表中，建议从上方下拉列表中挑选或确认模型 ID 拼写。
                </p>
              )}

            {modelPickerOpen && chatCandidates.length > 0 && (
              <div className="mt-1.5 max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 shadow-md">
                <div className="mb-1 flex items-center justify-between px-2 py-0.5 text-[11px] text-slate-500">
                  <span>
                    {modelsResult?.supported ? "账号实时可用模型 + 推荐" : "常用推荐模型"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setModelPickerOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    关闭
                  </button>
                </div>
                <div className="space-y-0.5">
                  {chatCandidates.map((mid) => {
                    const isFetched = modelsResult?.chat_models.includes(mid);
                    const selected = form.chatModel.trim() === mid;
                    return (
                      <button
                        key={mid}
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({ ...prev, chatModel: mid }));
                          setModelFilter("");
                          setModelPickerOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                          selected
                            ? "bg-slate-900 font-medium text-white"
                            : "text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        <span className="truncate font-mono">{mid}</span>
                        <span
                          className={`ml-2 shrink-0 rounded px-1.5 py-0.5 text-[10px] ${
                            selected
                              ? "bg-emerald-500 text-white"
                              : isFetched
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {isFetched ? "实测可用" : "推荐"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <summary className="cursor-pointer text-sm font-medium text-slate-800">
              高级选项：Vision 扫图与 Embedding 向量覆盖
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
                  placeholder="如 Qwen/Qwen3-VL-32B-Instruct 或 gpt-4o-mini"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                {modelsResult?.vision_models && modelsResult.vision_models.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {modelsResult.vision_models.slice(0, 6).map((vm) => (
                      <button
                        key={vm}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, visionModel: vm }))}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-blue-400 hover:text-blue-700"
                      >
                        + {vm}
                      </button>
                    ))}
                  </div>
                )}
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
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <label className="font-medium text-slate-700">
                    Embedding 向量模型（留空则自动降级增强 BM25）
                  </label>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      hasStaticEmbed
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-200 text-slate-700"
                    }`}
                  >
                    {hasStaticEmbed ? "已预置静态向量（混合检索）" : "自动降级增强 BM25"}
                  </span>
                </div>
                <input
                  type="text"
                  value={form.embedModel}
                  onChange={(e) => setForm({ ...form, embedModel: e.target.value })}
                  placeholder="如 BAAI/bge-m3"
                  className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                {modelsResult?.embed_models && modelsResult.embed_models.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {modelsResult.embed_models.slice(0, 6).map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => setForm((prev) => ({ ...prev, embedModel: em }))}
                        className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 hover:border-emerald-500 hover:text-emerald-700"
                      >
                        + {em}
                        {modelsResult.indexed_embed_models.includes(em) ? " ✓预置" : ""}
                      </button>
                    ))}
                  </div>
                )}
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
            <div className="space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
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
              {testResult.error && <div className="text-amber-700">明细：{testResult.error}</div>}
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
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              保存并应用
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}