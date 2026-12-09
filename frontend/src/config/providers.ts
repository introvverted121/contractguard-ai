export interface Provider {
  id: "dashscope" | "siliconflow" | "deepseek" | "custom";
  label: string;
  baseUrl: string;
  chatModel: string;
  visionModel?: string;
  embedModel?: string;
  signupUrl?: string;
  note?: string;
}

export const PROVIDERS: Provider[] = [
  {
    id: "siliconflow",
    label: "硅基流动（SiliconFlow）",
    baseUrl: "https://api.siliconflow.cn/v1",
    chatModel: "Qwen/Qwen2.5-72B-Instruct",
    visionModel: "Qwen/Qwen3-VL-32B-Instruct",
    embedModel: "BAAI/bge-m3",
    signupUrl: "https://cloud.siliconflow.cn/",
    note: "支持混合检索（bge-m3）与多模态扫图解析（Qwen3-VL-32B-Instruct）",
  },
  {
    id: "dashscope",
    label: "阿里云百炼（DashScope）",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    chatModel: "qwen-plus",
    visionModel: "qwen-vl-plus",
    embedModel: "text-embedding-v3",
    signupUrl: "https://bailian.console.aliyun.com/",
    note: "新用户含免费额度，支持百炼 text-embedding-v3 向量检索与 Qwen-VL",
  },
  {
    id: "deepseek",
    label: "DeepSeek 官方（单 Key 降级演示）",
    baseUrl: "https://api.deepseek.com",
    chatModel: "deepseek-chat",
    signupUrl: "https://platform.deepseek.com/",
    note: "无官方 Embedding/Vision，系统将自动无缝降级为增强 BM25 检索",
  },
  {
    id: "custom",
    label: "自定义 OpenAI 兼容端点",
    baseUrl: "",
    chatModel: "",
    note: "公网部署仅允许 HTTPS 地址；本地调试可开启后端 ALLOW_INSECURE_LLM_URLS=true",
  },
];
