# ContractGuard AI（契盾 AI）— 租房与实习/劳动合同避坑审查 Agent 设计文档

> [!NOTE]
> 本文档已通过独立实现者盲审（Builder Check），解决了本地脱敏与文件解析顺序、Token 成本控制、在校生实习法理边界、多厂商静态向量兼容及魔搭创空间 HTTPS/iframe 适配 5 项关键工程隐患。你审阅批准后，我们将进入分阶段详细实施计划（Implementation Plan）。

---

## 1. 项目定位、背景与核心动机（Intent & The Why）

### 1.1 背景与简历缺口诊断
面向 2027 届计算机本科生求职 **AI 应用开发（主）+ 测试开发（次）**（城市：广州，冲刺 2027 年 1 月日常实习与 2~4 月春招）。
当前简历虽已具备完整的前端全栈交付（Vue3/React/Three.js）、单元测试（Vitest/C）及小红书上线获客经验，但缺少**将大模型、RAG、Agent 编排、隐私/幻觉护栏与 LLM 自动化评测（Eval）真正融入系统服务端架构**的代表性项目，也缺少 **Python 后端工程**的实战证据。

### 1.2 核心定位与“一鱼两吃”价值
打造一款面向应届生与年轻打工人的 **「租房 & 实习/劳动合同避坑审查 Agent」**：
- **大众高频刚需 + 真实权威数据**：覆盖 2027 毕业季/租房季最高频的租房合同、正式劳动合同与在校生实习协议审查痛点；底层知识库 100% 来自公开权威法规（《民法典》《劳动合同法》《商品房屋租赁管理办法》、原劳动部实习意见及典型霸王条款库），不依赖编造数据。
- **AI 应用开发（主线卖点）**：完整涵盖浏览器本地解析与 PII 隐私脱敏 → 扫描件/手机拍照多模态 VLM 解析 → 法条级混合 RAG（BM25 + 向量 + RRF/重排）→ 原生手写「两阶段粗筛 + 并发精审」可控 Agent 状态机 → 确定性规则计算工具 → 独立 Citation Verifier（法条引用防幻觉护栏）→ FastAPI SSE 流式输出与单条款多轮追问。
- **测试开发 / AI 质量保障（次选加分点）**：将 **LLM Eval 自动化评测与回归测试框架**作为一等公民模块，通过构造带已知陷阱的对抗合同集与无风险负样本，自动量化 `Precision / Recall / F1 / 法条编造率 / 规则工具命中率 / Schema 合规率 / 延迟与 Token 成本`，并沉淀多版本消融实验对比报告。
- **核心代码掌控原则**：采用 AI 辅助开发提效，但**不引入黑盒编排框架（如重型 LangChain 封装）**，核心 AI 引擎用原生 Python（FastAPI + Async OpenAI SDK + Pydantic v2）编写，收敛在清晰、模块化、强类型的 ~1,000 行核心代码内，保证面试中每一处架构权衡与底层细节都可逐行讲透。

---

## 2. 目标、非目标与反目标（Goals, Non-Goals, Anti-Goals）

### 2.1 目标（Goals）
1. **3~4 周可落地交付**：按周拆分里程碑，产出可线上运行、可演示、带完整自动化评测报告的生产级作品。
2. **核心闭环体验完整**：支持粘贴文本 / PDF / DOCX / 手机拍照合同输入；上传前本地 PII 脱敏；左侧原文精准高亮 + 右侧流式风险卡片（风险分级、法条全文溯源、规则工具校验、温和/坚定双风格协商话术、Trace 证据链面板）+ 单条款多轮追问。
3. **零门槛演示 + 零账单风险**：采用 **纯 BYOK（用户自带 API Key 浏览器持有透传、服务端零留存）** 消除个人承担不可控 API 账单的风险；同时内置 **3~4 份经典高痛点陷阱合同的完整离线回放样例**，确保面试官与访客打开链接 3 秒内无需填写 Key 即可体验全流程核心交互。
4. **硬核可量化 Eval 指标**：产出可复现的命令行评测与消融对比结果（`纯 Prompt 基线` vs `BM25 RAG` vs `Hybrid RAG + 规则工具 + Citation Verifier`），并在前端提供只读 `/eval` 评测基准展示页。
5. **国内免梯零费用首发上线**：全云端国产 OpenAI 兼容 API（无本地 GPU/重型 OCR 依赖），打包为轻量标准 Docker 镜像（< 300MB），首发托管至 **ModelScope 魔搭创空间（Docker Space，免费 + 官方 HTTPS + 国内免备案直连）**，且保持通用架构，后续可 5 分钟平滑迁移至 2C2G 学生云服务器。

### 2.2 非目标（Non-Goals）
- 不提供具有法律效力的正式律师执业意见（全界面显著展示合规免责声明，定位为“签约前风险初筛与法规检索辅助工具”）。
- 不做用户注册/登录、多租户计费体系或云端合同历史持久化存储（坚持无状态、零留存隐私架构）。
- 不在服务端运行本地开源大模型或重型本地 OCR（如 PaddleOCR GPU 版），避免内存爆炸与镜像臃肿。
- 不首期扩展到企业采购、股权融资、涉外英文合同等长尾法务场景（严格聚焦租房、正式劳动合同、在校生实习协议三大高频场景）。

### 2.3 反目标（Anti-Goals — 即使代码能跑也算失败）
- **黑盒代码失控**：AI 生成过度封装的代码，候选人无法清晰解释检索融合、并发流控或校验重试机制。
- **法条幻觉、法理错配与“狼来了”高误报**：编造不存在的法条号；拿《劳动合同法》试用期硬套在校生实习协议；或对完全合规的标准条款大面积误报高危风险。
- **面试官被 Key 挡在门外**：打开线上 Demo 链接后，不填 API Key 什么都看不到，导致演示体验归零。
- **单 Key 兼容性崩溃与安全漏洞**：用户只填了 DeepSeek（无 Embedding 接口）就报错；或未做 `BaseURL` 防 SSRF 校验导致公网部署存在内网探测隐患。

---

## 3. 关键约束（Constraints）

| 维度 | 约束细则 |
| :--- | :--- |
| **工期节奏** | 3~4 周集中开发与调优（Week 1 知识库/混合检索/规则工具 → Week 2 粗筛精审 Agent/校验器/VLM解析/SSE → Week 3 前端高亮工作台/本地解析与 PII 脱敏/离线回放/追问 → Week 4 黄金 Eval 消融调优/Docker 上线魔搭/简历面试包装） |
| **技术栈** | 前端：`React + TypeScript + Vite + TailwindCSS`（含 `pdfjs-dist` + `mammoth` 本地解析）；后端：`Python 3.11+ + FastAPI + Pydantic v2 + AsyncOpenAI`；单测与评测：`pytest` + 自研 Eval CLI |
| **隐私与安全边界** | 1) 粘贴文本与文本型 PDF/DOCX 全部在**浏览器本地解析并完成 PII 脱敏**，原始敏感信息不出浏览器；2) 仅扫描件 PDF/照片经用户确认提示后通过无状态 `/parse/vision` 提取回前端再脱敏；3) BYOK API Key 仅存浏览器 `localStorage`（iframe 受限时自动降级内存态），通过请求头透传，服务端绝不落盘、绝不打印至日志；4) 服务端严格执行自定义 `BaseURL` **SSRF 防护**（禁止私网 IP、环回地址、链路本地与云元数据地址，强制 HTTPS） |
| **国产 API 与 Token 预算** | 开发与 Eval 主用 **阿里云百炼（DashScope）** 或 **硅基流动（SiliconFlow）**（单平台配齐 Chat + Qwen-VL + Embedding + Rerank）；通过两阶段「粗筛 + 精审」架构，将单份标准合同审查严格控制在 **8k~18k Tokens**（约 ￥0.02~0.06） |
| **部署与魔搭适配** | 单容器 Docker（FastAPI 托管 Vite 静态构建产物），镜像 < 300MB、运行内存 < 512MB；监听 `PORT` 环境变量（魔搭默认 `7860`），SSE 响应强制附带 `X-Accel-Buffering: no` 与心跳帧防止反向代理缓冲断连 |

---

## 4. 架构方案对比与最终选型（Approaches）

在架构评审阶段对比了 3 套可行方案：

1. **方案 A（最终选定）：生产级平衡架构 + 轻量 Trace 证据链面板**
   - **做法**：浏览器本地文档解析与 PII 脱敏 + 云端 VLM 扫描件兜底 + 法条级 Hybrid RAG + 显式「两阶段粗筛 + 并发精审」可控 Agent 状态机 + 确定性 Python 规则工具 + 独立 Citation Verifier + 轻量 Trace 面板 + 离线 Eval 回归套件。
   - **权衡**：3~4 周落地最稳，响应延迟与 BYOK Token 消耗可控，同时把 C 端完整体验、企业级 RAG/Agent 工程深度与 Eval 质量保障拉到高水准。
2. **方案 B（未选）：红蓝对抗 Multi-Agent 辩论架构**
   - **做法**：维权红方 Agent、降噪蓝方 Agent、终审裁判 Agent 多轮辩论降低误报率。
   - **权衡**：Token 消耗与审查耗时翻 2~3 倍，对 BYOK 用户成本和等待体验不友好，且状态调试成本过高，会挤占 3~4 周内前端与 Eval 打磨时间。
3. **方案 C（未选）：重型 LLMOps / Eval 平台架构**
   - **做法**：前台极简，将 40%+ 精力投入内置在线 A/B 评测实验平台与 Badcase 标注池。
   - **权衡**：极度偏向测开/平台工具，削弱面向大众用户的 C 端产品完成度与 AI 应用开发主线竞争力。

**最终决定**：采用 **方案 A**，并吸收方案 C 的高性价比精华——每次审查输出结构化 `Trace Summary` 并在前端提供可展开的**“检索与校验证据链面板”**及只读 **`/eval` 评测基准页**。

---

## 5. 系统架构与核心模块设计

### 5.1 总体数据流架构

```mermaid
flowchart TD
    subgraph Client["前端工作台 (React + TS + Vite + TailwindCSS)"]
        U1["粘贴文本 / 文本型 PDF / DOCX"]
        U2["扫描件 PDF / 手机合同拍照"]
        U3["内置 3~4 份经典陷阱合同样例 (离线回放)"]
        LocalParse["浏览器本地解析 (pdfjs-dist / mammoth)"]
        PII["统一原文审校 & 本地 PII 脱敏确认台 + 合同身份选择"]
        BYOK["BYOK 配置 (默认单 Key + 高级拆分 Vision/Embedding, 兼容 iframe 降级)"]
        UI["分屏工作台: 左侧原文高亮 | 右侧 SSE 风险卡片 + Trace 证据链 + 话术 + 单条款追问"]
        EvalPage["/eval 只读评测基准与消融对比页"]
    end

    subgraph Backend["FastAPI 后端 (无状态 / 零留存 / 防 SSRF)"]
        VisionAPI["/api/v1/parse/vision (仅扫描件/拍照, VLM 提取保真文本)"]
        Split["合同条款结构切分器 (保留字符 Offset 映射)"]
        Triage["Stage 1: 合同要素抽取 + 疑似风险条款粗筛 + 全量规则工具预扫"]
        
        subgraph AuditLoop["Stage 2: 疑似/命中条款并发精审 (asyncio.Semaphore)"]
            RAG["法条级混合 RAG (BM25 + 双模型预计算静态向量 + RRF + 优雅降级)"]
            Tools["确定性 Python 规则工具 (租房 / 正式劳动 / 在校实习独立分支)"]
            LLM["LLM 结构化深度风险分析 (Pydantic JSON Schema)"]
            Guard["Citation & Factuality Verifier (法条存在性/原文子串强校验 + 定向重试)"]
        end

        Missing["Stage 3: 分身份缺失必备条款核查器"]
        Chat["单条款多轮追问 & 低危按需话术 Agent"]
        SSE["SSE 流式推送网关 (无缓冲 + 心跳)"]
    end

    subgraph KB["静态离线法律知识库 (打包进镜像 < 4MB)"]
        Docs["《民法典》/《劳动合同法》/ 租房办法 / 实习法律边界与陷阱库"]
        Idx["法条级 Chunks + BM25 索引 + 双套预计算向量 (bge-m3 & text-embedding-v3)"]
    end

    subgraph EvalSuite["独立 LLM Eval 回归测试套件"]
        Bench["24~30 份黄金+对抗+负样本标注合同集"]
        Runner["CLI 批量评测 + 消融对比 + Pytest 确定性单测"]
        Report["JSON / Markdown 评测报告 (同步至前端 /eval)"]
    end

    U1 --> LocalParse --> PII
    U2 -->|"提示隐私后无状态提取"| VisionAPI -->|"返回纯文本回前端脱敏"| PII
    U3 -->|"0 Token 本地 SSE 回放"| UI
    PII -->|"脱敏后纯文本 + 身份标签 + BYOK Header"| Split
    BYOK -.-> VisionAPI
    BYOK -.-> Split
    Split --> Triage --> AuditLoop
    KB --> RAG
    RAG --> LLM
    Tools --> Triage
    Tools --> LLM
    LLM --> Guard
    AuditLoop --> Missing --> SSE --> UI
    UI <-->|"条款上下文 + 追问"| Chat
    KB --> Chat
    Tools --> Chat
    Bench --> Runner --> Report --> EvalPage
```

### 5.2 前端交互与隐私优先体验设计
1. **零门槛演示与内置经典样例（Offline Replay Mode）**：
   - 内置 3~4 份真实高频踩坑脱敏范本合同：
     - 样例 1（租房高危）：《黑心中介“押二付一+单方无条件扣押金+甲醛免责+自然损耗转嫁”租房合同》
     - 样例 2（正式劳动高危）：《“1年合同6个月试用期+70%试用薪资+离职高额培训违约金+无补偿竞业”劳动合同》
     - 样例 3（在校实习高危）：《“离职扣发全部实习补贴+不买意外险工伤免责+名为实习实为转正试用”实习协议》
     - 样例 4（合规对照组）：《标准规范租房合同（展示低误报克制能力）》
   - 点击样例直接按真实 SSE 节奏本地回放全套审查结果（原文高亮、法条溯源、规则校验、协商话术、Trace 面板），**0 Token 成本、3 秒可演示**。
2. **统一文件解析与浏览器本地 PII 脱敏确认台** *(工程决策)*：
   - **粘贴文本 / 文本型 PDF / DOCX**：全部在浏览器本地完成文本提取（`pdfjs-dist` 提取 PDF 文本，检测无文本页自动判定为扫描件；`mammoth` 提取 DOCX 段落与表格），进入**本地 PII 脱敏确认台**，通过正则与启发式规则高亮标出身份证号、手机号、银行卡号、邮箱、门牌号与甲乙方姓名占位符，用户可勾选开关或手动补充自定义打码词后再发出，**确保原始文本文件 100% 不出浏览器**。
   - **扫描件 PDF / 手机拍照（JPG/PNG/WebP，单次 ≤5 张）**：前端明确提示“图片需经您配置的视觉模型提取文字，建议遮挡身份证与签字页”，前端压缩图像后上传至无状态接口 `/api/v1/parse/vision` 调用用户 BYOK VLM 保真提取文字，返回前端进入同一个 **PII 脱敏确认台** 审校确认后，再发起正式审查。
   - **显式合同身份选择（带自动预选）** *(工程决策)*：在确认台顶部提供三选一开关——**「租房合同」 / 「正式劳动合同（含毕业签约）」 / 「在校生实习协议」**，从源头杜绝在校生实习误套《劳动合同法》的法理错误。
3. **BYOK 配置抽屉（默认单 Key 一键通 + 可选高级拆分）**：
   - 预置厂商模板：`阿里云百炼 (DashScope)`、`硅基流动 (SiliconFlow)`、`DeepSeek`、`自定义 OpenAI 兼容端点`，附带一键连通性测试与免费测试额度指引。
   - **默认模式**：只需填写一组 `BaseURL + API Key + Chat 模型` 即可运行（百炼/硅基流动会自动默认匹配同平台 Vision 与 Embedding 模型）。
   - **高级折叠选项**：支持为 `Vision 多模态模型` 和 `Embedding 向量模型` 分别独立覆盖 `BaseURL / Key / Model`（例如主 Chat 用 DeepSeek，Vision/Embedding 用硅基流动免费额度）。
   - **iframe 兼容兜底**：检测 `localStorage` 可用性（适配魔搭创空间可能存在的嵌入式隐私策略），受限时自动优雅降级为当前会话内存态存储并给出“新标签页打开可持久保存配置”提示。
4. **分屏审查工作台 + `/eval` 评测基准页**：
   - 左侧合同原文按条款高亮（高/中/低危色块），支持与右侧流式卡片双向联动定位；
   - 右侧卡片包含：风险分级与剖析、**确定性规则校验徽章**、可展开权威法条原文（带 `已通过原文校验 ✓` 标记）、协商修改话术（高/中危默认附带温和/坚定双版本及修订 Diff，低危支持一键按需生成）、可展开 **Trace 证据链面板**（Top-K 法条与分数、检索模式、规则输入输出、校验状态、耗时与 Token）、以及单条款多轮追问抽屉；
   - `/eval` 页面读取打包的真实评测 JSON，展示数据集分布、核心指标、消融对比柱状图与典型 Badcase 改进记录。

### 5.3 权威法律知识库与多模型混合检索引擎
1. **公开权威知识库（`backend/knowledge/`，按三大法律域严格划分）**：
   - `rental`（租房域）：《民法典》合同编通则（第 496~498、585 条等）+ 第十四章租赁合同（第 703~734 条）+ 《商品房屋租赁管理办法》+ 租房霸王条款模式库；
   - `labor`（正式劳动域）：《劳动合同法》核心条文（书面合同、试用期第 19~21 条、服务期/竞业/违约金第 22~25 条、解除与补偿第 36~47 条、违法解除第 87 条、社保强制性等）+ 劳动合同陷阱模式库；
   - `internship`（在校实习域）*(工程决策)*：《民法典》民事合同一般原则、格式条款无效（第 496~498 条）、显失公平可撤销（第 151 条）、侵权与人身损害免责条款无效（第 506 条）、原劳动部《关于贯彻执行〈劳动法〉若干问题的意见》第 12 条（在校生勤工助学/实习法律边界），以及实习高频陷阱规则（非法克扣补贴、违约赔付、工伤免责、**毕业后继续用工却仍签实习协议的“伪装劳动关系”预警**）。
2. **双套预计算静态向量 + 单 Key 优雅降级**：
   - 离线脚本 `scripts/build_kb.py` 按法条级切分生成结构化 `chunks.json`，构建 `BM25` 索引（`jieba` 自定义法律/租房/职场词典），并**同时预计算打包两套轻量 `.npz` 静态向量矩阵**（总共 < 4MB）：
     - `embeddings_dashscope_v3.npz`（绑定阿里云百炼 `text-embedding-v3`）
     - `embeddings_siliconflow_bge_m3.npz`（绑定硅基流动 `BAAI/bge-m3`）
   - 在线检索路由：
     - 当用户配置的 Embedding 模型命中任一预计算索引清单时 → 启用完整 **Hybrid RAG（BM25 Top-10 + 向量余弦 Top-10 → 按 `domain` 过滤加权 → RRF k=60 融合 → 可选 Rerank → Top-5）**；
     - 当用户仅填了 DeepSeek 等无匹配 Embedding 的单 Key 时 → 自动无缝降级为 **增强 BM25（结合风险关键词扩展 + 陷阱模式同义词映射 + `domain` 过滤）**，Trace 面板明确标注当前检索模式，绝不崩溃报错。

### 5.4 「两阶段粗筛 + 并发精审」Agent 状态机与确定性护栏
为兼顾审查深度、低延迟与 **8k~18k Tokens** 的 BYOK 成本预算，核心状态机（原生 Python `asyncio` + `Pydantic v2`）采用 **Triage + Deep Audit** 两阶段路由 *(工程决策)*：

1. **Clause Splitter（结构化切分）**：按中文条款编号正则 + 长度兜底切分，保留每个条款的 `clause_id`、`start_offset`、`end_offset`。
2. **Stage 1: 全局要素抽取 + 疑似风险条款粗筛 + 确定性规则全量预扫（`TriageEngine`）**：
   - 1 次轻量 LLM 结构化调用：基于已确认的合同身份（`rental` / `labor` / `internship`），抽取全局关键数值（合同期限、试用期、转正与试用薪资、月租、押金、违约金比例/金额、竞业期限与补偿等），并**快速标注出疑似存在风险或需重点核查的条款 ID 集合**（跳过纯程序性/无争议常规条款，大幅节省 60%+ Token！）；
   - 同时对全量条款运行 **确定性 Python 规则工具预扫（`RuleTools`）**，按合同身份分流执行：
     - `labor` 分支：`check_probation_compliance`（《劳动合同法》第 19/20 条法定上限与 80% 工资红线）、`check_labor_penalty_compliance`（第 22/23/25 条违法违约金拦截）、`check_non_compete_compliance`（≤24个月与补偿金核查）；
     - `rental` 分支：`check_rental_deposit_and_penalty`（《民法典》第 585 条 30% 违约金参考基准、异常押金与无条件没收押金核查）；
     - `internship` 分支：`check_internship_traps`（违法向在校生索赔高额违约金、人身安全/工伤免责条款无效核查、毕业临近或全职排班场景下的“伪装劳动关系”条件式预警）。
   - **合并待精审清单**：`suspect_clauses = LLM粗筛疑似条款 ∪ 确定性规则命中条款`（双保险，防粗筛漏报！）；其余常规条款标记为 `safe` 并即时推送 SSE。
3. **Stage 2: 并发条款深度审查 + 独立防幻觉护栏（`DeepAuditor` + `CitationVerifier`）**：
   - 仅对 `suspect_clauses`（通常 5~9 条）通过 `asyncio.Semaphore(5)` 并发执行：
     1. `HybridRetriever` 召回 Top-5 权威法条与陷阱模式；
     2. LLM 结合条款原文、全局数值、召回法条（带严格 `chunk_id`）及确定性规则结论，输出严格 Pydantic JSON（风险等级、问题剖析、原文引用 `evidence_quote`、引用法条 `citations`；**高/中危条款同步产出温和/坚定双风格协商话术与修订建议**，低危条款话术支持前端按需点击生成）；
     3. **`CitationVerifier` 程序化硬校验**：
        - 校验证据法条 `(law_name, article_no)` 是否 100% 命中本条款召回白名单或规则工具法定绑定表；
        - 校验 `evidence_quote` 是否为当前条款原文子串（忽略全半角与空白）；
        - 校验规则工具强违法结论不被 LLM 误洗白为 `safe`；
        - 未通过则触发最多 **1 次定向自修正重试**（回传报错细节与合法法条白名单）；仍未通过则剥离非法引用并标记 `citation_verified: false` 与人工复核提示，保证 **法条编造率 = 0%**。
   - 每完成一条立即通过 SSE 推送 `clause_result` 事件，前端实时流式渲染卡片。
4. **Stage 3: 分身份缺失必备条款核查（`MissingClauseChecker`）**：
   - 按 `rental` / `labor` / `internship` 三套独立必备保护清单，核查合同中是否遗漏关键保护约定（如租房押金退还时限/维修划分、劳动合同转正考核标准/发薪日、实习协议补贴发放日与商业意外险），作为补充预警推送。
5. **Stage 4: 单条款多轮追问 & 低危按需话术 Agent（`FollowUpAgent`）**：
   - 显式 Tool-Calling Loop（最多 3 轮工具调用防死循环），暴露 `search_legal_kb` 与 `run_rule_calculator` 两个确定性工具，支持针对任意条款的流式多轮追问与低危条款按需话术生成。

### 5.5 一等公民：LLM Eval 自动化评测与回归框架
目录独立（`backend/eval/`），同时支撑简历量化指标与测开质量体系：
1. **黄金与对抗评测集（`eval/datasets/`，24~30 份标注样本）**：
   - `rental_traps`（8~10 份）、`labor_traps`（6~8 份）、`internship_traps`（4~5 份，专门验证不误套《劳动合同法》第 19 条！）、`adversarial_traps`（4 份，跨条款矛盾/文字游戏/长文藏雷）、`clean_negatives`（4 份，标准合规合同专测误报率）。
2. **评测指标与三组自动消融对照（`python -m eval.run`）**：
   - 指标：条款风险检出 `Recall / Precision / F1`、负样本 `False Positive Rate`、`Citation Hallucination Rate`（目标 **0%**）、`Quote Grounding Rate`、`Rule Tool Accuracy`（目标 **100%**）、`Schema Valid Rate`、单份合同耗时/TTFT/Token 消耗与折合成本。
   - 消融对照：`Baseline (纯 Prompt)` vs `V1 (仅 BM25)` vs `V2 (两阶段 Hybrid RAG + 规则工具 + Citation Verifier)`，自动产出 `eval_report.json`（同步供前端 `/eval` 展示）与 `eval_report.md`（直接写入 README 与简历）。
3. **Pytest 确定性自动化测试（零 API 消耗，CI 毫秒级回归）**：
   - 覆盖条款切分偏移量、三域确定性规则工具、BM25/RRF 融合与单 Key 降级、Citation Verifier 拦截与重试、SSRF 防护校验器、以及 Mock LLM 驱动的 FastAPI SSE 全链路集成测试。

---

## 6. 核心代码掌控清单（AI 辅助开发下的面试防御地图）

开发虽以 AI 辅助为主，但系统最核心的 AI 工程逻辑高度收敛在以下 **6 个核心 Python 模块（预计共 ~900~1,200 行高可读性代码）**，你需逐行精读并吃透：
1. `app/core/splitter.py` — 合同结构化条款切分与字符 Offset 映射
2. `app/core/retriever.py` — 法条级 BM25 + 双静态向量 RRF 融合 + 单 Key 优雅降级
3. `app/core/rule_tools.py` — 租房 / 正式劳动 / 在校实习三域确定性法规规则工具
4. `app/core/orchestrator.py` — 两阶段「粗筛 + 并发精审」显式状态机、SSE 推送与异常兜底
5. `app/core/verifier.py` — Citation & Factuality Verifier（法条白名单强校验、原文子串比对与定向自修正）
6. `eval/runner.py` — 黄金/对抗合同自动化评测引擎与消融统计器

---

## 7. 3~4 周分阶段交付节奏

- **Week 1（地基）**：整理三大域权威法条与陷阱库 → 构建离线 BM25 + 双模型静态向量索引 → 实现 `retriever.py` 与 `rule_tools.py` → 写完对应 `pytest` 单测。
- **Week 2（大脑）**：实现 `splitter.py`、VLM 扫描件解析（含 SSRF 防护）、两阶段 `orchestrator.py`、`verifier.py`、`followup_agent.py` 与 FastAPI SSE 接口 → Mock 端到端集成测试通过。
- **Week 3（体验与隐私闭环）**：React 分屏高亮工作台 + 浏览器本地 PDF/DOCX 解析与 PII 脱敏确认台 + 合同身份选择 + BYOK 配置抽屉（含 iframe 降级）+ 4 份离线经典样例回放 + Trace 证据链面板 + 单条款追问。
- **Week 4（王牌收官）**：构建 24~30 份标注评测集 → 跑通 `Baseline vs BM25 vs Full` 消融实验并做 Badcase 迭代调优 → 前端 `/eval` 接入真实评测报告 → 标准 Docker 部署魔搭创空间验证公网 HTTPS/SSE → 提炼简历量化项目经历与高频面试攻防稿。

---

## 8. 留待实施计划（Implementation Plan）细化的内容
本设计文档批准后，我将在正式实施计划中落定以下工程细节：
- 完整前后端目录树与独立项目存放路径；
- FastAPI 接口契约、BYOK Header 规范、SSRF 校验规则与 SSE 事件 JSON Schema；
- Pydantic 核心数据模型与错误码设计；
- 前端组件划分、本地脱敏正则清单与测试/验收命令清单。
