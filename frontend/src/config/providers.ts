export type ProviderCategory = "cn" | "global" | "custom";

export interface Provider {
  id:
    | "siliconflow"
    | "dashscope"
    | "deepseek"
    | "zhipu"
    | "moonshot"
    | "volcengine"
    | "hunyuan"
    | "minimax"
    | "openai"
    | "gemini"
    | "openrouter"
    | "custom";
  category: ProviderCategory;
  label: string;
  baseUrl: string;
  chatModel: string;
  recommendedChatModels: string[];
  visionModel?: string;
  embedModel?: string;
  signupUrl?: string;
  note?: string;
}

export const PROVIDERS: Provider[] = [
  {
    id: "siliconflow",
    category: "cn",
    label: "硅基流动（SiliconFlow）",
    baseUrl: "https://api.siliconflow.cn/v1",
    chatModel: "Qwen/Qwen2.5-72B-Instruct",
    recommendedChatModels: [
      "Qwen/Qwen2.5-72B-Instruct",
      "Qwen/Qwen2.5-32B-Instruct",
      "deepseek-ai/DeepSeek-V3",
      "deepseek-ai/DeepSeek-R1",
    ],
    visionModel: "Qwen/Qwen3-VL-32B-Instruct",
    embedModel: "BAAI/bge-m3",
    signupUrl: "https://cloud.siliconflow.cn/",
    note: "内置 BAAI/bge-m3 预置静态向量（开启完整 Hybrid RAG）及 Qwen3-VL 扫图",
  },
  {
    id: "dashscope",
    category: "cn",
    label: "阿里云百炼（通义千问 DashScope）",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    chatModel: "qwen-plus",
    recommendedChatModels: ["qwen-plus", "qwen-max", "qwen-turbo", "qwen3-235b-a22b"],
    visionModel: "qwen-vl-plus",
    signupUrl: "https://bailian.console.aliyun.com/",
    note: "当前未预置百炼静态向量，默认自动走增强 BM25（不影响规则校验与 0 编造护栏）",
  },
  {
    id: "deepseek",
    category: "cn",
    label: "DeepSeek 官方",
    baseUrl: "https://api.deepseek.com",
    chatModel: "deepseek-chat",
    recommendedChatModels: ["deepseek-chat", "deepseek-reasoner"],
    signupUrl: "https://platform.deepseek.com/",
    note: "无官方 Embedding/Vision，系统将自动无缝降级为增强 BM25 检索",
  },
  {
    id: "zhipu",
    category: "cn",
    label: "智谱 BigModel（GLM）",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    chatModel: "glm-4-plus",
    recommendedChatModels: ["glm-4-plus", "glm-4-air", "glm-4-flash", "glm-z1-air"],
    visionModel: "glm-4v-plus",
    signupUrl: "https://open.bigmodel.cn/",
    note: "支持 GLM-4V 视觉识别；无预置静态向量时自动走增强 BM25",
  },
  {
    id: "moonshot",
    category: "cn",
    label: "月之暗面（Kimi / Moonshot）",
    baseUrl: "https://api.moonshot.cn/v1",
    chatModel: "moonshot-v1-32k",
    recommendedChatModels: ["moonshot-v1-32k", "moonshot-v1-128k", "kimi-k2-0711-preview"],
    signupUrl: "https://platform.moonshot.cn/",
    note: "长上下文合同解析友好；默认走增强 BM25 检索",
  },
  {
    id: "volcengine",
    category: "cn",
    label: "火山方舟（字节豆包 Ark）",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    chatModel: "doubao-1-5-pro-32k-250115",
    recommendedChatModels: ["doubao-1-5-pro-32k-250115", "deepseek-v3-250324"],
    signupUrl: "https://console.volcengine.com/ark",
    note: "可填写控制台开通的模型 ID 或推理接入点 ID（ep-...）；部分接入点不支持 /models 自动拉取",
  },
  {
    id: "hunyuan",
    category: "cn",
    label: "腾讯混元（Hunyuan）",
    baseUrl: "https://api.hunyuan.cloud.tencent.com/v1",
    chatModel: "hunyuan-turbo",
    recommendedChatModels: ["hunyuan-turbo", "hunyuan-standard", "hunyuan-lite"],
    visionModel: "hunyuan-vision",
    signupUrl: "https://console.cloud.tencent.com/hunyuan",
    note: "腾讯云 OpenAI 兼容接口；自动降级增强 BM25",
  },
  {
    id: "minimax",
    category: "cn",
    label: "MiniMax 开放平台",
    baseUrl: "https://api.minimax.chat/v1",
    chatModel: "MiniMax-Text-01",
    recommendedChatModels: ["MiniMax-Text-01", "abab6.5s-chat"],
    signupUrl: "https://platform.minimaxi.com/",
    note: "长文本窗口表现稳定；自动走增强 BM25",
  },
  {
    id: "openai",
    category: "global",
    label: "OpenAI 官方",
    baseUrl: "https://api.openai.com/v1",
    chatModel: "gpt-4o-mini",
    recommendedChatModels: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1"],
    visionModel: "gpt-4o-mini",
    signupUrl: "https://platform.openai.com/",
    note: "支持 GPT-4o 视觉扫图；填 Key 后可自动拉取账号可用模型",
  },
  {
    id: "gemini",
    category: "global",
    label: "Google Gemini（官方兼容接口）",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    chatModel: "gemini-2.5-flash",
    recommendedChatModels: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    visionModel: "gemini-2.5-flash",
    signupUrl: "https://aistudio.google.com/",
    note: "Gemini 原生多模态，单 Key 同时支持对话与扫描件识别",
  },
  {
    id: "openrouter",
    category: "global",
    label: "OpenRouter（多模型聚合）",
    baseUrl: "https://openrouter.ai/api/v1",
    chatModel: "qwen/qwen-2.5-72b-instruct",
    recommendedChatModels: [
      "qwen/qwen-2.5-72b-instruct",
      "anthropic/claude-3.5-sonnet",
      "openai/gpt-4o-mini",
      "google/gemini-2.5-flash",
    ],
    visionModel: "openai/gpt-4o-mini",
    signupUrl: "https://openrouter.ai/",
    note: "一个 Key 调用 Claude / GPT / Gemini / Qwen / DeepSeek 等数百模型",
  },
  {
    id: "custom",
    category: "custom",
    label: "自定义 OpenAI 兼容端点（OneAPI / Ollama / vLLM）",
    baseUrl: "",
    chatModel: "",
    recommendedChatModels: [],
    note: "公网部署仅允许 HTTPS 地址；本地调试可开启后端 ALLOW_INSECURE_LLM_URLS=true",
  },
];