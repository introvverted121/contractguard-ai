# ContractGuard AI（契盾 AI）简历项目经历与高频面试题

> 本文档面向 2027 届求职投递（主投 **AI 应用开发**、次投 **测试开发**），所有量化数据均严格取自实测产物与冒烟记录，零估算、零虚构。

---

## 一、简历项目经历（两套 STAR 版本）

### 版本 A：AI 应用开发岗（主投推荐）

**ContractGuard AI（契盾 AI）—— 面向毕业季的租房/劳动/实习合同避坑审查 Agent**（独立设计与全栈研发）

- **【架构与状态机】** 摒弃重型黑盒编排框架，基于原生 Python（FastAPI + `asyncio` + Pydantic v2）实现「两阶段粗筛 + 并发精审」显式状态机（7 个核心模块共 **1,798 行**、单文件均 ≤ 350 行，已纳入 CI 门禁）：Stage 1 抽取全局数值事实并与确定性规则命中条款取并集以防漏报，Stage 2 以 `asyncio.Semaphore(5)` 并发精审；针对魔搭创空间反代缓冲实测问题升级为 **WebSocket 优先（`/api/v1/ws/*`，首帧 JSON 鉴权 + 15s 心跳 + 断连即取消防浪费额度）+ 加固 SSE（`no-transform` + `Content-Encoding: identity` + 4KB 首包填充）双通道传输**，前端 `streamViaWsOrSse` 严格保证收到首个业务事件或服务端显式拒绝后绝不降级重放（防重复扣费）；27 份评测集单份均值控制在 **4,883.3 Tokens**（约 **￥0.0202/份**）、平均耗时 **27.9 s**。
- **【混合 RAG 与单 Key 降级】** 构建 9 部官方法规共 **87 条**法条级语料、**32 条**霸王条款信号图谱与 **76 词** `jieba` 法律领域词典，预计算 `BAAI/bge-m3` 静态向量矩阵（220.92 KB，numpy 亚毫秒检索）；设计「BM25 + 静态向量 + 陷阱信号图谱」三路 RRF（`k=60`）融合及 `domain` 元数据隔离，在无 Embedding 模型或接口异常时无缝降级为增强 BM25；相比纯 Prompt 基线，将条款检出 F1 从 **0.8525** 提升至 **1.0000**（Recall 从 0.7761 提至 1.0000）。
- **【确定性规则与法理边界】** 针对大模型跨条款算术不稳与法理错配痛点，封装租房/正式劳动/在校生实习三域确定性规则工具（`rule_tools.py`），通过 `fact_sources` 实现跨条款数值联合判定，严格隔离实习协议与《劳动合同法》第十九/二十条试用期规定（全部实习评测样本及对抗样例误援引数为 **0**，规则工具准确率达 **100.0%**）。
- **【防幻觉护栏与 Agent 追问】** 设计纯程序化 `CitationVerifier` 对模型引用的 `(law_name, article_no)` 白名单、原文子串绝对字符偏移及高危规则结论执行三重校验，触发最多 1 次带白名单定向自修正重试与兜底剥离，将最终法条编造率从纯 Prompt 基线的 **62.37%**（以及完整版原始输出的 3.77%）压降至 **0.00%**，原文引用忠实度达 **100.0%**；同时实现支持 `search_legal_kb` 与 `run_rule_calculator` 工具调用的单条款多轮流式追问 Agent。
- **【V1/V2 修订防暗坑增量引擎】** 实现浏览器端共享映射脱敏 `redactPair`（共用占位符映射与编号计数器，避免 V2 前部增删 PII 导致后文编号漂移制造假 Diff）与加权保序 DP 条款对齐（`diffContracts`）；后端 `comparator.py`（311 行）对 12 条上限内全部变更执行防一字暗改精审，对 V2 全文跑 `GlobalFacts` + `run_rules()` 并经 `fact_sources` 将跨条款诱发违法精准归因至触发 `change_id`、阻止 Verifier 洗白；真实录制 `compare_rental_v1_v2` 跳过 12 条未改动条款、约省 **75%** 复审开销（`7,637` Tokens / `33.98 s`，4/4 通过校验）。
- **【隐私安全与全栈工程交付】** 实现浏览器本地 PDF（`pdfjs-dist`）/ DOCX（`mammoth`）解析与含 Luhn 校验的 PII 脱敏确认台、仅经 Header 或 WS 首帧透传且零落盘的纯 BYOK 网关（含 `iframe` 自动降级内存态）、覆盖 **12 家主流厂商**的预设及 `/api/v1/byok/models` 无状态自动模型发现与智能分类（硅基流动实测自动识别 `chat=67 / vision=6 / embed=8` 并匹配内置 `BAAI/bge-m3`）、覆盖 CGNAT/云元数据 `100.64.0.0/10` 与 `169.254.0.0/16` 的自定义 `BaseURL` SSRF 防护、基于 Qwen3-VL 的无状态扫描件提取（单页实测 623 Tokens / 3.7 s 逐字还原），以及 4+1 份零 Key 离线回放样例、多阶段 Docker 镜像、魔搭创空间上线与 GitHub Actions 三阶段 CI。

---

### 版本 B：测试开发 / AI 质量保障岗（次投备选）

**ContractGuard AI（契盾 AI）—— 合同审查 Agent 质量工程与 LLM Eval 自动化评测体系**

- **【黄金/对抗/负样本评测集设计】** 针对 LLM 应用难测痛点，独立构建覆盖 5 类场景共 **27 份**标注评测集（租房陷阱 8、正式劳动陷阱 7、在校实习陷阱 4、对抗样本 4、合规负样本 4），涵盖跨条款数值冲突、委婉模糊免责、27 条长文大海捞针与实习伪装劳动关系；采用原文子串唯一锚点映射替代易漂移的段落下标，保证切分调优后标注零失真。
- **【多维质量指标与三组消融基线】** 自研命令行评测与消融框架（`eval/runner.py`），同步度量 **Precision / Recall / F1**、负样本误报率（`clean_fpr` / `clean_doc_fpr`）、**`citation_hallucination_raw` vs `final`**（区分模型自身幻觉与护栏拦截效果）、`quote_grounding_rate`、`rule_tool_accuracy`、`schema_valid_rate` 及延迟/Token 成本；三组真实消融验证完整版将 F1 从纯 Prompt 基线 **0.8525**、BM25 单路 **0.9449** 提升至 **1.0000**，负样本误报率由 **5.88%**（整篇误报 25.0%）降至 **0.00%**，法条编造率由 **62.37%** 降至 **0.00%**。
- **【Badcase 归因与防过拟合迭代】** 落盘逐用例 `.raw.jsonl` 归因明细，严守“单轮仅改单一维度、禁止改标签刷分”原则开展 4 轮迭代：通过修复 `rule_tools.py` 跨条款竞业误屏蔽违约金及正常期限条款误锚定、优化 `prompts.py` `training_cost` 与无条件扣押金/健康损害免责抽取口径，使 `v2_full` 的 F1 由初始 **0.9474** 迭代至 **1.0000**，规则准确率由 **0.9400** 提升至 **1.0000**。
- **【零成本 CI 回归与全栈自动化测试】** 为评测 CLI 与后端网关设计确定性 `FakeGateway` 与 `--fake` 离线跑批模式，实现 CI 零 Token 消耗全链路端到端验证；累计编写后端 **112 条** `pytest` 异步/集成单测（覆盖切分偏移不变式、规则边界、Verifier 拦截重试、SSRF 拦截、日志脱敏、WS 协议/断连取消、SSE 4KB 防缓冲、`/byok/models` 分类降级、V1/V2 跨条款归因与防洗白、多轮工具追问）与前端 **13 个测试文件 40 条** `vitest` 单测（覆盖 `redactPair` 共享脱敏、加权 DP Diff、WS/SSE 防重复扣费降级、BYOK 降级、Reducer 状态机与 `/compare`、`/eval` 页面）；配置 **GitHub Actions 三阶段 CI 门禁**（`Backend` Ruff/Pytest/7 模块 350 行门禁/`--fake` 27 份 Eval 阈值门禁 + `Frontend` Vitest/TS/Vite Build/静态产物完整性 + `Docker` 多阶段构建与 `/api/v1/health` `kb_chunks=87`、`/compare`、`/eval` HTTP 200 容器冒烟，首次 `Run #49255564731` 1m51s 一次全绿）。

---

## 二、19 道高频面试题与硬核答辩要点

### 1. 为什么法律知识库采用“法条级切分”而不是常见的固定 500 字滑窗切分？
- 法律条文天然以“第 X 条”为独立语义与效力边界（如《劳动合同法》第 19 条包含四档期限与试用期上限）。固定滑窗会截断条件从句或将相邻法条混入同一 Chunk，既降低检索精度，也使后续 `CitationVerifier` 无法精确锚定到具体 `(law_key, article_num)`。按法条切分后，每块唯一对应 `chunk_id`（如 `labor_contract_law-19`），天然支持域名隔离与程序化白名单核验。

### 2. 混合检索为什么选用 RRF（k=60）融合，而不是对 BM25 与向量余弦做线性加权？
- BM25 分数无上界且随文本长度与词频剧烈波动（2~30+ 不等），而归一化向量余弦相似度严格落在 `[-1, 1]` 区间，两者量纲与分布尺度完全不可比，写死线性权重泛化极差。
- **RRF（Reciprocal Rank Fusion）只依赖各路排名名次**（`score = ∑ 1 / (k + rank)`），完全脱离分数绝对值；平滑常数 `k=60` 避免单一路径第 1 名赢者通吃，同时奖励同时出现在多路前列（BM25、静态向量、陷阱信号图谱）的共识法条。

### 3. 用户只填了一个不提供 Embedding 接口的 DeepSeek Key 时，检索怎么不崩溃？
- 系统在启动期将 `BAAI/bge-m3` 预计算向量矩阵（`220.92 KB`，`(87, 1024)`）打包进服务内存；在 `HybridRetriever.retrieve_many` 中，仅当用户配置了受支持的 Embedding 模型且当前云端调用成功时才启用 `hybrid` 三路融合；一旦未配置 Embedding、未知模型或云端调用超时异常，立即捕获并无缝降级为 `bm25_enhanced_fallback`（条款前 300 字 + 匹配到的陷阱信号词做 BM25，外加陷阱图谱排名），同时在卡片的 `TracePanel` 如实标注检索模式。

### 4. 为什么用「两阶段粗筛 + 并发精审」而不是直接逐条调用 LLM 或整份一次返回？
- **对比逐条全量**：一份 15~27 条的合同中，首部、签字、水电表计等常规条款占多数；逐条调 RAG + 精审会导致 Token 与延迟成倍膨胀（实测可高达 30k+ Tokens）。两阶段路由只用 1 次 Stage 1 调用把疑似条款收敛到关键子集，本评测集 27 份平均仅 **4,883 Tokens**。
- **对比整份单次（Baseline）**：实测显示整份单次容易在长文中漏检（Recall 仅 0.7761 vs v2_full 1.0000）、易对合规合同误报（Clean FPR 5.88%、整篇误报 25.0%），且无按条款检索注入导致法条编造率高达 **62.37%**。
- **防粗筛漏报机制**：状态机将 Stage 1 LLM 粗筛列表与确定性规则 `clause_ids` 取**确定性并集**（`suspect = rule_ordered ∪ llm_extra`），并设 `max_deep=12` 防止恶意超长文打爆 BYOK 账单。

### 5. 为什么不用 LangChain / LangGraph，而选择原生 Python 手写状态机？
- 本系统控制流是有向无环的“粗筛 → 批量向量 → 信号量并发扇出 → 校验重试 → 缺失检查”，并非不可预知的开放式多跳规划图。原生 `asyncio` + `Pydantic v2` + 官方 `AsyncOpenAI` SDK 在 `orchestrator.py`（**328 行**）与增量对比引擎 `comparator.py`（**311 行**）中就完全掌控了 `asyncio.Semaphore` 并发限流、单条 `try/except` 故障隔离、`raw_citations` 埋点、跨条款归因以及超时兜底，7 个核心模块均受 CI `<= 350` 行门禁约束，没有隐式 Prompt 与黑盒抽象，也更易于写单测和做消融对比。

### 6. `CitationVerifier` 是如何做到 0% 法条编造率的？为什么不用再调一次 LLM 做 Judge？
- 用 LLM 当 Judge 检查法条同样会产生幻觉，且每次审查再翻倍延迟与 Token 费用。
- `verifier.py`（200 行）采用**纯程序化三重校验**：
  1. **白名单校验**：通过 `normalize_law_name` 去书名号走同义词表、`parse_article_num` 统一中阿拉伯数字转成标准 `chunk_id`，核验是否 100% 在本条款 RAG 召回与规则绑定白名单中；
  2. **原文子串忠实度**：`find_quote_span` 忽略空白与全半角符号差异映射回 `clause.text`，确保 `evidence_quote` 逐字存在并算准前端高亮偏移；
  3. **规则结论防洗白**：存在 `high` 级法定/司法解释规则结论时，禁止 LLM 将其降级为 `safe`/`low`。
- 检出异常时触发**最多 1 次**带报错原因与合法白名单的定向自修正重试；仍未通过则剥离非法引用、还原偏移或强制升危，并将 `citation_verified` 置 `false` 提示人工复核。实测拦截了 `v2_full` 原始输出中的 **3.77%** 越界/编造引用，使最终编造率降为 **0.00%**。

### 7. 前端分屏高亮如何保证在原文有空行、全半角转换与 PII 脱敏后依然不偏移？
- 坚持**单一坐标系原则**：所有本地解析与 PII 脱敏均在请求发送前于浏览器端完成；后端入口 `normalize_text` 仅统一换行符与清理零宽空格（故意保留全角/半角原貌不变，避免索引长度变化）；`splitter.py` 保证 `normalized_text[c.start:c.end] == c.text` 不变式，并通过 `clauses` SSE 事件把 `normalized_text` 下发前端；`Verifier` 将 `evidence_quote` 映射为 `clause.start + local_span[0]` 的全局绝对偏移，前端直接用同一份 `normalized_text` 切片渲染高亮。

### 8. 为什么把数值计算和规则校验拆为 `statute` / `judicial_interpretation` 与 `heuristic` 两个等级？
- 大模型对“1 年期合同试用期 6 个月”或“80% 试用薪资”等数值边界极易算错，交给 Python 确定性规则能保证 100% 稳定。
- 但并非所有风控都有刚性条文红线：例如《劳动合同法》第 19/20/25 条是绝对法定红线（`statute`），可在 `Verifier` 中强制升危并禁止洗白；而租房“违约金 ≥ 2 个月租金”依据《民法典》第 585 条与《合同编通则解释》第 65 条需结合“实际损失的 30%”判断，因此归类为 `heuristic`（启发式经验预警），仅提示不强制升危，兼顾法理严谨与防过度报警。

### 9. 为什么必须把「在校生实习协议」和「正式劳动合同」做硬隔离？工程上怎么实现？
- 依据原劳动部《关于贯彻执行〈劳动法〉若干问题的意见》第 12 条，在校生勤工助学/教学实习不建立劳动关系，**不适用《劳动合同法》第 19 条试用期上限与第 20 条 80% 工资规定**。若混为一谈，会把常见的“实习期 4 个月、前两月适应期补贴 2000 后两月 3000”误判为严重违法。
- 工程上通过三层隔离：1）前端脱敏确认台提供显式身份三选一；2）知识库 `domain` 元数据过滤，`internship` 检索屏蔽 `labor` 专属试用期法条；3）`rule_tools.py` 路由至独立函数 `check_internship_traps`，一方面不查试用期上限，另一方面通过 `is_graduated` 与 `weekly_hours >= 40` 精准识别“已毕业仍签实习协议”的伪装劳动关系。

### 10. BYOK 架构下如何防止用户输入自定义 `BaseURL` 引发 SSRF 攻击，以及密钥怎样做到零泄露？
- `app/security/ssrf.py` 在构造 OpenAI 客户端前对所有 `BaseURL`（Chat/Vision/Embed）做严格同步检验：公网模式强制 HTTPS、禁止 URL 内嵌用户名密码、拦截未声明的标准外端口；对域名执行 `socket.getaddrinfo` 解析并对所有返回的 IPv4/IPv6 地址逐一检查，显式拦截环回（`127.0.0.0/8`、`::1`）、私有网络、链路本地（`169.254.0.0/16`）以及运营商级 NAT/阿里云元数据地址段（`100.64.0.0/10`，含 `100.100.100.200`）；同时底层的 `httpx`/`AsyncOpenAI` 禁用不安全跳转。
- API Key 仅通过请求头传入单次依赖注入生命周期，结束即 `aclose()` 释放；根日志器安装 `SecretRedactingFilter` 对 `sk-*` 与 `Bearer *` 凭证脱敏；录屏与评测 CLI 写盘前显式断言正文不含明文 Key。

### 11. 浏览器本地解析与 VLM 扫描件兜底各自的隐私边界是什么？
- 粘贴文本、文本型 PDF（`pdfjs-dist` 判断每页可提取字符数，无文本页才提示为扫描件）与 DOCX（`mammoth`）**100% 在浏览器本地提取**并进入统一 PII 脱敏确认台，原始文件与敏感身份号、银行卡号（含 Luhn 算法防误伤长数字）永不出浏览器。
- 仅当遇到拍照合同或纯图扫描 PDF 时，才经用户二次弹窗确认，压缩图像（长边限制与 JPEG 压缩）后发往无状态 `/api/v1/parse/vision` 调用用户自己的视觉模型（如 `Qwen/Qwen3-VL-32B-Instruct`）提取纯文本，**提取后的纯文本仍必须先回到浏览器 PII 脱敏确认台**供用户打码后再发起合同审查。

### 12. 魔搭创空间或 Nginx 反向代理下，如何解决 SSE 被缓冲导致尾部一次性弹出，并防止重连重复扣费？
- **问题定位**：魔搭创空间（`*.ms.show`）上游网关存在响应缓冲，仅靠 SSE 响应头在部分反代链路上仍会出现“流式事件最后一次性吐出”的卡顿体验。
- **双通道防缓冲方案**：
  1. **WebSocket 优先主推（`/api/v1/ws/{audit,compare/audit,followup}`）**：建立全双工长连接天然绕过 HTTP 响应缓冲；首帧 JSON 传入 `{auth, payload}` 避免把 API Key 放进 URL query string；服务端开启 15 秒 `ping` 心跳保活，并通过 `_watch_disconnect` 并发监听客户端断开事件，一旦用户取消或关页立即 `cancel()` 下游 LLM 推理任务节省用户额度。
  2. **加固 SSE 兜底（`/api/v1/audit` 等）**：响应头设置 `"X-Accel-Buffering": "no"`、`"Cache-Control": "no-cache, no-transform"`、`"Content-Encoding": "identity"`，并在 `event_stream()` 首包发送 **4KB 空格注释填充（`{"comment": " " * 4096}`）** 主动冲刷反代首包缓冲，同时配合 `ping=15` 保活；前端使用 `@microsoft/fetch-event-source` 并在 `onerror` 中显式重抛阻止自动重连。
- **防重复扣费降级策略（`streamViaWsOrSse`）**：仅当 `WebSocket` 握手失败且**尚未收到任何业务事件（`!receivedAny`）**、同时错误**不属于服务端明确应用级拒绝（`401/400/429` / `fatal` 等 `ApiError`）**时，才允许自动降级到 SSE；一旦收到首个事件或已触发后端扣费逻辑，绝不静默重放。
- **线上实测验证**：魔搭创空间实机以 DeepSeek 官方 Key 提交 4 条租房合同，实时观测到 `T+1.4s`（26%）→ `T+10.4s`（40%）→ `T+14.2s`（56% 第 1 张卡）→ `T+15.5s`（72% 第 2 张卡）→ `T+18.1s`（100% 第 3 张卡完成，`16.9s / 9,354 Tokens / 3/3 通过校验`），逐卡弹出彻底解决尾部一次吐出问题。

### 13. 评测体系为什么同时引入 `clean_negatives`、`citation_hallucination_raw` 和 `--fake`？
- 只看陷阱样本 Recall 很容易通过“全部条款都报高危”作弊拿满分，因此必须引入 `clean_negatives` 统计条款级 `clean_fpr` 与文档级 `clean_doc_fpr` 来约束系统克制性。
- 同时引入 `raw` 与 `final` 双口径幻觉率，证明 `CitationVerifier` 真实拦截了模型编造行为而不是数据本身过于简单。
- 引入 `--fake` 确定性模拟网关，让整套 27 份数据集与评分报告逻辑可以在 GitHub Actions 等无 Key CI 环境下毫秒级跑通，防止评测脚本自身因重构损坏。

### 14. 分享一个你在 Week 4 做过的真实 Badcase 定位与迭代修复案例？
- **案例（跨条款规则屏蔽 + 提示词语义混抽导致高危漏报）**：在 Round 0 评测与录制 `labor_trap_01` 时，第 6 条「甲方为乙方安排了入职业务培训，如乙方在本合同期内提前离职，须向甲方支付违约金及培训补偿费人民币 20000 元」明明违法，却漏触发 `illegal_worker_penalty` 并逃脱深审。
- **双根因定位**：查看 `v2_full.raw.jsonl` 的 `triage_facts` 发现两层原因——1）Stage 1 把“培训补偿费 20000 元”误抽进 `training_cost=20000`；2）即使去掉 `training_cost`，`rule_tools.py` 原逻辑写着 `if worker_penalty_clause and not has_training and not has_nc`，而该合同第 7 条恰有竞业限制 `non_compete_months=24`，全局 `not has_nc` 跨条款错误屏蔽了第 6 条的违法违约金！同时还发现 `probation_too_long` 把正常陈述“合同期限一年”的 `c002` 拉入 `clause_ids` 造成 `FP`。
- **分轮修复**：Round 1 在 `rule_tools.py` 中基于 `fact_sources` 交集判断违约金是否与专项培训/竞业属于同一条款，并将 `probation_*` 优先锚定至 `probation_months` 来源条款（Precision 立即从 0.9692 升至 **1.0000**）；Round 2 在 `prompts.py` 明确 `training_cost` 仅填实际专项技术培训出资额（Recall 升至 **0.9701**、F1 升至 **0.9848**）；Round 3/3b 精细化 `deposit_forfeit_unconditional` 与 `injury_exemption` 口径，最终使 27 份评测集达到 **F1=1.0000、规则准确率=1.0000、0 误报、0 幻觉**。

### 15. 如果后续用户量增长或法规库扩展到上万部地方法规，当前架构哪些部分需要演进？
- **检索存储**：当前 87 条法条用内存 BM25 + `numpy` 矩阵乘仅需 < 4 MB 内存与亚毫秒延迟；扩展到万级法条与判例时，可将 `HybridRetriever` 抽象接口平滑替换后端为 `pgvector` / Qdrant（支持 `domain` + 省市地域 `region` 元数据预过滤）+ 异步 BGE-Reranker 精排。
- **并发与流控**：当前单实例依赖内存 `asyncio.Semaphore(4)` 限制并发；多副本水平扩展时，可前置 Redis 令牌桶限流与客户端 IP 限频，并在前端增加 SSE 断线重连提示；核心状态机本身无状态，天然可横向扩容。

### 16. `/compare` 合同修订对比为什么不在后端做全文 Diff，以及如何解决“改一条诱发另一条违法”的跨条款归因与防洗白？
- **前端本地脱敏后 Diff 守隐私**：V1 与 V2 原文首先在浏览器端过共享 PII 脱敏与条款对齐，只把脱敏后的变更列表 `changes` 与 `v2_text` 发给无状态后端 `/api/v1/compare/audit`（或 `/api/v1/ws/compare/audit`），敏感身份信息不经明文出网、后端也不落盘。
- **12 条内全变更精审防“一字暗改”**：修订对比场景下对方最常把“甲方向乙方支付”改成“乙方向甲方支付”或把“退还”改成“不退还”等一字暗改，因此**12 条上限内全部变更条款直接精审**，不让 Stage 1 粗筛跳过微调。
- **跨条款规则归因与防洗白（`comparator.py` 311 行）**：
  - 后端仍对完整 `v2_text` 切分条款并跑一遍 `GlobalFacts` + `run_rules()`；
  - 通过 `_map_v2_clauses_to_changes` 把 V2 条款映射到 `change_id`，再经 `_bind_findings_to_changes` 结合 `finding.clause_ids` 与 `finding.inputs` 反查 `facts.fact_sources`——例如第 2 条把合同期从 3 年改成 1 年，虽然第 9 条试用期（6 个月）原文一字未改，但规则触发的 `contract_term_months` 来源正是第 2 条的 `change_id`，从而精准挂载为该改动的诱发违法，未触发任何改动的存量违法则统一落入 `unbound_rule_findings` 顶部警示横幅；同时针对删除竞业补偿条款特判映射至 `non_compete_no_compensation`。
  - `_collect_compare_issues` 在复用 `verify()` 基础上叠加对比专用防洗白约束：只要 V2 仍命中法定红线（`statute` / `judicial_interpretation`），严禁模型输出 `verdict` 为 `risk_resolved` 或 `neutral`，触发 1 次带白名单定向重试仍不改则由 `finalize` 强制矫正为 `risk_persists` 或 `new_trap`。

### 17. 对比模式下为什么要设计 `redactPair` 共享脱敏和加权保序 DP 条款对齐？直接各自脱敏 + 逐行 Diff 有什么坑？
- **共享脱敏 `redactPair` 防编号漂移假 Diff**：如果对 V1 和 V2 分别从 1 开始编号脱敏，只要 V2 在前文新增了一个联系人手机号，后文原本完全相同的甲方手机号就会从 `[手机号_1]` 变成 `[手机号_2]`，导致 Diff 工具把未改条款全部标红。`redactPair` 让 V1 与 V2 共用同一张 `placeholderMap` 与 `counters`，保证相同 PII 在双版本中始终映射到同一个占位符。
- **加权保序 DP 对齐（`diffContracts`）防中间插删整体错位**：简单按条款序号或逐行 Diff，一旦 V2 在第 3 条中间插入一条新条款，第 4~15 条就会全部错配成“被修改”。`diffContracts` 先用与后端一致的四级中文条款切分器（`splitLocalClauses`）切块，再以字符 bigram Jaccard 相似度 + 同标题前缀加权（`+0.36`，阈值 `>= 0.35`）做加权 LCS 动态规划保序对齐，准确识别 `modified`、`added`、`removed` 与 `unchanged`。
- **字符级高亮性能保护（`diffInline`）**：短条款（`<= 260` 字）做逐字 LCS 标出细粒度 `<del>`/`<ins>`；超 260 字按中文标点短语分块，若矩阵规模 `m * n > 90000` 自动退化为公共前后缀快速高亮，保证浏览器端零卡顿。

### 18. `/api/v1/byok/models` 自动模型发现如何兼容 12 家厂商差异，并同时守住 SSRF 与零泄露红线？
- **复用统一 SSRF 与无状态透传链路**：`/api/v1/byok/models` 直接依赖 `get_base_endpoint`（与业务推理共享同一套 `app/security/ssrf.py` 校验，拦截 `127.0.0.0/8`、`169.254.0.0/16`、`100.64.0.0/10` 等危险网段且公网强制 HTTPS），API Key 仅随请求头进入单次 `AsyncOpenAI(...).models.list()` 调用并在 `finally` 中 `close()`，日志经 `SecretRedactingFilter` 脱敏。
- **智能过滤与多模态分类（`_classify_models`）**：过滤掉 `rerank`、`whisper`、`tts`、`flux`、`dall-e` 等非文本/生图/音频模型后，按名称特征拆分为 `chat_models`（主流国产/海外旗舰关键词优先排序）、`vision_models` 与 `embed_models`（优先置顶本地已预置 `.npz` 索引的向量模型如 `BAAI/bge-m3`）；其中 `GPT-4o`、`Gemini`、`Claude` 等通用多模态旗舰同时保留在 `chat_models` 与 `vision_models` 中，而 `-vl`/`vl-`/`qvq` 等纯视觉模型不会误入对话列表。
- **12 厂商异构降级**：对于鉴权失败（`401` / `AuthenticationError`）直接明确提示 `API Key 无效或无访问权限`；对于未开放 `/models` 接口或接入点机制不同的厂商（`403/404/405/501` 或超时，如部分火山方舟 `ep-...` 接入点）返回 `supported: false` 与提示文案，前端平滑保留“常用推荐列表 + 手动输入”，绝不阻断使用。

### 19. GitHub Actions 三阶段 CI 门禁是怎么设计的？为什么无 Key 环境下还要跑 `--fake` Eval、350 行门禁和 Docker 容器冒烟？
- **三阶段流水线（`.github/workflows/ci.yml`）**：
  1. **`Backend (Lint · Test · 350-Line Gate · Eval)`**：执行 `uv sync --frozen`、`ruff check .`、`pytest -q`（112 条单测）、**7 个核心 Python 模块单文件行数 `<= 350` 硬门禁**，以及 `python -m eval.run --configs baseline,v1_bm25,v2_full --fake` 离线回归，断言 27 份数据集 `citation_hallucination_final == 0.0`、`schema_valid_rate == 1.0`、`f1 >= 0.50` 与 `rule_tool_accuracy >= 0.65`。
  2. **`Frontend (Vitest · TypeScript · Vite Build)`**：执行 `npm ci`、`npx vitest run`（13 文件 40 条单测）、`npm run build`（`tsc -p tsconfig.build.json --noEmit && vite build`），并校验 `backend/app/static/` 下 `index.html`、`eval_report.json` 与 `compare_rental_v1_v2.json` 产物完整性。
  3. **`Docker Build & Health Smoke`（`needs: [backend, frontend]`）**：在 Linux Runner 上实际构建多阶段生产镜像并 `docker run` 启动容器，轮询校验 `/api/v1/health` 返回 `status="ok"` 且 `kb_chunks=87`，并验证 `/compare` 与 `/eval` SPA 路由均返回 HTTP `200`。
- **工程价值**：`--fake` Eval 门禁防止重构破坏评分与归因脚本；350 行门禁约束核心状态机与规则引擎不发生“上帝文件”腐化；Linux Docker 冒烟直接补齐本地 Windows 开发机未装 Docker 的盲区，提前拦截静态资源路径或容器冷启动故障（首次 `Run #49255564731` 耗时 `1m51s` 一次全绿）。

---

## 三、数据出处核对表（100% 可溯源）

| 引用数据项 | 精确数值 | 权威出处文件与字段 / 命令 |
|---|---|---|
| 知识库法条总数 | 9 部法规共 **87** 条 | `backend/knowledge/build/chunks.json`（数组长度 `87`）、`docs/HANDOFF.md` 第 41 行 |
| 霸王条款 / 必备清单 / 领域词典 | **32** 条陷阱、**13** 项必备、**76** 领域词 | `backend/knowledge/traps.yaml`、`required_clauses.yaml`、`jieba_userdict.txt`、`docs/HANDOFF.md` 第 41 行 |
| 静态向量产物 | **220.92 KB**，shape **(87, 1024)** | `backend/knowledge/build/embeddings_siliconflow_bge-m3.npz`、`docs/core-notes.md` 冒烟记录第 1 节 |
| 核心 7 模块行数 | `splitter` **187**、`retriever` **229**、`rule_tools` **298**、`verifier` **200**、`orchestrator` **328**、`comparator` **311**、`eval/runner` **245**，合计 **1,798** 行 | `.github/workflows/ci.yml` 门禁脚本（Python `splitlines()`）实测、`docs/core-notes.md` 第 0 节 |
| 评测集规模与分类 | 共 **27** 份（`rental_traps` **8**、`labor_traps` **7**、`internship_traps` **4**、`adversarial_traps` **4**、`clean_negatives` **4**） | `backend/eval/reports/eval_report.json` → `dataset.total` & `dataset.by_category` |
| `baseline` 消融指标 | P=`0.9455`、R=`0.7761`、F1=`0.8525`、`clean_fpr`=`0.0588`、`clean_doc_fpr`=`0.25`、`hal_raw/final`=`0.6237`、`rule_acc`=`0.1569`、`avg_tokens`=`607.4`、`avg_latency_ms`=`9725.4` | `backend/eval/reports/eval_report.json` → `results.baseline` |
| `v1_bm25` 消融指标 | P=`1.0`、R=`0.8955`、F1=`0.9449`、`clean_fpr`=`0.0`、`hal_raw/final`=`0.0198`、`rule_acc`=`0.1569`、`avg_tokens`=`4505.4`、`avg_latency_ms`=`28370.1` | `backend/eval/reports/eval_report.json` → `results.v1_bm25` |
| `v2_full` 消融指标 | P=`1.0`、R=`1.0`、F1=`1.0`、`clean_fpr`=`0.0`、`clean_doc_fpr`=`0.0`、`hal_raw`=`0.0377`、`hal_final`=`0.0`、`quote_grounding_rate`=`1.0`、`rule_acc`=`1.0`、`schema_valid_rate`=`1.0`、`avg_tokens`=`4883.3`、`avg_latency_ms`=`27867.8`、`est_cost_cny`=`0.0202` | `backend/eval/reports/eval_report.json` → `results.v2_full` |
| 迭代轮次记录 | Round 0 F1=`0.9474` / rule_acc=`0.94` → Round 1 P=`1.0` / F1=`0.9458` → Round 2 R=`0.9701` / F1=`0.9848` / rule_acc=`0.9608` → Round 3 F1=`1.0` → Round 3b(4) F1=`1.0` / rule_acc=`1.0` | `backend/eval/reports/eval_report.json` → `iterations` |
| 实习协议零越界引用 | 全部 4 份实习协议 + `adversarial_04` 引用《劳动合同法》19/20 条数 = **0** | `backend/eval/reports/v2_full.raw.jsonl` 校验输出、`docs/core-notes.md` 冒烟记录第 5 节 |
| 视觉解析真实冒烟 | `Qwen/Qwen3-VL-32B-Instruct`，**623** Tokens，**3,667 ms**，100% 逐字还原 | `docs/core-notes.md` 冒烟记录第 3 节 |
| `labor_trap_01` 重录实测 | `high=5, medium=1, low=0, safe=5`，6/6 `citation_verified=True`，**9,313** Tokens，**35,149 ms** | `frontend/public/samples/labor_trap_01.json`、`docs/core-notes.md` 冒烟记录第 5 节 |
| 单条款追问真实冒烟 | 触发 1 次 `search_legal_kb`，流式 **453** 字，**2,145** Tokens，**27,006 ms** | `docs/core-notes.md` 冒烟记录第 4 节 |
| `compare_rental_v1_v2` 对比实测 | `changed_count=4`、`unchanged_count=12`、`estimated_saved_pct=75%`，**7,637** Tokens（`5547+2090`），**33,978 ms**，4/4 通过法条校验 | `frontend/public/samples/compare_rental_v1_v2.json`、`docs/core-notes.md` 冒烟记录第 8 节 |
| `/api/v1/byok/models` 自动发现实测 | 硅基流动真实 Key 返回 `supported=True`，`chat=67`、`vision=6`、`embed=8`、`indexed=['BAAI/bge-m3']` | 本地 `127.0.0.1:7860` 实测、`docs/core-notes.md` 冒烟记录第 8 节 |
| 魔搭线上 WS 实时流式验收 | DeepSeek 官方 Key 实测 `T+1.4s → 10.4s → 14.2s → 15.5s → 18.1s` 逐卡弹出，`16.9s / 9,354 Tokens`，3/3 通过校验 | `docs/HANDOFF.md` 第 4.2 节、`docs/core-notes.md` 冒烟记录第 8 节 |
| 自动化测试规模 | 后端 **112 passed**；前端 **13 个文件 40 passed** | `uv run pytest -q` 与 `npx.cmd vitest run` 实测输出 |
| GitHub Actions CI 实录 | 首次全量 CI `Run #49255564731`（`1m51s`）与文档更新 `Run #49259104161`（`56s`），Backend / Frontend / Docker 三阶段均 `success` | `.github/workflows/ci.yml`、`gh run view` 线上实录 |
