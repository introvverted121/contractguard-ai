# ContractGuard AI（契盾 AI）页面包装升级、流式防缓冲、自动模型识别与合同修订对比设计文档

> 本文档更新于 **2026-12-13**，面向 **ContractGuard AI（契盾 AI）** 作品集包装、魔搭创空间线上体验提升与核心功能闭环扩展。

---

## 1. 意图与背景（Why）

ContractGuard AI 已完成 Week 1~4 核心后端引擎与魔搭创空间部署（27 份消融评测 `v2_full` F1 = 1.0000、最终法条编造率 = 0.0000、负样本误报率 = 0.0000），但在门面包装、线上交互与使用闭环上仍有明显提升空间：

1. **视觉与首屏包装偏工程原型**：缺少统一品牌标识、首屏定位主张与可溯源工程背书，进入页直接是平铺表单；
2. **线上魔搭创空间 `*.ms.show` 反代存在 SSE 缓冲**：用户填入真实 Key 提交审查后，右侧风险卡片会在末尾一次性弹出而非逐条流式展示；
3. **BYOK 模型选择不够友好**：预设厂商偏少，缺少国内主流平台（智谱/Kimi/火山方舟/腾讯混元/MiniMax）与主流海外/聚合平台（Gemini/OpenRouter），且填完 API Key 后不能自动读取可用模型列表；
4. **缺少“改后核验”闭环**：用户拿到审查结论和协商话术、对方发回修改版 V2 后，缺少直观的「V1 vs V2 修订防暗坑」对比与仅针对变动条款的增量 AI 复审能力；
5. **工作台与移动端细节**：缺少 4 阶段实时流水线进度条、风险等级筛选、窄屏双 Tab 联动切换、打印/存 PDF 报告及待谈清单复制。

本次升级同时服务**技术面试官（30 秒内通过魔搭 iframe 感知产品完成度与 AI 工程深度）**与**真实签约用户（应届生/打工人在桌面与手机端避坑）**。

---

## 2. 目标、非目标与反目标

### 2.1 Goals（目标）
1. **统一现代法务科技风设计体系**：深墨蓝品牌锚点 + 护盾翡翠绿校验语义 + 清爽亮底，新增自定义 SVG 护盾 Logo 与 Favicon、共享 `AppShell`（`合同审查 /` · `合同对比 /compare` · `评测基准 /eval` + 全站共享 BYOK 状态与抽屉 + 固定免责声明）。
2. **紧凑产品型首页 Hero（~180–210px）**：适配魔搭创空间嵌入 iframe，一屏内同时展示品牌主张、4 项可溯源工程指标（直达 `/eval`）与 4+1 0-Key 离线演示画廊；导入区支持 PDF/DOCX/图片拖拽上传。
3. **抗魔搭反代缓冲双通道流式传输**：新增无状态 WebSocket 主推通道（`/api/v1/ws/audit`、`/api/v1/ws/compare/audit`、`/api/v1/ws/followup`）绕开 HTTP 代理缓冲，同时加固原有 SSE 响应头与 4KB 首包 comment padding；前端 WS 优先，仅在未收业务事件且非显式应用错误前无缝降级 SSE。
4. **12 厂商预设 + 填 Key 自动识别模型**：扩充国内主流 8 家与海外/聚合 4 项预设（修正阿里云百炼向量提示口径），新增 `POST /api/v1/byok/models` 自动探测并分类 Chat/Vision/Embedding 模型，前端升级为可搜索下拉组合框 + 自由手输。
5. **合同修订防暗坑对比模式（`/compare`）**：本地毫秒级四级中文条款对齐 + 字符级红删绿增 Diff + 双文档共享映射表 PII 脱敏 + 后端独立增量模块 `comparator.py`（≤ 350 行）& `/api/v1/compare/audit`（全量 V2 提 `GlobalFacts` 保真跨条款规则，仅并发精审变更条款，标注 `new_trap` / `risk_persists` / `risk_resolved` / `neutral` 并统计省 Token 比例）+ 1 组硅基流动真实录制的 0-Key 对比演示对 + 结果页一键带入 V1 跳转 `/compare`。
6. **工作台、移动端与 `/eval` 升级**：4 阶段流水线进度条、风险筛选胶囊、窄屏 `< lg` 粘性「风险分析 / 脱敏原文」双 Tab 自动联动、原生 `@media print` 打印/存 PDF、待谈清单复制、`/eval` 消融增幅徽章与迭代时间轴。

### 2.2 Non-Goals（本轮不做）
- 不预计算阿里云百炼 `text-embedding-v3` 静态向量（本地未配 `DASHSCOPE_API_KEY`）。
- 不做「两份完全不同合同（如 Offer A vs Offer B）」的横向 PK 模式。
- 不引入第三方图标/图表/Diff/PDF 重型依赖，不做服务端或浏览器本地合同历史持久化。
- 不改动原有 6 大核心后端模块的行数与架构红线，不改动 27 份 Eval 数据集与基准。

### 2.3 Anti-Goals（不可接受的失败）
- 未经本地脱敏的原始 PII 离开浏览器，或明文 API Key 出现在 URL query、日志、磁盘、SSE/WS、Trace 或录制 JSON 中。
- Hero 过大将 0-Key 演示挤出魔搭 iframe 首屏，或做成廉价紫黑霓虹“AI 套壳风”。
- 增量复审因只审局部变动条款而漏算跨条款确定性规则（如改了合同期限却没改试用期），或 `internship` 身份误援引《劳动合同法》第 19/20 条。
- WS 失败降级导致已扣费请求被重放两次，或打印/导出报告缺失固定免责声明。

---

## 3. 硬性约束
- 全部回复、UI 文案、注释、文档与提交信息使用**简体中文**；代码标识符使用英文。
- 后端禁止引入 LangChain / LlamaIndex / LangGraph；原有 6 大核心模块与新增 `comparator.py` 单文件均 **≤ 350 行**。
- 安全红线：BYOK 仅经 HTTP Header 或 WebSocket 首帧透传，无状态零留存；所有外部模型端点强制走 `app/security/ssrf.py::validate_base_url`；日志继续过 `SecretRedactingFilter`；复用 `audit_semaphore` 限流。
- 固定免责声明文案一字不改地保留在所有页面底部、`.md` 导出首行、待谈清单与 `@media print` 报告中：
  > 本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。

---

## 4. 方案对比与决策
- **方案 A（已选定）**：共享 `AppShell` + 零新增重依赖手写条款/字符 Diff + 后端独立 `comparator.py`（SSE + WS）+ WS 优先防缓冲双通道 + `POST /api/v1/byok/models` 自动模型发现。
- **方案 B（放弃）**：后端复用 `/api/v1/audit` 仅传拼接变更片段——丢失 V1 vs V2 化解/暗改判定语义，且局部文本导致跨条款 `GlobalFacts` 丢失引发规则漏算。
- **方案 C（放弃）**：引入第三方图标/图表/Diff 库并持久化本地对比历史——增大打包体积影响魔搭首屏，且持久化合同历史违背零留存定位。

---

## 5. 详细技术规格

### 5.1 全局视觉体系与共享壳层（`AppShell` + `ByokContext`）
- 自定义轻量 SVG 护盾标志与内联图标集（`Icons.tsx`，装饰图标统一 `aria-hidden="true"`）+ `frontend/public/favicon.svg`。
- `ByokContext.tsx` 挂载于 `App.tsx`，供 `/`, `/compare`, `/eval` 共享配置与单个 `ByokDrawer`（无 Provider 时优雅降级为安全默认值，兼容独立组件单元测试）。
- `AppShell.tsx`：粘性顶栏 `<header>` + `<nav aria-label="主导航">` 三主链接（`合同审查 /`、`合同对比 /compare`、`评测基准 /eval`，使用 `aria-current="page"` 加底边/描边指示）+ 全局 BYOK 状态按钮 + 动态 `document.title` + 底部 `<Disclaimer />`。
- `index.css`：将 `.clause-flash` 等微动效置入 `@media (prefers-reduced-motion: no-preference)`；新增 `@media print` 专业报告排版规则（隐藏 `.no-print` 交互区、防卡片撕裂 `break-inside: avoid`、强制展示免责声明）。

### 5.2 首页包装与导入体验（`/`）
- 紧凑型 `HeroBanner.tsx`（仅 `stage === "input"` 渲染，桌面高 ~190px）：品牌主张、双 CTA（「体验 0-Key 演示」+「V1/V2 修订防暗坑对比」）、4 项可溯源工程背书徽章直达 `/eval`、3 步隐私链路条。
- `SampleGallery.tsx`：4 份审查样例 + 1 张「改前 V1 vs 改后 V2 修订防暗坑对比」0-Key 演示入口卡（跳转 `/compare?demo=compare_rental_v1_v2`）。
- `InputPanel.tsx`：PDF/DOCX/图片上传区支持原生 Drag & Drop 拖放高亮与一键清空。

### 5.3 审查工作台、移动端双 Tab 与导出升级（`WorkspacePage`）
- `AuditProgressBar.tsx`：纯基于 `AuditState` 推导 4 阶段实时进度条（`role="progressbar"`）。
- `ResultPanel.tsx`：顶部风险筛选胶囊（`全部` / `高风险` / `中风险` / `低风险` / `缺失必备`），原文定位隐藏卡片时自动切回全部。
- 窄屏（`< lg`）粘性 `role="tablist"` 双 Tab（`风险分析 (N)` / `脱敏合同全文`，支持方向键切换；点定位原文自动切全文并滚动高亮，点原文条款自动切风险卡片并滚动聚焦）。
- `SummaryBar.tsx`：新增 **`打印 / 存为 PDF`**、`复制待谈清单`（`exportNegotiationChecklist()`）与 **`导入改后 V2 核验 →`**（经路由 `location.state` 内存带入 `{ v1Text, v1AlreadyRedacted, customTerms, enabledKinds, contractType, sourceTitle }` 跳转 `/compare`）。

### 5.4 合同对比模式（`/compare` + `comparator.py`）
- `frontend/src/lib/compare/diff.ts`：四级中文条款切分 + 条号锚点 + LCS 与 bigram Jaccard（≥ 0.35）保序对齐 + 字符/分块级 LCS Diff。
- `frontend/src/lib/pii/redact.ts`：新增 `redactPair(v1, v2, enabledKinds, customTerms)`，双文档共享同一占位符映射与编号计数器，避免后部未变条款编号漂移产生假 Diff。
- `backend/app/core/comparator.py`（≤ 350 行）+ `routes_compare.py`（`POST /api/v1/compare/audit`）：
  - 对 V2 全文提取 `GlobalFacts` 与运行 `run_rules()`；
  - 通过直接 `clause_ids`、反查 `finding.inputs` → `facts.fact_sources` 与删除补偿条款规则完成跨条款归因，将变动诱发的规则绑定到对应 `change_id`；无关存量规则放 `compare_triage.unbound_rule_findings` 由顶部警示横幅展示；
  - 12 条上限内全部变动条款均进并发精审（不由 Stage 1 跳过微小改动，杜绝一字暗改漏检），超 12 条部分进 `skipped_change_ids`（前端支持勾选 ≤ 12 条或一键转 `/` 全量审查）；
  - 复用 `HybridRetriever`、`verify`、`finalize`（并强化 `statute`/`judicial_interpretation` 高/中危规则命中时不得判 `risk_resolved`/`neutral`），按 `asyncio.as_completed` 实时推 `change_result` 与 `compare_summary`（含 `estimated_saved_pct`）。
- 新增 `backend/scripts/record_compare_sample.py`，使用硅基流动真实录制 `frontend/public/samples/compare_rental_v1_v2.json`。

### 5.5 `/eval` 看板升级
- 纳入 `AppShell`；顶部增加深墨蓝摘要 Banner 与 Baseline → v2_full 4 项关键跃升徽章；迭代记录升级为时间轴卡片，表格补齐 `<th scope="col">`，完全兼容既有 `EvalPage.test.tsx`。

### 5.6 抗代理缓冲双通道流式传输
- 后端新增 `backend/app/api/routes_ws.py`（`WS /api/v1/ws/audit`、`WS /api/v1/ws/compare/audit`、`WS /api/v1/ws/followup`），经首帧 JSON 传 `{ auth, payload }`（绝不进 URL），复用 SSRF 校验、并发信号量与 15 秒周期 `ping` 心跳；
- 原有及新增 SSE 路由补充 `Cache-Control: no-cache, no-transform`、`Content-Encoding: identity`、`Connection: keep-alive` 与首包 4KB comment 冲刷缓冲；
- 前端 `client.ts` 采用 `streamViaWsOrSse`：WS 优先，仅在未收任何业务事件且非用户中止/非显式应用错误（401/400/429）时无缝降级到加固 SSE。

### 5.7 12 厂商预设与自动模型发现
- `providers.ts` 扩充至 12 项（硅基流动、阿里云百炼、DeepSeek、智谱 BigModel、月之暗面 Kimi、火山方舟豆包、腾讯混元、MiniMax、OpenAI、Google Gemini、OpenRouter、自定义端点），修正阿里云百炼默认清空 `embedModel` 并如实标注当前降级增强 BM25。
- 新增 `POST /api/v1/byok/models`（走后端代理绕过 CORS 并强制 SSRF 校验），自动拉取并分类 `chat_models`、`vision_models`、`embed_models` 与 `indexed_embed_models`；上游不支持 `/models` 时返回 `supported: false` 优雅降级。
- `ByokDrawer.tsx` 支持填 Key 后自动拉取模型，升级为可搜索推荐组合框 + 自由手输，不强行覆盖已有自定义配置。

---

## 6. 已拍板的关键工程边界（4 项）
1. **跨条款规则归因**：通过 `finding.inputs` 反查 `facts.fact_sources` 绑定至改动触发源 `change_id`，不改动 `rule_tools.py` 与 27 份 Eval 基线。
2. **双文档共享 PII 脱敏**：`redactPair(v1, v2)` 共用占位符映射表，`/compare` 默认开启共享脱敏直接出 Diff。
3. **防一字暗改与 >12 条变动策略**：后端 12 条上限内全部精审，不让 Stage 1 跳过微调；前端超 12 条时提供最多 12 条勾选框 + 一键改走全量审查引导。
4. **百炼预设诚实口径**：暂不预置百炼 `.npz`，明确提示自动降级增强 BM25，高级选项仍允许手动覆盖。
