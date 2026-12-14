---
title: ContractGuard AI（契盾 AI）
emoji: 🛡️
colorFrom: slate
colorTo: emerald
sdk: docker
app_port: 7860
pinned: false
license: mit
---

# ContractGuard AI（契盾 AI）

[![CI](https://github.com/introvverted121/contractguard-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/introvverted121/contractguard-ai/actions/workflows/ci.yml)
[![ModelScope Studio](https://img.shields.io/badge/ModelScope-在线体验-10b981?style=flat-square)](https://www.modelscope.cn/studios/Introverted/ContractGuardAI)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=flat-square)](LICENSE)
[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white)](backend/pyproject.toml)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)](frontend/package.json)
[![Eval F1](https://img.shields.io/badge/Eval%20F1-100.0%25-16a34a?style=flat-square)](backend/eval/reports/eval_report.md)
[![Hallucination](https://img.shields.io/badge/最终法条编造-0.0%25-16a34a?style=flat-square)](backend/eval/reports/eval_report.md)

> 面向应届生与职场打工人的**租房合同 / 正式劳动合同 / 在校生实习协议**签约前避坑审查与修订防暗坑核验 Agent：浏览器本地解析与 PII 脱敏、法条级 Hybrid RAG、确定性三域规则引擎、程序化 Citation Verifier（0% 法条编造）、V1 vs V2 增量防暗坑对比及全链路 LLM Eval 回归基准。

---

## 在线体验与零门槛演示

- **魔搭创空间公网地址**：https://www.modelscope.cn/studios/Introverted/ContractGuardAI （国内 HTTPS 免登录直连，全屏模式：`?mode=full`，端口 `7860`）
- **4+1 零 Key 离线回放**：无需配置任何 API Key，首页内置 **4 份真实录制经典审查样例**（黑心中介租房陷阱、应届生高危劳动合同、在校生高危实习协议、规范合规租房对照组）+ **1 组 V1→V2 修订防暗坑对比样例**（`compare_rental_v1_v2`），按真实流式节奏离线重演原文高亮、法条溯源、Trace 证据链与防暗坑判定。
- **V1 vs V2 合同修订防暗坑对比（`/compare`）**：支持从审查结果页一键带入 V1、导入对方修改版 V2 进行本地毫秒级条款对齐与字符级红删绿增 Diff，并仅针对变动/新增条款触发 AI 增量复审（跨条款规则全量保真，示例省约 75% 精审开销）。
- **评测基准看板**：访问 `/eval`（创空间直达：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI?mode=full&app_path=%2Feval`）可查看 27 份黄金/对抗/负样本评测集上的三组消融对比与 4 轮 Badcase 迭代轨迹。

---

## 界面与核心能力预览

| 首页工作台与 4+1 零 Key 演示 | 合同逐条审查与 AI 证据链 |
| :---: | :---: |
| ![首页工作台与 4+1 零 Key 演示](docs/assets/preview-home.png) | ![合同逐条审查与 AI 证据链](docs/assets/preview-audit.png) |
| **V1 vs V2 修订防暗坑对比（`/compare`）** | **自动化消融评测看板（`/eval`）** |
| ![V1 vs V2 修订防暗坑对比](docs/assets/preview-compare.png) | ![自动化消融评测看板](docs/assets/preview-eval.png) |

---

## 核心特性与技术亮点

1. **三域法理严格隔离**：显式区分「租房合同」「正式劳动合同（含毕业签约）」「在校生实习协议」，`internship` 身份独立路由至《职业学校学生实习管理规定》与《民法典》格式条款，**0 误套《劳动合同法》第十九/二十条试用期规定**，同时能识别“已毕业仍签实习协议”的伪装劳动关系。
2. **原生可控「两阶段粗筛 + 并发精审」状态机 + 4 阶段实时进度条**：不引入 LangChain / LlamaIndex / LangGraph 等黑盒框架，由原生 Python（`asyncio` + `Pydantic v2`）驱动。Stage 1 抽取全局事实 `GlobalFacts` 与疑似风险条款并与确定性规则命中取并集（防粗筛漏报），Stage 2 通过 `asyncio.Semaphore(5)` 并发深审并按 `asyncio.as_completed` 实时推送，平均耗时约 27.9s、平均仅消耗 **4,883 Tokens**（约 ¥0.02/份）。
3. **抗魔搭反代缓冲双通道流式传输**：后端新增无状态 WebSocket 端点（`/api/v1/ws/{audit,compare/audit,followup}`，首帧 JSON 传 BYOK 鉴权、不进 URL、15 秒应用心跳），直接绕开 `*.ms.show` 反代缓冲实现风险卡片逐条实时弹出；同时加固 SSE 响应头（`Cache-Control: no-cache, no-transform`、`Content-Encoding: identity`、`X-Accel-Buffering: no` + 首包 4KB comment padding），前端采用「WS 优先、未收业务事件前自动无缝降级 SSE」。
4. **12 家主流厂商预设 + 填 Key 自动识别模型**：BYOK 抽屉支持硅基流动、阿里云百炼、DeepSeek、智谱 BigModel、月之暗面 Kimi、火山方舟豆包、腾讯混元、MiniMax、OpenAI、Google Gemini、OpenRouter 及自定义 OpenAI 兼容端点；填完 API Key 后通过 `/api/v1/byok/models` 自动探测并分类可用 Chat / Vision / Embedding 模型，支持可搜索下拉挑选与自由手输。
5. **V1 vs V2 合同修订防暗坑对比（`comparator.py`）**：前端本地条款/字符级 Diff + 双文档共享映射表 PII 脱敏（避免编号漂移假 Diff），后端由 `GlobalFacts` 抽取 + 跨条款 `fact_sources` 归因保证改前/改后跨条款规则不漏算，仅并发精审变更条款并输出「暗改新坑 / 风险残留 / 风险化解 / 中性微调」判定与省 Token 估算。
6. **法条级混合检索（Hybrid RAG）+ 程序化防幻觉护栏**：87 条权威官方法条原文（9 部法规）+ 32 条霸王条款信号图谱 + 预计算静态 `.npz` 向量（`BAAI/bge-m3`，220.92 KB）；支持无向量/异常自动无缝降级增强 BM25；`CitationVerifier` 硬校验白名单、原文子串偏移与规则防洗白，将最终法条编造率压至 **0.0%**。
7. **交互式单条款追问、双风格话术 & 多格式导出**：支持单条款多轮 Tool-Calling 追问、按需生成双风格协商话术、风险筛选与移动端粘性双 Tab 联动，以及 `.md` 报告、精简待谈清单复制与原生 `@media print` 打印/存为 PDF。

---

## 系统架构

```mermaid
flowchart TD
    subgraph Client["前端工作台 (React 19 + TS + Vite + TailwindCSS)"]
        U1["粘贴文本 / 文本型 PDF / DOCX"]
        U2["扫描件 PDF / 手机拍照"]
        U3["4+1 经典样例 (0 Token 离线流式回放)"]
        LocalParse["浏览器本地解析 (pdfjs-dist / mammoth)"]
        PII["统一原文审校 & 本地 PII 脱敏 (单文档 / redactPair 双文档)"]
        DiffLocal["本地条款对齐与字符级红删绿增 Diff"]
        BYOK["BYOK 抽屉 (12 家厂商预设 + 自动识别模型 + iframe 内存降级)"]
        UI["分屏工作台: 左侧原文粘性高亮 | 右侧逐条卡片 + 证据链 + 追问"]
        ComparePage["/compare 修订防暗坑对比页 (增量复审省约 75% 开销)"]
        EvalPage["/eval 自动化评测基准展示页"]
    end

    subgraph Backend["FastAPI 后端 (无状态 / 零留存 / 防 SSRF)"]
        ModelsAPI["/api/v1/byok/models (自动拉取与智能分类可用模型)"]
        VisionAPI["/api/v1/parse/vision (无状态 VLM 提取文本)"]
        Split["条款结构化切分器 (保留字符 Offset 映射)"]
        Triage["Stage 1: 全局要素抽取 + 疑似粗筛 + 规则全量预扫"]
        Comparator["comparator.py: V2 全文跨条款 fact_sources 归因 + 增量复审"]

        subgraph AuditLoop["Stage 2: 并发深审 (asyncio.Semaphore)"]
            RAG["法条级 Hybrid RAG (BM25 + 静态向量 + 陷阱信号 + RRF)"]
            Tools["确定性 Python 规则工具 (三域独立分支)"]
            LLM["LLM 结构化深度分析 (Pydantic JSON)"]
            Guard["Citation Verifier (白名单 + 子串偏移 + 防洗白 + 定向重试)"]
        end

        Missing["Stage 3: 缺失必备条款核查"]
        Chat["单条款多轮追问 & 按需话术 Agent"]
        StreamGW["双通道流式网关 (WebSocket 优先 + 加固 SSE 4KB Padding)"]
    end

    subgraph KB["静态法律知识库 (87 法条 / 32 陷阱 / 13 必备)"]
        Idx["chunks.json + jieba 领域词典 + 静态向量 (.npz)"]
    end

    U1 --> LocalParse --> PII
    U2 -->|"二次确认后提取"| VisionAPI -->|"纯文本返回本地脱敏"| PII
    U3 --> UI
    U3 --> ComparePage
    BYOK -->|"Probe"| ModelsAPI
    PII -->|"单份脱敏全文 + BYOK"| Split --> Triage --> AuditLoop
    PII -->|"redactPair 共享脱敏"| DiffLocal -->|"仅变更条款 + V2 全文"| Comparator --> AuditLoop
    KB --> RAG
    RAG --> LLM
    Tools --> Triage
    Tools --> Comparator
    Tools --> LLM
    LLM --> Guard
    AuditLoop --> Missing --> StreamGW --> UI
    Comparator --> StreamGW --> ComparePage
    UI <--> Chat
    KB --> Chat
    Tools --> Chat
```

---

## 项目结构

```text
contractguard-ai/
├── .github/                  # GitHub Actions CI 工作流与中文 PR/Issue 模板
├── backend/
│   ├── app/
│   │   ├── api/              # FastAPI 路由（审查、对比、模型发现、视觉解析、WebSocket）
│   │   ├── core/             # 核心引擎：splitter/retriever/rule_tools/verifier/orchestrator/comparator
│   │   ├── security/         # SSRF 防护与日志敏感凭据擦除
│   │   └── main.py           # 应用入口、jieba 预热与 SPA 托管
│   ├── eval/                 # 27 份评测集、消融脚本与 Eval 报告生成器
│   ├── knowledge/            # 9 部法规原文（87 法条）、32 陷阱信号图谱与静态 .npz 向量
│   ├── scripts/              # 离线知识库构建与 0-Key 样例录制脚本
│   └── tests/                # 后端单元测试（112 passed）
├── frontend/
│   └── src/                  # React 19 + TS 前端工作台、/compare、/eval 与 12 厂商 BYOK 抽屉
├── docs/                     # 交接文档、设计规格、预览截图与面试总结
├── Dockerfile                # 多阶段生产构建（Node 22 + Python 3.12 uv）
└── LICENSE                   # MIT 开源协议
```

---

## 隐私与安全设计

- **本地解析与 PII 脱敏先于网络传输**：粘贴文本、文本型 PDF（`pdfjs-dist`）与 DOCX（`mammoth`）均在浏览器本地解析，经内置正则与 Luhn 校验高亮身份证号、手机号、银行卡号、邮箱及地址占位符并由用户审校打码后，仅发送脱敏纯文本。
- **无状态零留存**：服务端不设数据库与文件持久化，合同原文、图片与对话历史仅在单次请求内存中处理，请求结束即销毁。
- **纯 BYOK 透传与日志脱敏**：API Key 仅保存在浏览器 `localStorage`（若处于嵌入 `iframe` 等隐私限制环境自动降级为内存态并提示），经 HTTP Header 透传至单次请求；全局日志过滤器 `SecretRedactingFilter` 自动擦除日志与异常中的敏感凭证。
- **严格 SSRF 防护**：`app/security/ssrf.py` 对用户自定义 `BaseURL` 强制校验 HTTPS、拦截环回/私网/链路本地（`169.254.0.0/16`）/CGNAT（`100.64.0.0/10`，含云元数据地址 `100.100.100.200`）与非标准端口，且禁止重定向。

---

## 自动化评测与三组消融结果

基于 **27 份**黄金/对抗/负样本评测集（租房陷阱 8、正式劳动陷阱 7、在校生实习陷阱 4、对抗样本 4、合规负样本 4），使用硅基流动 `Qwen/Qwen2.5-72B-Instruct`（Chat）+ `BAAI/bge-m3`（Embed）跑批实测：

| 配置 | Precision | Recall | F1 | 负样本条款误报率 | 负样本整篇误报率 | 原始编造率 | 最终编造率 | 原文引用忠实度 | 规则准确率 | Schema 合规率 | 平均 Token | 平均耗时 (ms) | 单份成本 (￥) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `baseline`（纯 Prompt 整份单次） | 0.9455 | 0.7761 | **0.8525** | 0.0588 | 0.2500 | 0.6237 | **0.6237** | 0.9855 | 0.1569 | 1.0000 | 607.4 | 9725.4 | 0.0025 |
| `v1_bm25`（BM25 RAG，无规则/校验） | 1.0000 | 0.8955 | **0.9449** | 0.0000 | 0.0000 | 0.0198 | **0.0198** | 1.0000 | 0.1569 | 1.0000 | 4505.4 | 28370.1 | 0.0186 |
| `v2_full`（Hybrid + 规则 + Verifier） | **1.0000** | **1.0000** | **1.0000** | **0.0000** | **0.0000** | 0.0377 | **0.0000** | **1.0000** | **1.0000** | **1.0000** | 4883.3 | 27867.8 | 0.0202 |

> 完整消融报告与 4 轮 Badcase 迭代轨迹见 [eval_report.md](backend/eval/reports/eval_report.md) 与前端 `/eval` 页面。

---

## 本地运行与测试

### 环境准备
- Python `3.12`（使用 `uv` 管理依赖）
- Node.js `>= 22` & npm

### 1. 开发模式
```powershell
# 终端 1：启动后端 API
cd backend
uv sync
uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 7860 --reload

# 终端 2：启动前端 Vite 开发服务器（自动代理 /api 至 7860）
cd frontend
npm ci
npm run dev
```

### 2. 生产形态单进程启动（与 Docker 容器行为一致）
```powershell
cd frontend
npm run build

cd ../backend
uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 7860
```
浏览器访问 `http://127.0.0.1:7860/` 与 `http://127.0.0.1:7860/eval`。

### 3. 全量测试与自动化评测
```powershell
# 后端单测（112 passed）与静态检查
cd backend
uv run pytest -q
uv run ruff check .

# 前端单测（13 文件 40 passed）
cd ../frontend
npx.cmd vitest run

# 离线 CI 评测回归（零网络消耗）
cd ../backend
uv run python -m eval.run --configs baseline,v1_bm25,v2_full --fake --out eval/reports/_ci_tmp

# 真实消融评测并发布至前端 /eval（需在 backend/.env 配置 SILICONFLOW_API_KEY）
uv run python -m eval.run --configs baseline,v1_bm25,v2_full --provider siliconflow --out eval/reports --publish ../frontend/public/eval/eval_report.json
```

---

## CI/CD 质量门禁

仓库已配置 [GitHub Actions CI](.github/workflows/ci.yml)，在 `push` 与 `pull_request`（`master` / `main`）时自动执行三阶段流水线：

1. **Backend 门禁**：`uv sync --frozen` → `ruff check .` → `pytest -q` → **7 个核心 Python 模块单文件行数 `≤ 350` 行校验** → `eval.run --fake`（27 份数据集全流程离线回归与 `citation_hallucination_final == 0.0` 门禁）。
2. **Frontend 门禁**：`npm ci` → `vitest run`（13 个测试文件 40 用例） → `npm run build`（TypeScript + Vite 构建产物完整校验）。
3. **Docker 冒烟验证**：在前两项通过后构建多阶段 `Dockerfile`，启动容器并轮询验证 `/api/v1/health`（`status=ok`、`kb_chunks=87`）及 `/compare`、`/eval` SPA 路由 HTTP `200`。

---

## 魔搭创空间（Docker）部署指南

仓库根目录已包含多阶段 `Dockerfile`（`node:22-alpine` 构建前端 → `python:3.12-slim` 运行 `uv` + `uvicorn` 监听 `${PORT:-7860}`）与 `.dockerignore`，且已在 `README.md` 头部声明 `sdk: docker` 与 `app_port: 7860`。

### 推送步骤
1. 在魔搭创空间新建一个 **Docker SDK** 创空间（如 `ContractGuard-AI`），获取其 Git 仓库地址。
2. 在本仓库根目录添加魔搭远程仓库并推送（**切勿提交 `backend/.env` 或 `*.raw.jsonl`**）：
   ```powershell
   git remote add modelscope https://www.modelscope.cn/studios/<你的用户名>/<创空间名>.git
   git push modelscope master:master
   ```
3. 等待创空间容器构建完成并进入 `运行中（Running）` 状态（当前空间 `Introverted/ContractGuardAI` 已线上运行，页面加载 `domcontentloaded` 约 `1.1s`~`3.0s`）。

### 线上验收清单（5 项）
1. **公网直连**：HTTPS 地址在国内网络无需代理可直接打开。
2. **零 Key 演示**：无痕浏览器窗口打开首页与 `/compare`，**4+1** 份经典审查与修订对比样例离线回放全部正常。
3. **WS + 加固 SSE 逐条流式弹出**：填入真实 BYOK Key 提交审查后，右侧风险卡片应**逐条流式**出现，而非等到最后一次性全部弹出。
4. **自动模型发现与路由直达**：BYOK 抽屉支持自动识别可用 Chat / Vision / Embedding 模型；直接访问并刷新 `/compare` 与 `/eval` 返回正常页面而非 404。
5. **iframe 与新标签页兼容**：在魔搭嵌入 iframe 与独立新标签页两种打开方式下，BYOK 存储或内存态降级提示均工作正常。

---

## 开源协议与免责声明

- 本项目基于 [MIT License](LICENSE) 开源（仅限合法合规研究与辅助初筛用途）。

> 本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。
