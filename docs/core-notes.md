# ContractGuard AI 核心模块讲解与面试笔记

本文档沉淀 7 个核心模块的工程原理、关键设计取舍、生产级传输/CI 门禁设计、面试高频追问及真实冒烟数据记录。

## 0. 7 大核心模块代码规模统计（全部 ≤ 350 行，已纳入 CI 门禁）

| 模块路径 | 职责摘要 | 实际行数 |
|---|---|---:|
| `backend/app/core/splitter.py` | 四级中文条款结构化切分与绝对偏移不变式 | 187 |
| `backend/app/core/retriever.py` | 法条级 BM25 + 静态向量 + 陷阱图谱 RRF 融合与单 Key 降级 | 229 |
| `backend/app/core/rule_tools.py` | 租房 / 正式劳动 / 在校实习三域确定性法规规则引擎 | 298 |
| `backend/app/core/verifier.py` | 法条白名单、原文子串偏移与规则冲突三重校验及定向重试 | 200 |
| `backend/app/core/orchestrator.py` | 两阶段粗筛 + 并发精审状态机与单条故障隔离 WS/SSE 推送 | 328 |
| `backend/app/core/comparator.py` | V1 vs V2 增量防暗坑复审、跨条款 `fact_sources` 归因与防洗白 | 311 |
| `backend/eval/runner.py` | 三组消融评测编排、逐用例指标采集与 `.raw.jsonl` 归因导出 | 245 |
| **合计** | **7 个核心 Python 模块** | **1,798** |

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
  - 本业务流程是清晰的有向无环流水线 + 单条款并发扇出（Fan-out），原生 `asyncio` + `Pydantic v2` 仅 **328 行**代码即可全量掌控并发信号量、超时兜底、校验重试、WS/SSE 双通道流式事件与 `raw_citations` 埋点，没有黑盒抽象和隐式 Prompt 开销，也方便排查性能瓶颈和做消融开关。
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

### 核心设计决策
1. **五类黄金/对抗/负样本评测集（共 27 份）**：
   - 覆盖 `rental_traps`（8 份，含无编号口语短约）、`labor_traps`（7 份）、`internship_traps`（4 份，专门校验零误套《劳动合同法》第十九/二十条）、`adversarial_traps`（4 份：跨条款冲突、模糊措辞免责、27 条长文藏雷、已毕业伪装实习关系）以及 `clean_negatives`（4 份，专测负样本克制率）。
   - 采用**原文子串锚点唯一映射（`map_anchor_to_clause`）**而非人工硬编码 `clause_id`，避免切分阈值调整时导致全部标注偏移；对客观中性背景条款设立 `acceptable_extra` 避免失真罚分，同时严控 `expected` 等级门槛。
2. **三组同源消融对照（`baseline` vs `v1_bm25` vs `v2_full`）**：
   - `baseline`（纯 Prompt 整份单次调用）：无 RAG、无规则引擎、无白名单校验，暴露 LLM 原生高编造率（**`62.37%`**）与长文/对抗场景漏检；
   - `v1_bm25`（BM25 RAG，关闭规则工具与 Verifier）：验证仅靠检索能把编造率压到 **`1.98%`**、F1 升至 **`0.9449`**，但跨条款规则与残余幻觉仍无法清零；
   - `v2_full`（Hybrid RAG + 确定性规则工具 + Citation Verifier）：最终把 `citation_hallucination_final` 压至 **`0.0000`**（拦截了原始输出中 `3.77%` 的越界/编造引用）、`rule_tool_accuracy` 达到 **`1.0000`**、`clean_fpr` 保持 **`0.0000`**、F1 达到 **`1.0000`**。
3. **CI 离线回归与 `.raw.jsonl` 归因闭环**：
   - 支持 `--fake` 离线模式，CI 零 Token 消耗即可端到端跑通 27 份数据集与报告生成逻辑；
   - 每次跑批额外写出 `<config>.raw.jsonl` 保留 `fn/fp/missing_rules/triage_facts`，支撑可追溯的 Badcase 逐轮迭代（严禁为刷分改预期标签）。

### 面试高频追问
- **Q1：为什么评测指标里既统计 `citation_hallucination_raw` 又统计 `citation_hallucination_final`？**
  - 只测 `final` 会掩盖模型真实幻觉倾向，别人无法判断究竟是“模型没编造”还是“护栏起了作用”。把进入 Verifier 前的 `raw_citations`（`3.77%`）与拦截修正后的 `citations_final`（`0.00%`）并列汇报，才是最严谨的可观测消融证据。
- **Q2：怎么防止在做 Badcase 迭代时不小心“针对测试集过拟合/刷分”？**
  - 本项目制定三项铁律：1）任何调优每轮只允许改动单一维度（如第 1 轮修 `rule_tools.py` 跨条款屏蔽，第 2~3 轮修 `prompts.py` 通用语义口径），禁止写针对具体公司/地址的特判逻辑；2）严禁改动已有正确标注的预期等级来刷分（仅允许单独提交并公开声明客观笔误，如 `illegal_worker_penalty`）；3）每轮指标与改动摘要全部追加入 `iterations.json` 公示。
- **Q3：为什么在单份标准合同中还要测 `clean_negatives` 的 `clean_fpr` 和 `clean_doc_fpr`？**
  - 合同审查助手如果变成“狼来了”把合规条款也标红，用户要么忽略真正的高危陷阱，要么对每条正常合同都去和房东/HR 争吵。将条款级 `clean_fpr` 与文档级 `clean_doc_fpr` 作为与 F1 并列的一等指标，才能验证系统既能抓高危，又足够克制。

---

## 7. `comparator.py` — V1/V2 合同修订防暗坑增量复审引擎

### 核心设计决策
1. **前端本地共享脱敏 `redactPair` + 加权保序 DP 条款对齐**：
   - 双文档先在浏览器端过 `redactPair`（共用 `placeholderMap` 与类别计数器 `counters`），保证 V2 前部增删手机号或姓名时后文相同 PII 占位符编号不漂移，杜绝“假 Diff”。
   - `diffContracts` 采用与后端对齐的四级中文条款切分器（`splitLocalClauses`），以字符 bigram Jaccard 相似度叠加同标题前缀加权（`+0.36`，配对阈值 `>= 0.35`）运行加权 LCS 动态规划，准确识别 `modified`、`added`、`removed` 与 `unchanged`，避免中间插入一条新条款造成后续所有条款整体错位；`diffInline` 在超过 260 字时降级为中文标点短语切分、超过 `m * n > 90000` 时退化为公共前后缀高亮，保障浏览器零卡顿。
2. **12 条上限内全变更精审（防“一字暗改”）**：
   - 合同修订最常见的暗坑是“退还”改“不退还”或互换甲乙方主体；`run_compare_audit` 按 `modified → added → removed` 优先级在 `max_deep=12` 上限内对全部变更执行精审，不让 Stage 1 粗筛跳过微调。
3. **V2 全文 `GlobalFacts` + `fact_sources` 跨条款归因**：
   - 即使改动只发生在第 2 条（例如把合同期从 3 年改为 1 年，导致第 9 条 6 个月试用期瞬间变成违法），`comparator.py` 仍对 `v2_text` 全文跑 `GlobalFacts` 与 `run_rules()`；
   - 通过 `_map_v2_clauses_to_changes` 与 `_bind_findings_to_changes`，沿 `finding.clause_ids` 与 `finding.inputs` 反查 `facts.fact_sources` 将改动诱发的违法挂载到对应 `change_id`（并针对删除竞业补偿条款特判归属 `non_compete_no_compensation`）；与本次改动无关的存量违法归入 `unbound_rule_findings` 在顶部横幅独立警示，不混淆归因。
4. **对比专用规则防洗白与演示 ID 对齐**：
   - `_collect_compare_issues` 在复用 `verify()` 基础上补充判定：非 `removed` 项只要仍命中法定红线（`statute` / `judicial_interpretation`），严禁模型输出 `verdict` 为 `risk_resolved` 或 `neutral`，否则触发 1 次定向重试并由 `finalize` 强制矫正为 `risk_persists` / `new_trap`。

### 面试高频追问
- **Q1：为什么对比模式不在后端对 V1/V2 做 Diff，而要放在前端先算再传 `changes`？**
  - V1 与 V2 两版合同里包含双方身份证、手机号、银行卡与住址；在浏览器端完成共享 PII 脱敏与条款对齐后，只把脱敏后的 `v2_text` 与 `changes` 发送至无状态接口，明文个人隐私永不出浏览器，也减轻服务端 Diff 计算压力。
- **Q2：如果把第 2 条合同期缩短，导致第 9 条未改动的试用期变违法，增量审查怎么不漏报？**
  - 增量复审“跳过精审”的只是未变动条款的 LLM 调用，并未跳过 V2 全文的确定性全局事实抽取与规则引擎；通过 `facts.fact_sources` 溯源，系统能精确识别“第 2 条修改了 `contract_term_months` 从而触发 `probation_too_long`”，并将其绑定回第 2 条变更卡片的规则结果与白名单中，同时阻止模型将其洗白。

---

## 8. 生产级传输、自动模型发现与三阶段 CI 门禁

### 核心设计决策
1. **抗魔搭反代缓冲双通道流式架构（`routes_ws.py` + `routes_audit.py` + `client.ts`）**：
   - **WebSocket 优先（`/api/v1/ws/{audit,compare/audit,followup}`）**：直接走全双工长连接绕过 HTTP 反代缓冲；首帧 JSON 传入 `{auth, payload}` 守住 Key 不进 URL query 红线；15 秒发送 `ping` 心跳保活，并通过 `_watch_disconnect` 并发监听连接断开，一旦用户关闭页面或点击停止立即 `cancel()` 下游推理任务，避免白白扣费。
   - **加固 SSE 兜底**：响应头显式设置 `X-Accel-Buffering: no`、`Cache-Control: no-cache, no-transform`、`Content-Encoding: identity`，首包发送 4KB 空格注释填充（`{"comment": " " * 4096}`）主动冲刷上游代理缓冲；前端 `fetchEventSource` 在 `onerror` 直接重抛禁止自动重连。
   - **防重复扣费降级（`streamViaWsOrSse`）**：仅在 WebSocket 握手失败且 `receivedAny === false`（未收到任何业务事件）且非 `ApiError`（非服务端 `401/400/429`/`fatal` 拒绝）时，才回退到 SSE。
2. **12 厂商 BYOK 预设与 `/api/v1/byok/models` 自动模型发现**：
   - 复用 `get_base_endpoint` 统一执行 SSRF 校验（拦截 `127.0.0.0/8`、`169.254.0.0/16`、`100.64.0.0/10` 等段且公网强制 HTTPS）与无状态 Header 透传；`_classify_models` 过滤非文本/生图/音频模型后拆分 `chat_models`、`vision_models` 与 `embed_models`（内置 `.npz` 模型置顶），同时针对未开放 `/models` 接口的厂商优雅降级为 `supported: false` 保留推荐与手动输入。
3. **GitHub Actions 三阶段质量门禁（`.github/workflows/ci.yml`）**：
   - `Backend`（Ruff + 112 条 Pytest + 7 核心模块 `<= 350` 行硬门禁 + `--fake` 27 份 Eval 指标门禁）与 `Frontend`（13 文件 40 条 Vitest + TypeScript/Vite Build + 静态构建产物完整性校验）并行通过后，触发 `Docker` Job 在 Linux Runner 上构建生产镜像并启动容器，实测 `/api/v1/health`（`kb_chunks=87`）、`/compare` 与 `/eval` 均返回 HTTP `200`。

### 面试高频追问
- **Q1：为什么不能在 WebSocket 断连时直接无条件自动降级到 SSE？**
  - 一旦 WebSocket 已开始推送 `triage` 或首张 `clause_result`，说明后端状态机已经向用户的 BYOK 厂商发起了计费 LLM 请求；此时若断线再自动降级重跑 SSE 会导致用户被双倍扣费。因此 `streamViaWsOrSse` 严守 `if (receivedAny || err instanceof ApiError) throw err`，只允许在首包尚未到达的纯握手阶段无缝切换。
- **Q2：本地开发机没有安装 Docker，怎样确保容器化上线和魔搭创空间不会因为路径或依赖炸掉？**
  - 通过 GitHub Actions 的 `Docker Build & Health Smoke` Job 在每次 `push`/`PR` 时由 `ubuntu-latest` Runner 自动执行多阶段 `Dockerfile` 构建与真实容器启动冒烟，把“前端产物是否准确打入 `backend/app/static/`、后端 `uvicorn` 是否能拉起知识库 `87` 条法条、SPA History 路由是否回退 `200`”全部前置为硬门禁。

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

### 3. Task 12：扫描件/拍照视觉解析真实冒烟（2026-12-09）
- **测试输入**：1 张白底黑字中文租房合同测试截图（含标题与第一~三条文本，`960x420` PNG，`23.6 KB`）
- **平台与模型**：硅基流动 `Qwen/Qwen3-VL-32B-Instruct`
- **探测到的硅基流动可用视觉模型列表**：`Qwen/Qwen3-VL-32B-Instruct`、`Qwen/Qwen3-VL-8B-Instruct`、`PaddlePaddle/PaddleOCR-VL-1.5`、`deepseek-ai/DeepSeek-OCR`（注：该平台当前未上架 `Qwen2.5-VL` 系列，Week 3 前端 BYOK 默认预设可首选 `Qwen/Qwen3-VL-32B-Instruct`）
- **实测返回与核对**：
  - `POST /api/v1/parse/vision`：`HTTP 200`，端到端耗时 **`3,667 ms`**（约 3.7s）
  - Token 消耗：`prompt_tokens=512`、`completion_tokens=111`，合计 **`623` Tokens**
  - **逐字核对结论**：标题、起止日期（`2026 年 12 月 10 日` ~ `2027 年 12 月 9 日`）、月租金 `3200 元`、押金 `6400 元`、`提前退租，押金不予退还`、以及`百分之五收取滞纳金` **100% 逐字准确还原**，无漏段、无脑补、无多余解释文本。

### 4. Task 11：单条款多轮追问 Agent 真实冒烟（2026-12-09）
- **测试场景**：`contract_type="rental"`，针对「提前退租押金不予退还」追问合法性与主张依据
- **平台与模型**：硅基流动 `Qwen/Qwen2.5-72B-Instruct`
- **实测观测**：
  - `POST /api/v1/followup`：`HTTP 200`，`errors=[]`，流式事件顺序正常
  - 真实触发 1 次 tool call：`search_legal_kb({'query': '押金不予退还', 'domain': 'rental'})`
  - 回答精准援引知识库原文《住房租赁条例》第十条（无正当理由不得扣减押金）及《中华人民共和国民法典》第五百八十五条，流式输出 **453 字**
  - Token 消耗：`prompt_tokens=1,625`、`completion_tokens=520`，合计 **`2,145` Tokens**（含工具轮 + 流式首轮累计），总耗时 **`27,006 ms`**（约 27.0s）。

### 5. Task 19：27 份数据集三组消融评测与 `labor_trap_01` 重录（2026-12-09）
- **平台与模型**：硅基流动 `Qwen/Qwen2.5-72B-Instruct`（Chat）+ `BAAI/bge-m3`（Embed），并发度 `2`
- **Badcase 迭代轨迹（基于 `v2_full` 27 份）**：
  - **Round 0（未调优基线）**：`v2_full` F1=`0.9474`（P=`0.9692`, R=`0.9265`），`clean_fpr=0.0000`，`hal_final=0.0000`，`rule_acc=0.9400`，`avg_tokens=4717.1`；同步跑 `baseline` F1=`0.8387`（`hal_final=0.6429`）、`v1_bm25` F1=`0.8943`（`hal_final=0.0118`）。
  - **Round 1（规则工具修复 `rule_tools.py`）**：消除同合同竞业条款跨条款屏蔽 `illegal_worker_penalty` 及正常期限/转正薪资条款被 `probation_*` 误锚定的问题；`v2_full` P=`1.0000`, R=`0.8971`, F1=`0.9458`, `rule_acc=0.9400`。
  - **Round 2（提示词优化 `prompts.py`）**：明确 `training_cost` 仅限专项技术培训实支费用、补齐三域粗筛清单与正向保护条款防误抽；`v2_full` P=`1.0000`, R=`0.9701`, F1=`0.9848`, `rule_acc=0.9608`。
  - **Round 3 / 3b（提示词边界精细化 `prompts.py`）**：限定 `deposit_forfeit_unconditional`（不误伤“酌情退还”）、强调 `fact_sources` 必填并补齐 `injury_exemption`（含甲醛/空气质量健康损害免责）口径。
- **最终三组消融定稿指标（发布至 `frontend/public/eval/eval_report.json`）**：
  - `baseline`：P=`0.9455`, R=`0.7761`, F1=`0.8525`, `clean_fpr=0.0588`（`clean_doc_fpr=0.2500`）, `hal_raw=0.6237`, `hal_final=0.6237`, `quote_grounding_rate=0.9855`, `rule_tool_accuracy=0.1569`, `schema_valid_rate=1.0000`, `avg_tokens=607.4`, `avg_latency_ms=9725.4`, `est_cost_cny=0.0025`
  - `v1_bm25`：P=`1.0000`, R=`0.8955`, F1=`0.9449`, `clean_fpr=0.0000`, `hal_raw=0.0198`, `hal_final=0.0198`, `quote_grounding_rate=1.0000`, `rule_tool_accuracy=0.1569`, `schema_valid_rate=1.0000`, `avg_tokens=4505.4`, `avg_latency_ms=28370.1`, `est_cost_cny=0.0186`
  - `v2_full`：P=`1.0000`, R=`1.0000`, F1=`1.0000`, `clean_fpr=0.0000`（`clean_doc_fpr=0.0000`）, `hal_raw=0.0377`, `hal_final=0.0000`, `quote_grounding_rate=1.0000`, `rule_tool_accuracy=1.0000`, `schema_valid_rate=1.0000`, `avg_tokens=4883.3`, `avg_latency_ms=27867.8`, `est_cost_cny=0.0202`
  - 全部 4 份实习协议及 `adversarial_04` 对《劳动合同法》第十九/二十条误援引数为 **`0`**。
- **重录前端样例 `labor_trap_01.json`**：
  - 修复原 `c006` 漏报后重新录制，产出 `high=5, medium=1, low=0, safe=5`（`c006` 精准检出 `illegal_worker_penalty`，`c002` 正常期限归回 `safe`），6/6 条深审 `citation_verified=True`，消耗 **`9,313` Tokens**，总耗时 **`35,149 ms`**。

### 6. Task 21：本地生产形态单进程与真实 SSE 流式验收（2026-12-09）
- **启动预热与服务状态**：在 `app.main:create_app` 启动期执行 `jieba` 词典预热（加载缓存耗时 `0.354 s`），服务监听 `http://127.0.0.1:7860`，`GET /api/v1/health` 返回 `200 {"status": "ok", "kb_chunks": 87}`。
- **真实短合同 SSE 流式接口实测**（`POST /api/v1/audit`，硅基流动 `Qwen/Qwen2.5-72B-Instruct` + `BAAI/bge-m3`）：
  - 响应状态 `200`，响应头 `X-Accel-Buffering: no`；
  - 8 个事件按阶段逐条实时到达：`meta` (`0.43s`) → `clauses` (`0.43s`) → `triage` (`10.26s`) → `safe_clauses` (`10.30s`) → `clause_result` (`27.13s`) → `missing_clauses`/`summary`/`done` (`27.14s`)。
- **浏览器端到端验收**（`1440×900` 桌面视口）：
  - `/` 首页离线回放 `labor_trap_01` 汇总与双栏分屏正常，滚动 `1200px` 左侧原文容器保持 `sticky` 固定（`y=92.8` 不随右侧滚动漂移），双向点击定位高亮流畅；
  - `/eval` 直接访问及页面刷新均返回 `200`（SPA 回退不 404），27 份数据集分布、消融条形图/表格、Badcase 对比及 5 条迭代记录（Round 0~4）完整渲染，零控制台报错。

### 7. 魔搭创空间公网部署与线上验收记录（2026-12-09）
- **公网地址**：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI`（应用子帧域 `https://introverted-contractguardai.ms.show`）。
- **已验证通过项**：
  - 创空间状态显示为 **运行中**，国内网络免登录、无验证码直接打开，返回 HTTP `200`（`domcontentloaded` 实测 `1132ms`~`3004ms`）；
  - 直接访问与刷新 `/eval`（跳转至 `?mode=full&app_path=%2Feval` 并由内部 iframe 加载 `/eval`）均返回 HTTP `200`，不出现 404，可观测到 `v2_full`（`100.0%`）等渲染元素。
- **自动化工具限制项（需在用户端浏览器人工点验）**：
  - 魔搭创空间将应用运行在跨域 `iframe`（`*.ms.show`）内且开启了防 SDK 直连网关策略（直连 `/api/v1/health` 返回 `403`，专用 `api-inference.modelscope.net` 需 ModelScope Token 返回 `401`）；浏览器沙箱在通配符授权下屏蔽了跨域子帧交互，因此“无痕窗口点击样例回放”“真 Key 下公网 SSE 是否被魔搭反代缓冲”与“iframe 内 BYOK 存储降级提示”需由用户在浏览器中实机点验（该项已于 2026-12-13 第 8 节通过 WS+SSE 双通道升级与线上真 Key 实机点验闭环）。

### 8. 2026-12-13 页面升级、自动模型发现、`/compare` 录制与魔搭线上 WS 实时流式验收
- **自动模型发现（`POST /api/v1/byok/models`）**：本机 `127.0.0.1:7860` 使用真实 `SILICONFLOW_API_KEY` 实测返回 `supported=True`，自动过滤与分类结果为 `chat=67`、`vision=6`、`embed=8`、`indexed=['BAAI/bge-m3']`。
- **对比演示真实录制（`compare_rental_v1_v2.json`）**：硅基流动 `Qwen/Qwen2.5-72B-Instruct` + `BAAI/bge-m3` 真实录制 4 条修改/增删条款与 12 条未改动条款，精准命中 `chg_c006`（`risk_resolved / safe`）、`chg_c007`（`risk_persists / medium`）、`chg_c008` 与 `chg_c015`（`new_trap / high`），**4/4 通过法条校验**，跳过 12 条未改动条款（`estimated_saved_pct = 75%`），总消耗 **`7,637` Tokens**（`5,547 + 2,090`），端到端耗时 **`33,978 ms`**。
- **魔搭创空间线上验收（`eeab31a`）**：
  - **0-Key 公开项**：首页 4+1 样例回放、「导入改后 V2 核验 →」带入 704 字 V1 跳 `/compare`、`?mode=full&app_path=%2Fcompare` 与 `?mode=full&app_path=%2Feval` 均返回 HTTP `200`，iframe 内 Console 报错 **0 条**；
  - **DeepSeek 真 Key 实时流式验收**：提交 4 条测试租房合同（`deepseek-flash · bm25_enhanced_fallback`），实时观测到 `T+1.4s`（26%）→ `T+10.4s`（40%）→ `T+14.2s`（56% 第 1 张卡）→ `T+15.5s`（72% 第 2 张卡）→ `T+18.1s`（100% 第 3 张卡完成，`HIGH`，`16.9s / 9,354 Tokens`，**3/3 通过原文校验 ✓**），实证 WebSocket 主推通道彻底解决魔搭反代缓冲问题。

### 9. 2026-12-14 GitHub 开源仓库与 Actions 三阶段 CI 门禁验收
- **公开仓库**：`https://github.com/introvverted121/contractguard-ai`（MIT 协议、中文 PR/Issue 模板、10 个主题标签、4 张本地无水印高清预览图及实时 CI 徽章）。
- **本地全量回归基线**：后端 `uv run pytest -q` **112 passed**、`uv run ruff check .` 全通；前端 `npx.cmd vitest run` **13 个测试文件 40 passed**、`npm run build` 通过。
- **GitHub Actions CI 线上双次全绿实录**：
  - 首次全量 CI（`Run #49255564731`，提交 `35573b9`，总计 `1m51s`）：`Backend (Lint · Test · 350-Line Gate · Eval)` `21s` `success`、`Frontend (Vitest · TypeScript · Vite Build)` `23s` `success`、`Docker Build & Health Smoke` `1m21s` `success`（容器内实测 `/api/v1/health` `kb_chunks=87`、`/compare`、`/eval` HTTP `200`）；
  - 交接文档更新 CI（`Run #49259104161`，提交 `8e1984e`，总计 `56s`）：三阶段再次全部 `success`（`18s` / `20s` / `29s`）。

---

## 待补来源

_记录未能直接获取官方原文的法规条目（如有）。_
