# ContractGuard AI 核心模块讲解与面试笔记

本文档沉淀 6 个核心模块的工程原理、关键设计取舍、面试高频追问及真实冒烟数据记录。

---

## 1. `splitter.py` — 合同结构化条款切分与偏移映射

### 核心设计决策
1. **四级中文条款层级探测（L1 → L4）**：
   - 优先匹配 `第X条`（L1），其次 `一、`（L2）、`1.`（L3）、`（一）`（L4），选取**出现 ≥ 3 次的最高层级**作为切分边界，低层级子项保留在主条款内部，避免把“第一条”下面的“1. 2. 3.”拆碎导致上下文丢失。
2. **字符级绝对偏移不变式（Offset Invariant）**：
   - 切分全过程保持 `normalized_text[c.start:c.end] == c.text`，且后续 `Verifier` 会把原文引用片段映射回 `clause.start + local_offset`，使前端分屏左侧原文高亮与右侧风险卡片实现精确双向定位、不漂移。
3. **无编号纯段落与超长/超短条款兜底**：
   - 针对微信复制等无编号大段合同，按 `。；;` 句末标点累积切分（阈值 50 字/条，偏离说明：原计划描述 80 字但对应 160 字无编号测试用例期望 ≥ 3 条，调整为 50 字以更好适配短段落合同）；
   - 超过 600 字的长条款按句末拆分为多条并追加 `（续）` 标题；不足 8 字的碎片条款自动并入相邻条款。

### 面试高频追问
- **Q1：为什么不能把“1. 2. 3.”全部和“第一条”一起拆开？**
  - 真实合同中，一条主条款下的 `(1)(2)(3)` 往往共享主语或前提条件（例如“出现下列情形之一甲方有权解除：1. … 2. …”），拆开后单看第 2 项会丢失“甲方有权解除”的主体语境。选定单一最高主层级（出现 ≥ 3 次）可保住条款语义完整。
- **Q2：怎么保证前端高亮偏移量不因为空格、换行或脱敏占位符错位？**
  - 前端先完成 PII 脱敏后再发给后端；后端在入口执行 `normalize_text` 并把 `normalized_text` 随 `clauses` 事件一起发回前端，前端**只渲染后端返回的 `normalized_text`**，从而保证前后端字符串坐标系完全一致。

---

## 2. `retriever.py` — 法条级混合检索与单 Key 优雅降级

### 核心设计决策
1. **为什么采用法条级切分（Article-level Chunking），而不是固定 500 字滑窗？**
   - 法律条文的语义边界天然就是“第 X 条”。固定长度切片会把前后无关法条混在一起或把一条核心条件（如《劳动合同法》第 19 条四档试用期）截断，导致检索噪声和后面 `CitationVerifier` 校验失真。法条级切分让每个 Chunk 唯一对应 `(law_key, article_num)`，天然支持白名单校验与精确溯源。
2. **为什么用 RRF（Reciprocal Rank Fusion）融合，而不是直接对 BM25 和余弦相似度做线性加权？**
   - BM25 分数无界（随文档长度和词频浮动，可能 2.5 也可能 28.0），余弦相似度则在 `[0, 1]` 区间；不同查询的分数分布尺度完全不可比，写死 `0.5 * bm25 + 0.5 * cos` 极不稳定。
   - **RRF（k=60）只依赖各路排名的名次倒数 $\sum \frac{1}{k + rank}$**：对量纲完全不敏感，且平滑系数 `k=60` 能避免第 1 名与第 2 名差距过大，同时显著奖励“多路同时排在前列”的共识法条。
3. **三路召回 + 单 Key 优雅降级**：
   - **BM25（配合 `jieba_userdict.txt` 领域词典）**：精准抓“押二付一”“自然损耗”“竞业限制”等专有词；
   - **静态预计算向量矩阵（`.npz` + `numpy` 矩阵乘）**：捕获口语化霸王条款（如“干不够一年扣押金”→《民法典》第 585 条违约金调减），无需部署独立向量库，内存开销 < 4MB；
   - **霸王条款信号图谱（`traps.yaml`）**：把高频踩坑话术显式锚定到核心法条作为第 3 路排名；
   - **优雅降级**：当用户仅配置 DeepSeek 等无官方 Embedding 接口的 Key、或云端 Embedding 超时失败时，自动降级为 `bm25_enhanced_fallback`（条款前 300 字 + 命中陷阱扩展词的 BM25 + 陷阱关联图谱），并在 Trace 面板透明展示，保证系统 100% 可用。
4. **Domain 元数据隔离**：检索前严格按 `contract_type in chunk.domain or "general" in chunk.domain` 过滤，确保租房场景不召回劳动法、在校生实习场景不误召回《劳动合同法》试用期法条。

### 面试高频追问
- **Q1：为什么不在服务端引入 FAISS / Milvus / Chroma？**
  - 本项目法条知识库规模约百条级（< 4MB），用 `numpy` 内存矩阵乘完成 1 次批量相似度计算仅需亚毫秒级，省去了外部向量库容器与运维成本，镜像体积和内存（< 512MB）更适合轻量化部署；如果未来扩展到上万份地方法规和判例，再平滑切换为 `pgvector` 或独立向量服务。
- **Q2：RRF 公式里的 `k=60` 有什么含义？**
  - `k` 是平滑常数（出自 Cormack 等人的经典 RRF 论文）。`k` 太小会过度放大单路第 1 名的权重（近似赢者通吃）；`k=60` 使得 rank 1 (`1/61`) 与 rank 2 (`1/62`) 差距温和，从而让“BM25 排第 2 且向量排第 2”的交叉共识法条能胜过“只在单一路径排第 1”的偶然结果。
- **Q3：为什么批量调用 `embed(texts)` 而不是每条条款单独请求一次？**
  - Stage 2 最多有 12 个疑似条款，若逐条调 Embedding 会产生 12 次 HTTP RTT 延迟且容易触发限流；合并为 1 次批量 Embedding 请求，延迟从秒级串行降为单次网络往返。

---

## 3. `rule_tools.py` — 三域确定性法规规则工具

### 核心设计决策
1. **为什么把数值对比与法定上限判断交给确定性 Python 代码，而不是全权交给 LLM？**
   - 大模型在跨条款数值计算与分段边界判断上天然不稳定（例如把“1 年期合同试用期 3 个月”误判为合法，或算错 80% 试用工资底线）。
   - 由 Stage 1 负责把各条款数值抽成结构化 `GlobalFacts`（带 `fact_sources` 条款溯源），再由纯 Python 规则引擎执行精确分段判定，把“确定性法规计算准确率”拉到 **100%**，且规则命中的条款会强制进入 Stage 2 深审，绝不因 LLM 漏检而放过。
2. **`statute` / `judicial_interpretation` 与 `heuristic` 的严格分级**：
   - 法定红线（如《劳动合同法》第 19 条试用期上限、第 20 条 80% 工资、第 25 条违约金禁令、《民法典》第 506 条人身损害免责无效）标注 `basis="statute"` 或 `judicial_interpretation`，并在校验器 `Verifier` 中对 LLM 拥有强制升危权（禁止把法定违法洗白成 `safe`）。
   - 经验阈值（如租房违约金 ≥ 2 个月租金、押金 > 3 个月租金）标注 `basis="heuristic"`，前端明确提示“经验提示，需结合实际损失判断”，既避免误导用户，也防止对合法高押金商业场景产生硬性误判。
3. **正式劳动合同 vs 在校生实习协议的法理隔离**：
   - 在中国司法实践中，全日制在校生实习依据原劳动部《意见》第 12 条原则上不适用《劳动合同法》，不存在法定试用期上限。`run_rules("internship", ...)` 独立路由至 `check_internship_traps`，绝不援引《劳动合同法》第 19、20 条；同时针对“已毕业却仍签实习协议”和“全职 ≥ 40 小时/周”提供“伪装劳动关系”预警。

### 面试高频追问
- **Q1：如果用户上传了一份跨条款隐蔽违约的合同（第 2 条写租期 1 年，第 9 条才写试用期 6 个月），单条款 RAG 怎么能发现？**
  - 这正是 `GlobalFacts` + `fact_sources` 跨条款聚类的作用：Stage 1 通读全合同把第 2 条的 `contract_term_months=12` 和第 9 条的 `probation_months=6` 汇聚到同一份 `GlobalFacts`，规则引擎即可跨条款算出血亏违法，并同时把两条 `clause_ids` 推入深审。
- **Q2：为什么 `rental_penalty_high` 只标 `heuristic` 而不直接判 `statute` 违法？**
  - 因为《民法典》第 585 条与《合同编通则解释》第 65 条的基准是“超过**实际造成损失**的 30%”，而非直接以“几个月租金”划线；若出租人确实投入了高额定制装修损失，2 个月租金未必过分高于损失，因此用 `heuristic` 做谨慎提示是最严谨的法理设计。

---

## 4. `orchestrator.py` — 两阶段粗筛 + 并发精审状态机

### 核心设计决策
1. **为什么采用“两阶段粗筛（Triage）+ 并发精审”而非全量 1-Clause-1-Call？**
   - 一份 15~25 条的合同中，首部、常规交付、签字等无风险条款占 60% 以上；若逐条调 RAG + 精审，Token 消耗会飙升至 30k~60k。
   - **Stage 1（1 次轻量调用）** 负责抽全局事实 `GlobalFacts` 与粗筛疑似条款，把需要进 Stage 2 深审的条款收敛到 4~10 条，单份合同总消耗压至 **8k~18k Tokens**（节省 60%+ 成本与等待时长）。
2. **规则命中强制并集（防粗筛漏报）**：
   - `suspect = rule_ordered ∪ llm_suspects`：即使 Stage 1 的 LLM 粗筛把某个藏在长段落里的超期试用期漏掉了，只要确定性 Python 规则工具命中了 `fact_sources` 里的条款，状态机就会**强制将其拉入 Stage 2 深审**，不会因为粗筛失误造成高危漏报。
3. **信号量并发与单条故障隔离**：
   - 使用 `asyncio.Semaphore(5)` 控制深审并发度，避免打爆 BYOK 厂商 QPS 限流；通过 `asyncio.as_completed` 每审完一条立即通过 SSE 推送前端渲染，大幅改善首卡可见延迟。
   - 单条条款超时或连错 2 次返回非法 JSON 时，只向前端发送带 `clause_id` 的 `error` 事件，其余条款、`missing_clauses`、`summary` 和 `done` 照常完成。
4. **`meta.retrieval_mode` 与 `trace.retrieval_mode` 的关系**：
   - `meta` 在审查开始前发送，反映基于配置预测的预期检索模式（如 `hybrid`）；若检索阶段发生 Embedding 超时或未知模型降级，实际执行模式会在每条卡片的 `trace.retrieval_mode` 中忠实记录为 `bm25_enhanced_fallback`。

### 面试高频追问
- **Q1：为什么不用 LangGraph / LangChain 来编排这个状态机？**
  - 本业务流程是清晰的有向无环流水线 + 单条款并发扇出（Fan-out），原生 `asyncio` + `Pydantic v2` 仅 ~270 行代码即可全量掌控并发信号量、超时兜底、校验重试与 `raw_citations` 埋点，没有黑盒抽象和隐式 Prompt 开销，也方便排查性能瓶颈和做消融开关。
- **Q2：如果合同长达 40 条且全都有问题，怎么防止 BYOK 账单失控？**
  - 状态机设硬上限 `max_deep=12`，超出部分记入 `triage.skipped_suspect_ids` 透明告知用户与前端，同时入口 `AuditRequest` 限制上限 30,000 字符。

---

## 5. `verifier.py` — 法条引用与原文忠实度校验器

### 核心设计决策
1. **为什么用纯程序化白名单校验，而不是再调一次 LLM 做“Self-Check Judge”？**
   - 用 LLM 检查法条是否存在本身也会幻觉，且每次多 1 次 LLM 调用延迟和成本双翻倍。
   - `CitationVerifier` 通过 `normalize_law_name` + `parse_article_num` 把模型的非标准引用（如 `《民法典》第585条`）精确映射回 `chunk_id`，与本条款检索召回池及规则工具绑定白名单做确定性集合比对：**要么精确命中真实官方原文，要么当场拦截**，零概率放过编造条号。
2. **三重硬校验与“定向自修正重试 1 次”闭环**：
   - `citation_not_allowed`：引了白名单外的法条（防张冠李戴或编造第九百九十九条）；
   - `quote_not_in_clause`：引用的 `evidence_quote` 不是本条款原文的精确子串（防前端高亮错位与虚构原文）；
   - `rule_conflict`：确定性法规规则已判定高危违法，但模型却给出 `safe`/`low`（防止 LLM 洗白法定红线）。
   - 发现任意问题时，只触发 **最多 1 次** 定向自修正重试（把报错明细与合法法条白名单塞给模型）；若二次仍不过，则由 `finalize()` 强制剥离非法引用、还原绝对字符偏移或空引用、按确定性规则强制升危，并标记 `citation_verified=False` 与 `人工复核提示`。

### 面试高频追问
- **Q1：模型引用 `《民法典》第585条` 而知识库里存的是 `中华人民共和国民法典 第五百八十五条`，怎么避免误杀？**
  - 先用 `normalize_law_name` 去书名号并走同义词表映射到 `civil_code`，再用 `parse_article_num` 将中文数字和阿拉伯数字统一转成整数 `585`，拼接标准 `chunk_id="civil_code-585"` 查注册表，兼顾格式宽容度与语义精确性。
- **Q2：为什么重试次数上限设为 1 次而不是 3 次？**
  - 实测带明确白名单和错误原因的 1 次定向重试即可修复绝大部分格式/越界引用；设置上限 1 次可把最坏情况下的额外 Token 和延迟锁定在可控范围（`<= 2x`），避免无效死循环，兜底剥离与降级保证即使 1 次重试失败也不会出现编造法条。

---

## 6. `eval/runner.py` — 黄金/对抗评测集与消融引擎

_待 Task 19 完成后补充。_

---

## 冒烟记录

### 1. 静态法条向量构建（2026-12-09）
- **平台与模型**：硅基流动 `BAAI/bge-m3`（1024 维）
- **产物**：`knowledge/build/embeddings_siliconflow_bge-m3.npz`，体积 `220.92 KB`，矩阵 shape `(87, 1024)`，已完成 L2 范数校验。

### 2. Task 10：BYOK 连通性测试与 SSE 审查全链路真实冒烟（2026-12-09）
- **测试输入**：`backend/tests/fixtures/rental_smoke.json`（租房合同 `contract_type="rental"`）
- **平台与模型**：硅基流动 `Qwen/Qwen2.5-72B-Instruct`（Chat）+ `BAAI/bge-m3`（Embed）
- **接口返回**：
  - `GET /api/v1/health`：`200 {"status": "ok", "kb_chunks": 87}`
  - `POST /api/v1/byok/test`：`200 {"chat_ok": true, "embed_ok": true, "vision_configured": false, "retrieval_mode": "hybrid", "error": null}`
  - `POST /api/v1/audit`：`200`，响应头 `X-Accel-Buffering: no`，实际检索模式 `hybrid`
- **状态机与校验观测**：
  - Triage（`12.44s`）检出 7 条疑似条款（`c004/c006/c007/c008/c009/c010/c012`）与 3 条确定性规则（`deposit_forfeit_unconditional`、`rental_penalty_high`、`injury_exemption_void`）
  - 7 条深审全部 `verified=True`，其中 `c009` 实际触发 1 次定向自修正重试（`retried=True`）并校验通过，最终法条编造率为 `0%`
  - 缺失条款检出 `rental_deposit_refund_deadline`；整体风险 `high`（`high=5, medium=2, low=0, safe=8`）
- **性能与成本**：`prompt_tokens=7,755`、`completion_tokens=3,477`，合计 **`11,232` Tokens**（落在 8k~18k 预期区间），端到端耗时 **`39,825 ms`**（约 39.8s）。

### 3. Task 11/12：视觉解析与追问真实冒烟阻塞记录（2026-12-09）
- **离线验证**：`POST /api/v1/followup` 与 `POST /api/v1/parse/vision` 的离线单元测试、流式 SSE / 文件拦截校验与 `ruff check .` 均已全量通过（`89 passed`）。
- **线上真实冒烟阻塞**：使用当前硅基流动 Key 调用 `/api/v1/parse/vision` 与 `/api/v1/followup` 时，因前期向量预计算与 Task 10 全链路审查冒烟消耗完账户额度，硅基流动全线模型（含 `Qwen/Qwen3-VL-32B-Instruct`、`Qwen/Qwen3-VL-8B-Instruct`、`Qwen/Qwen2.5-7B-Instruct` 等）均返回 **`HTTP 402` (`code=30001: Sorry, your account balance is insufficient`)**；待账户充值或补充阿里云百炼 / 其他平台 Key 后，在 Task 18 / Week 4 Eval 前补跑视觉转录与追问 tool calling 真实冒烟。
- **探测到的硅基流动当前可用视觉模型 ID**（来自 `GET /v1/models`，供 Week 3 前端 BYOK 预设列表参考）：`Qwen/Qwen3-VL-32B-Instruct`、`Qwen/Qwen3-VL-8B-Instruct`、`PaddlePaddle/PaddleOCR-VL-1.5`、`deepseek-ai/DeepSeek-OCR`。

---

## 待补来源

_记录未能直接获取官方原文的法规条目（如有）。_
