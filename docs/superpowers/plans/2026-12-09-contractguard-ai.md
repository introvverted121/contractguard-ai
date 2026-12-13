# ContractGuard AI（契盾 AI）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 3~4 周内交付一个可线上演示的「租房 / 正式劳动合同 / 在校生实习协议」避坑审查 Agent：浏览器本地脱敏 → 两阶段粗筛+并发精审 → 法条防幻觉校验 → SSE 流式分屏报告 → 追问，外加可复现的 Eval 消融报告。

**Architecture:** 前端 React+TS+Vite 负责本地解析/PII 脱敏/BYOK/分屏展示/离线回放；后端 FastAPI 无状态，原生 Python 实现 `splitter → triage(LLM+规则) → deep audit(混合检索+LLM+verifier) → missing clauses` 状态机，以 SSE 推送事件；静态法律知识库（chunks.json + 两套 .npz 向量）随镜像打包；独立 `eval/` 包跑三组消融。

**Tech Stack:** Python ≥3.11（本机 3.13，Docker 用 3.12）、uv、FastAPI、Pydantic v2、pydantic-settings、openai(Async)、sse-starlette、jieba、rank-bm25、numpy、PyYAML、pytest/pytest-asyncio、ruff；Node 24 / npm 11、Vite + React + TypeScript、Tailwind v4（`@tailwindcss/vite`）、react-router-dom、pdfjs-dist、mammoth、@microsoft/fetch-event-source、vitest + @testing-library/react + jsdom。

**Spec:** `docs/superpowers/specs/2026-12-09-contractguard-ai-design.md`（已获用户批准；原件在 `C:\Users\rog12\.gemini\antigravity\brain\2abd078d-b601-4476-8450-18d717053d70\contractguard-ai-design.md`，Task 1 复制入库）。

**项目位置：** `d:\PROJECT\Antigravity\Works\contractguard-ai\`（原建于 `d:\PROJECT\Antigravity\plugins exploration\contractguard-ai\`，已于 2026-12-13 整体迁移至此；独立 `git init`，工作区根目录本身不是 git 仓库，不要在根目录 init）。

## Global Constraints

- 所有代码注释、UI 文案、提交信息说明用简体中文；标识符用英文。
- 后端不得引入 LangChain / LlamaIndex / LangGraph 等编排框架；只用 `openai` SDK + 自写代码。
- 6 个核心模块（`splitter.py`、`retriever.py`、`rule_tools.py`、`orchestrator.py`、`verifier.py`、`eval/runner.py`）合计目标 900~1,200 行，单文件 ≤ 350 行。
- API Key 只经请求头传入、只在单次请求内存中使用：不得写入磁盘、数据库、日志、异常信息、SSE 事件、Trace。
- 合同原文与图片不落盘；服务端不保存任何用户数据。
- 自定义 BaseURL 必须过 SSRF 校验：强制 `https`，拒绝环回/私网/链路本地/保留/组播地址、`100.64.0.0/10`（含阿里云元数据 `100.100.100.200`；注意 Python 3.13 的 `is_private` 对该网段返回 False，必须显式拦截）、`169.254.0.0/16`；仅当环境变量 `ALLOW_INSECURE_LLM_URLS=true`（本地开发/测试）时放行。
- 单份合同输入上限 30,000 字符；视觉解析单次 ≤ 5 张图、单张 ≤ 4 MB。
- 单份标准合同（15~25 条）完整审查目标 8k~18k Tokens；深审条款数硬上限 12。
- 深审并发 `asyncio.Semaphore(5)`；单次 LLM 调用超时 60 s；全局同时进行的审查 ≤ `MAX_CONCURRENT_AUDITS`（默认 4，满则 HTTP 429）。
- SSE 响应头含 `X-Accel-Buffering: no`、`Cache-Control: no-cache`，每 15 s 心跳。
- 服务监听 `PORT` 环境变量，默认 `7860`；镜像 < 300 MB，运行内存 < 512 MB。
- 法律条文原文必须来自官方来源（优先 国家法律法规数据库 https://flk.npc.gov.cn 、中国政府网 https://www.gov.cn 、最高人民法院 https://www.court.gov.cn ），每个 chunk 带 `source_url`；**禁止凭模型记忆编写条文正文**。
- 免责声明固定文案（页面底部 + 导出报告首行）：「本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。」
- 三种合同身份枚举固定为 `rental` / `labor` / `internship`；风险等级枚举固定为 `high` / `medium` / `low` / `safe`。

## Review Focus

1. **无编号纯段落合同**（例如微信里复制来的一大段）→ splitter 按句号/分号兜底切成多条，不能整份算一条。测试加在 Task 6：`test_split_unnumbered_paragraphs`。
2. **只填 DeepSeek 单 Key，或 Embedding 调用报错/超时** → 自动降级 `bm25_enhanced_fallback`，审查照常完成，Trace 标注模式。测试加在 Task 4：`test_hybrid_falls_back_when_embed_raises`，Task 9：`test_audit_completes_when_embedding_fails`。
3. **脱敏误伤金额、日期、条款号**（“第3条”“2500元”“2027年7月1日”“押二付一”）→ 原样保留。测试加在 Task 14：`keeps amounts dates and article numbers`。
4. **某一条深审 LLM 超时或连续两次返回非法 JSON** → 只为该条发 `error` 事件，其余条款和 `summary`/`done` 正常发出。测试加在 Task 9：`test_one_clause_failure_is_isolated`。
5. **超长输入（> 30,000 字）/ 全扫描 PDF 但未配置视觉模型** → 前端明确提示并阻止提交，后端 422，而不是卡死或 500。测试加在 Task 10：`test_audit_rejects_oversized_text`，Task 14：`rejects text over limit`。

---

## 文件结构总览

```
contractguard-ai/
  README.md  Dockerfile  .dockerignore  .gitignore
  docs/superpowers/specs/2026-12-09-contractguard-ai-design.md
  docs/superpowers/plans/2026-12-09-contractguard-ai.md
  docs/core-notes.md                 # 核心模块讲解 + 面试问答（每个核心任务追加一节）
  backend/
    pyproject.toml  .env.example
    app/
      main.py            # create_app()、路由挂载、静态资源 + SPA 回退
      settings.py        # Settings(pydantic-settings)
      models.py          # 全部 Pydantic 模型（唯一真源）
      api/deps.py        # BYOK 请求头 → LLMConfig
      api/routes_audit.py    # /audit /negotiate /followup
      api/routes_parse.py    # /parse/vision
      api/routes_misc.py     # /health /byok/test
      core/text.py       # normalize_text、find_quote_span、中文条号解析
      core/kb.py         # 加载 chunks/traps/required_clauses/npz，ArticleRegistry
      core/splitter.py   core/retriever.py   core/rule_tools.py
      core/llm.py        # LLMGateway 协议 + OpenAICompatGateway
      core/prompts.py    core/verifier.py    core/orchestrator.py
      core/followup_agent.py   core/vision.py
      security/ssrf.py   security/log_filter.py
      static/            # 前端构建产物（gitignore）
    knowledge/
      sources/*.md       # 官方条文原文（frontmatter 含 source_url）
      traps.yaml  required_clauses.yaml  jieba_userdict.txt
      build/chunks.json
      build/embeddings_dashscope_text-embedding-v3.npz
      build/embeddings_siliconflow_bge-m3.npz
    scripts/build_kb.py  scripts/record_sample.py
    eval/
      schema.py  metrics.py  baselines.py  runner.py  run.py
      datasets/cases/*.json   reports/
    tests/
      conftest.py  fakes.py  fixtures/sample_events.json  test_*.py
  frontend/
    vite.config.ts  index.html  package.json
    public/samples/*.json   public/eval/eval_report.json
    src/
      main.tsx  App.tsx
      types/events.ts            # 与 backend/app/models.py 手工镜像
      config/providers.ts
      lib/parse/{pdf,docx,image}.ts   lib/pii/redact.ts
      lib/byok/store.ts   lib/api/client.ts   lib/replay/replayer.ts
      lib/report/exportMarkdown.ts
      state/auditReducer.ts
      components/*.tsx   pages/{WorkspacePage,EvalPage}.tsx
```

## 核心数据契约（Task 7 落地于 `backend/app/models.py`，Task 13 镜像到 `frontend/src/types/events.ts`）

```python
ContractType = Literal["rental", "labor", "internship"]
RiskLevel = Literal["high", "medium", "low", "safe"]
Domain = Literal["rental", "labor", "internship", "general"]
RetrievalMode = Literal["hybrid", "bm25_enhanced_fallback", "none"]

class Usage(BaseModel): prompt_tokens: int = 0; completion_tokens: int = 0
class Clause(BaseModel): clause_id: str; index: int; title: str | None; text: str; start: int; end: int
class KBChunk(BaseModel): chunk_id: str; law_name: str; law_key: str; article_no: str; article_num: int;
    domain: list[Domain]; risk_tags: list[str]; content: str; source_url: str
class TrapPattern(BaseModel): trap_id: str; domain: list[Domain]; name: str; signals: list[str];
    related_chunk_ids: list[str]; explanation: str
class RetrievedChunk(BaseModel): chunk_id: str; law_name: str; article_no: str; content: str;
    bm25_rank: int | None; vector_rank: int | None; trap_rank: int | None; rrf_score: float
class CitationRef(BaseModel): law_name: str; article_no: str; chunk_id: str | None = None; content: str | None = None
class RuleFinding(BaseModel): rule_id: str; severity: Literal["high","medium","low"];
    basis: Literal["statute","judicial_interpretation","heuristic"]; message: str;
    citations: list[CitationRef]; inputs: dict[str, Any]; clause_ids: list[str]
class GlobalFacts(BaseModel):  # 全部 Optional，默认 None
    contract_term_months: float | None; open_ended: bool | None; probation_months: float | None
    regular_salary: float | None; probation_salary: float | None
    monthly_rent: float | None; deposit_months: float | None
    penalty_amount: float | None; penalty_months_of_rent: float | None
    training_cost: float | None; service_period_months: float | None
    non_compete_months: float | None; non_compete_compensation_monthly: float | None
    deposit_forfeit_unconditional: bool | None; injury_exemption: bool | None
    worker_penalty_clause: bool | None; is_graduated: bool | None; weekly_hours: float | None
    withhold_documents: bool | None; charges_deposit_to_worker: bool | None
    withhold_stipend_on_quit: bool | None
    fact_sources: dict[str, list[str]] = {}   # 字段名 → clause_id 列表
class TriageResult(BaseModel): facts: GlobalFacts; suspect_clause_ids: list[str]
class Negotiation(BaseModel): polite: str; firm: str; suggested_revision: str
class ClauseAuditLLM(BaseModel): risk_level: RiskLevel; title: str; analysis: str; evidence_quote: str;
    citations: list[CitationRef]; risk_tags: list[str]; negotiation: Negotiation | None = None
class VerifierIssue(BaseModel): kind: Literal["citation_not_allowed","quote_not_in_clause","rule_conflict"]; detail: str
class VerifierReport(BaseModel): passed: bool; retried: bool; issues: list[VerifierIssue];
    removed_citations: list[CitationRef]; level_upgraded: bool = False
class ClauseTrace(BaseModel): retrieval_mode: RetrievalMode; retrieved: list[RetrievedChunk];
    rule_findings: list[RuleFinding]; verifier: VerifierReport; raw_citations: list[CitationRef];
    latency_ms: int; usage: Usage
class ClauseAudit(BaseModel): clause_id: str; risk_level: RiskLevel; title: str; analysis: str;
    evidence_quote: str; quote_start: int | None; quote_end: int | None   # 全文绝对偏移
    citations: list[CitationRef]; citation_verified: bool; risk_tags: list[str];
    negotiation: Negotiation | None; trace: ClauseTrace
class MissingClause(BaseModel): item_id: str; name: str; why: str; suggestion: str; severity: Literal["medium","low"]
class AuditRequest(BaseModel): text: str = Field(max_length=30000, min_length=20); contract_type: ContractType
```

`ClauseTrace.raw_citations` = verifier 处理前 LLM 的原始引用（Eval 计算“原始幻觉率”用）。

**SSE 事件序列（`/api/v1/audit`，事件名 → data）**：
`meta {request_id, contract_type, retrieval_mode, chat_model}` → `clauses {normalized_text, clauses: Clause[]}` → `triage {facts, suspect_clause_ids, rule_findings, skipped_suspect_ids}` → `safe_clauses {clause_ids}` → 若干 `clause_result ClauseAudit` → 可选 `error {code, message, clause_id?}` → `missing_clauses {items: MissingClause[]}` → `summary {overall_risk, counts{high,medium,low,safe}, usage, latency_ms}` → `done {}`。
**偏移量约定**：所有 `start/end/quote_start/quote_end` 都指向 `clauses.normalized_text`（后端规范化后的文本），前端只渲染这份文本。

**BYOK 请求头**：必填 `X-LLM-Base-URL`、`X-LLM-API-Key`、`X-LLM-Chat-Model`；可选 `X-Vision-Base-URL`/`X-Vision-API-Key`/`X-Vision-Model`、`X-Embed-Base-URL`/`X-Embed-API-Key`/`X-Embed-Model`（可选组缺 URL/Key 时继承主组）。

**厂商预设**（前端 `config/providers.ts`；模型名在 Task 15 执行时对照厂商文档核实）：

| id | baseURL | chat | vision | embed |
|---|---|---|---|---|
| `dashscope` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` | `qwen-vl-plus` | `text-embedding-v3` |
| `siliconflow` | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-72B-Instruct` | `Qwen/Qwen2.5-VL-72B-Instruct` | `BAAI/bge-m3` |
| `deepseek` | `https://api.deepseek.com` | `deepseek-chat` | — | — |
| `custom` | 用户填 | 用户填 | 可选 | 可选 |

后端向量索引映射（`core/kb.py`）：`{"text-embedding-v3": "embeddings_dashscope_text-embedding-v3.npz", "BAAI/bge-m3": "embeddings_siliconflow_bge-m3.npz"}`；`text-embedding-v3` 建库和查询都显式传 `dimensions=1024`。

---

# Week 1 — 地基：知识库 + 检索 + 规则工具

### Task 1: 仓库与后端骨架

**Files:**
- Create: `contractguard-ai/.gitignore`、`backend/pyproject.toml`、`backend/.env.example`、`backend/app/{__init__,main,settings}.py`、`backend/app/security/log_filter.py`、`backend/app/api/routes_misc.py`、`backend/tests/{conftest,test_health,test_log_filter}.py`、`docs/core-notes.md`
- Copy: 设计文档 → `docs/superpowers/specs/2026-12-09-contractguard-ai-design.md`；本计划 → `docs/superpowers/plans/2026-12-09-contractguard-ai.md`

**Interfaces:**
- Produces: `create_app() -> FastAPI`；`Settings(port:int=7860, allow_insecure_llm_urls:bool=False, max_concurrent_audits:int=4, log_level:str="INFO", kb_dir:Path)`；`get_settings()`（lru_cache）；`SecretRedactingFilter`（logging.Filter）；`GET /api/v1/health -> {"status":"ok","kb_chunks":int}`（kb 未加载时 0）。

- [ ] **Step 1:** `mkdir contractguard-ai; cd contractguard-ai; git init`；`.gitignore` 含 `.env`、`.venv/`、`__pycache__/`、`node_modules/`、`backend/app/static/`、`frontend/dist/`、`backend/eval/reports/*.raw.jsonl`。
- [ ] **Step 2:** `cd backend; uv init --app --name contractguard-backend`，`uv add fastapi "uvicorn[standard]" pydantic pydantic-settings openai sse-starlette jieba rank-bm25 numpy pyyaml python-multipart httpx`，`uv add --dev pytest pytest-asyncio ruff`；`pyproject.toml` 设 `requires-python = ">=3.11"`，`[tool.pytest.ini_options] asyncio_mode = "auto"`。
- [ ] **Step 3: 写失败测试**
```python
# tests/test_health.py
def test_health_ok(client):            # conftest 提供 TestClient(create_app())
    r = client.get("/api/v1/health"); assert r.status_code == 200 and r.json()["status"] == "ok"
# tests/test_log_filter.py
def test_filter_masks_api_keys(caplog):
    logger = logging.getLogger("t"); logger.addFilter(SecretRedactingFilter())
    logger.warning("key=sk-abcdef1234567890XYZ header X-LLM-API-Key: sk-abcdef1234567890XYZ")
    assert "sk-abcdef1234567890XYZ" not in caplog.text and "sk-***" in caplog.text
```
- [ ] **Step 4:** `uv run pytest -q` → FAIL（未定义）。
- [ ] **Step 5:** 实现。过滤器正则：`sk-[A-Za-z0-9_\-]{8,}` → `sk-***`，以及 `(?i)(api[-_ ]?key["':=\s]+)\S+` → `\1***`；`create_app()` 在根 logger 安装该过滤器。
- [ ] **Step 6:** `uv run pytest -q` → 全部 PASS；`uv run uvicorn app.main:create_app --factory --port 7860` 访问 `/api/v1/health` 返回 ok。
- [ ] **Step 7:** `docs/core-notes.md` 建立目录骨架（6 个核心模块各一节标题 + “冒烟记录”“待补来源”两节）；提交 `chore: 初始化仓库与后端骨架`。

---

### Task 2: 法律知识库原文、陷阱库与加载器（数据任务，重点防幻觉）

**Files:**
- Create: `backend/knowledge/sources/{civil_code,civil_code_contract_interp,labor_contract_law,labor_dispute_interp_1,social_insurance_law,housing_rental_regulation,commodity_housing_rental_measures,labor_law_opinions,vocational_internship_rules}.md`、`knowledge/traps.yaml`、`knowledge/required_clauses.yaml`、`knowledge/jieba_userdict.txt`、`backend/app/core/text.py`、`backend/app/core/kb.py`、`tests/test_text.py`、`tests/test_kb_sources.py`

**收录条目（只收这些，按官方原文逐条录入）：**

| 文件 / law_key | 法规 | 条款 | domain |
|---|---|---|---|
| `civil_code` | 中华人民共和国民法典 | 151、496、497、498、506、577、584、585、703~734 | 151/496~498/506/577/584/585 → `general`；703~734 → `rental` |
| `civil_code_contract_interp` | 最高人民法院关于适用《中华人民共和国民法典》合同编通则若干问题的解释 | 第六十五条 | `general` |
| `labor_contract_law` | 中华人民共和国劳动合同法 | 9、10、17、19、20、21、22、23、24、25、26、30、38、39、40、46、47、82、84、87 | `labor` |
| `labor_dispute_interp_1` | 最高人民法院关于审理劳动争议案件适用法律问题的解释（一） | 第三十六条 | `labor` |
| `social_insurance_law` | 中华人民共和国社会保险法 | 第四条、第五十八条 | `labor` |
| `housing_rental_regulation` | 住房租赁条例（2025 年国务院令） | 关于租赁合同内容、押金、出租房屋安全/居住条件的条款（执行时以官方原文确认条号） | `rental` |
| `commodity_housing_rental_measures` | 商品房屋租赁管理办法 | 第六、八、九条 | `rental` |
| `labor_law_opinions` | 关于贯彻执行《中华人民共和国劳动法》若干问题的意见（劳部发〔1995〕309 号） | 第十二条 | `internship` |
| `vocational_internship_rules` | 职业学校学生实习管理规定（2021） | 关于禁止收取押金/扣押证件、实习报酬、实习责任保险的条款（以官方原文确认条号） | `internship` |

源文件格式（每个 md 文件）：
```markdown
---
law_key: labor_contract_law
law_name: 中华人民共和国劳动合同法
source_url: https://flk.npc.gov.cn/...
retrieved_at: 2026-12-xx
---
## 第十九条
<官方原文，一字不改>
<!-- tags: probation -->
```

**Interfaces:**
- Produces（`core/text.py`）：`parse_article_num(s: str) -> int`（支持“第五百八十五条”“第585条”“585”）；`normalize_law_name(name: str) -> str | None`（返回 law_key，别名表含“民法典”“劳动合同法”“合同编通则解释”“劳动争议解释（一）”等，去掉书名号）；`normalize_text(text: str) -> str`；`find_quote_span(haystack: str, quote: str) -> tuple[int,int] | None`。
- Produces（`core/kb.py`）：`load_sources(dir) -> list[KBChunk]`；`load_traps(path) -> list[TrapPattern]`；`load_required_clauses(path) -> dict[ContractType, list[RequiredItem]]`（`RequiredItem(item_id, name, keywords:list[str], why, suggestion, severity)`）；`class ArticleRegistry: get(law_key, article_num) -> KBChunk | None; resolve(ref: CitationRef) -> KBChunk | None; by_id(chunk_id) -> KBChunk | None`；`KnowledgeBase(chunks, traps, required, registry, vectors: dict[str, tuple[list[str], np.ndarray]])` 与 `load_kb(kb_dir) -> KnowledgeBase`（单例，在 `create_app` 启动时加载，health 返回 `kb_chunks`）。`chunk_id = f"{law_key}-{article_num}"`。

- [ ] **Step 1: 写失败测试**
```python
# tests/test_text.py
@pytest.mark.parametrize("s,n", [("第五百八十五条",585),("第585条",585),("第十九条",19),("第一百零一条",101),("第七百零三条",703),("65",65)])
def test_parse_article_num(s, n): assert parse_article_num(s) == n
def test_normalize_law_name(): assert normalize_law_name("《民法典》") == "civil_code" and normalize_law_name("劳动合同法") == "labor_contract_law" and normalize_law_name("不存在法") is None
def test_normalize_text_keeps_content():
    t = normalize_text("第一条\r\n租金２５００元\u200b。  \r\n\r\n\r\n\r\n第二条")
    assert "\r" not in t and "\u200b" not in t and "２５００" in t and "\n\n\n" not in t
def test_find_quote_span_tolerates_width_and_space():
    hay = "乙方提前退租的，押金不予退还。"
    assert find_quote_span(hay, "押金 不予退还") == (hay.index("押金"), hay.index("。"))
    assert find_quote_span(hay, "押金全额退还") is None
# tests/test_kb_sources.py
def test_every_chunk_has_official_source():
    chunks = load_sources(KB_SOURCES)
    assert len(chunks) >= 80
    assert all(c.source_url.startswith("https://") and c.content.strip() for c in chunks)
    ids = [c.chunk_id for c in chunks]; assert len(ids) == len(set(ids))
def test_required_articles_present():
    reg = ArticleRegistry(load_sources(KB_SOURCES))
    for key, n in [("civil_code",585),("civil_code",496),("civil_code",506),("labor_contract_law",19),("labor_contract_law",20),("labor_contract_law",25),("civil_code_contract_interp",65),("labor_law_opinions",12)]:
        assert reg.get(key, n) is not None, (key, n)
def test_traps_reference_existing_chunks():
    reg = ArticleRegistry(load_sources(KB_SOURCES)); traps = load_traps(TRAPS)
    assert len(traps) >= 30 and all(reg.by_id(cid) for t in traps for cid in t.related_chunk_ids)
```
`normalize_text` 规则：`\r\n`/`\r`→`\n`；删 `\u200b\u200c\u200d\ufeff`；`\u00a0`→空格；行尾空白去掉；3 个以上连续换行压成 2 个；**不做全角半角转换**。`find_quote_span` 比较时两侧都做“去空白 + 全角转半角 + 统一引号”，并保留归一化后字符到原串下标的映射，返回原串 `[start, end)`。
- [ ] **Step 2:** `uv run pytest tests/test_text.py tests/test_kb_sources.py -q` → FAIL。
- [ ] **Step 3:** 实现 `text.py`（中文数字解析支持 零/〇/一…九/十/百/千）与 `kb.py`。
- [ ] **Step 4:** 采集原文：用 `search_web` / 官方网站逐部获取条文，**逐字粘贴**进 `sources/*.md`，填 `source_url` 与 `retrieved_at`；每条加 `<!-- tags: ... -->` 风险标签（如 `probation`、`penalty`、`deposit`、`non_compete`、`format_clause`、`injury_exemption`、`repair`、`sublease`）。若某部法规拿不到官方原文 → 不要编，记入 `docs/core-notes.md` 的“待补来源”并跳过该部（若跳过的是表中前 5 部之一，按 Re-plan 处理）。
- [ ] **Step 5:** 编写 `traps.yaml`（≥ 30 条：租房 ≥ 12、劳动 ≥ 10、实习 ≥ 6，示例 `trap_id: rental_deposit_forfeit, signals: [押金不予退还, 押金不退, 没收押金], related_chunk_ids: [civil_code-585, civil_code_contract_interp-65, ...]`）、`required_clauses.yaml`（每类 4~6 项，见设计文档 5.4 Stage 3，`keywords` 任一出现即视为已约定）、`jieba_userdict.txt`（≥ 60 个领域词：押一付三、押二付一、自然损耗、转租、试用期、竞业限制、服务期、违约金、格式条款、实习补贴、意外险……）。
- [ ] **Step 6:** `uv run pytest -q` → PASS。
- [ ] **Step 7:** 提交 `feat(kb): 官方法条原文、陷阱库与加载器`。

---

### Task 3: 离线建库脚本与两套静态向量

**Files:**
- Create: `backend/scripts/build_kb.py`、`tests/test_build_kb.py`
- Output: `knowledge/build/chunks.json`、两个 `.npz`

**Interfaces:**
- Consumes: Task 2 `load_sources`。
- Produces: `chunks.json`（`KBChunk[]`，按 chunk_id 排序）；`.npz` 含 `ids`（str 数组，与 chunks.json 同序）与 `vectors`（float32，L2 归一化，shape `[N,1024]`）；`build(sources_dir, out_dir, providers: list[str], embedder_factory)`；CLI：`uv run python scripts/build_kb.py [--provider dashscope|siliconflow|all] [--skip-embeddings]`，读取 `backend/.env` 中 `DASHSCOPE_API_KEY` / `SILICONFLOW_API_KEY`；批大小 10。
- 运行时 BM25 在启动时由 chunks.json 现建（不序列化 BM25）。向量待嵌入文本 = `f"{law_name} {article_no} {content}"`。

- [ ] **Step 1: 写失败测试**
```python
def test_build_without_embeddings(tmp_path):
    build(sources_dir=KB_SOURCES, out_dir=tmp_path, providers=[], embedder_factory=None)
    data = json.loads((tmp_path/"chunks.json").read_text("utf-8"))
    assert len(data) >= 80 and data == sorted(data, key=lambda c: c["chunk_id"])
def test_build_with_fake_embedder(tmp_path):
    fake = lambda provider: (lambda texts: [[1.0]+[0.0]*1023 for _ in texts])
    build(KB_SOURCES, tmp_path, providers=["dashscope"], embedder_factory=fake)
    z = np.load(tmp_path/"embeddings_dashscope_text-embedding-v3.npz")
    assert z["vectors"].shape[1] == 1024 and len(z["ids"]) == len(json.loads((tmp_path/"chunks.json").read_text("utf-8")))
    assert np.allclose(np.linalg.norm(z["vectors"], axis=1), 1.0)
```
- [ ] **Step 2:** 运行 → FAIL。
- [ ] **Step 3:** 实现；真实 embedder 用同步 `openai.OpenAI` 调 embeddings（dashscope 传 `dimensions=1024`）。
- [ ] **Step 4:** 运行 → PASS。
- [ ] **Step 5:** 真实建库：确认 `backend/.env` 有两个 Key（没有就停下来向用户索要；只有一个就只建那一套，并按 Re-plan 汇报）。执行 `uv run python scripts/build_kb.py --provider all`，确认两个 `.npz` 总大小 < 4 MB。
- [ ] **Step 6:** 提交 `feat(kb): 建库脚本与双模型静态向量`（`.npz` 与 `chunks.json` 入库）。

---

### Task 4: 混合检索器 `retriever.py`

**Files:**
- Create: `backend/app/core/retriever.py`、`tests/test_retriever.py`

**Interfaces:**
- Consumes: `KnowledgeBase`、`TrapPattern`、`RetrievedChunk`。
- Produces:
  - `rrf_fuse(rankings: list[list[str]], k: int = 60) -> list[tuple[str, float]]`
  - `class HybridRetriever(kb: KnowledgeBase)`：
    - `match_traps(text: str, contract_type: ContractType) -> list[TrapPattern]`（signals 子串命中）
    - `async def retrieve_many(queries: dict[str, str], contract_type: ContractType, embed: Callable[[list[str]], Awaitable[list[list[float]]]] | None, embed_model: str | None, top_k: int = 5) -> tuple[dict[str, list[RetrievedChunk]], RetrievalMode]`：键为 clause_id，**一次批量**嵌入全部查询。
    - `search(query: str, domain: ContractType, top_k: int = 3) -> list[RetrievedChunk]`（同步 BM25+陷阱路，供追问工具用）。
- 算法（定死）：domain 过滤 = `contract_type ∈ chunk.domain or "general" ∈ chunk.domain`；三路排名：BM25 top10（jieba 分词，加载 userdict，查询 = 条款文本前 300 字 + 命中陷阱的 signals）、向量余弦 top10（仅当 `embed_model` 在索引映射中且 `embed` 不为 None）、陷阱关联排名（命中陷阱的 `related_chunk_ids` 按陷阱命中顺序）；`rrf_fuse` 融合后取 top_k。向量路缺席或 `embed` 抛任何异常 → 模式 `bm25_enhanced_fallback`（只融合 BM25 + 陷阱路），绝不抛出。

- [ ] **Step 1: 写失败测试**（`tiny_kb` fixture：6 个手写 chunk + 2 个 trap + 对应 4 维向量）
```python
def test_rrf_fuse_rewards_agreement():
    out = dict(rrf_fuse([["a","b","c"],["b","a","d"]]))
    assert out["a"] == out["b"] > out["c"] == out["d"]
async def test_domain_filter_excludes_labor_for_rental(tiny_kb):
    res, _ = await HybridRetriever(tiny_kb).retrieve_many({"c1":"试用期六个月"}, "rental", None, None)
    for r in res["c1"]:
        d = tiny_kb.registry.by_id(r.chunk_id).domain; assert "rental" in d or "general" in d
async def test_trap_link_boosts_related_article(tiny_kb):
    res, mode = await HybridRetriever(tiny_kb).retrieve_many({"c1":"退租时押金不予退还"}, "rental", None, None)
    assert mode == "bm25_enhanced_fallback" and res["c1"][0].chunk_id == "civil_code-585" and res["c1"][0].trap_rank == 1
async def test_hybrid_mode_uses_vectors(tiny_kb):
    embed = AsyncMock(return_value=[[0,0,1,0]])
    res, mode = await HybridRetriever(tiny_kb).retrieve_many({"c1":"房屋维修谁负责"}, "rental", embed, "BAAI/bge-m3")
    assert mode == "hybrid" and embed.await_count == 1 and any(r.vector_rank == 1 for r in res["c1"])
async def test_hybrid_falls_back_when_embed_raises(tiny_kb):
    embed = AsyncMock(side_effect=TimeoutError())
    res, mode = await HybridRetriever(tiny_kb).retrieve_many({"c1":"押金不退"}, "rental", embed, "BAAI/bge-m3")
    assert mode == "bm25_enhanced_fallback" and res["c1"]
async def test_unknown_embed_model_falls_back(tiny_kb):
    _, mode = await HybridRetriever(tiny_kb).retrieve_many({"c1":"押金"}, "rental", AsyncMock(), "some-other-embed")
    assert mode == "bm25_enhanced_fallback"
```
- [ ] **Step 2:** FAIL。 **Step 3:** 实现。 **Step 4:** PASS。
- [ ] **Step 5:** 在 `docs/core-notes.md`「retriever」节写：为什么法条级切分、为什么 RRF 而不是分数加权、k=60 的含义、降级策略、面试可能追问 3 条及答案。
- [ ] **Step 6:** 提交 `feat(core): 法条级混合检索与单 Key 降级`。

---

### Task 5: 确定性规则工具 `rule_tools.py`

**Files:**
- Create: `backend/app/core/rule_tools.py`、`tests/test_rule_tools.py`

**Interfaces:**
- Consumes: `GlobalFacts`、`RuleFinding`、`ArticleRegistry`（把 citations 解析出 `chunk_id`/`content`）。
- Produces:
  - `check_probation_compliance(facts) -> list[RuleFinding]`
  - `check_labor_penalty_compliance(facts) -> list[RuleFinding]`
  - `check_non_compete_compliance(facts) -> list[RuleFinding]`
  - `check_rental_deposit_and_penalty(facts) -> list[RuleFinding]`
  - `check_internship_traps(facts) -> list[RuleFinding]`
  - `run_rules(contract_type: ContractType, facts: GlobalFacts, registry: ArticleRegistry) -> list[RuleFinding]`（labor → 前三个 + `withhold_documents_or_deposit` + `injury_exemption_void`；rental → 第四个 + `injury_exemption_void`；internship → 第五个；结果中 citations 由 registry 解析填充 `chunk_id`/`content`）
  - `RULE_REGISTRY: dict[str, Callable]`（键为上面 5 个函数名）与 `run_rule_by_id(rule_id, params: dict, registry) -> list[RuleFinding]`（Task 11 追问工具用；params 用 `GlobalFacts.model_validate` 校验，失败抛 `ValueError`）。
  - 每条 finding 的 `clause_ids` 取自 `facts.fact_sources` 中相关字段。

**规则表（定死，勿改数值）：**

| rule_id | 条件 | severity | basis | 引用 |
|---|---|---|---|---|
| `probation_not_allowed` | `contract_term_months < 3` 且 `probation_months > 0` | high | statute | 劳动合同法第十九条 |
| `probation_too_long` | 上限：3≤T<12 → 1；12≤T<36 → 2；T≥36 或 `open_ended` → 6；`probation_months` > 上限 | high | statute | 劳动合同法第十九条 |
| `probation_salary_too_low` | `probation_salary < 0.8 * regular_salary` | high | statute | 劳动合同法第二十条 |
| `illegal_worker_penalty` | `worker_penalty_clause` 为真 且 既无 `training_cost` 也无 `non_compete_months` | high | statute | 劳动合同法第二十二、二十三、二十五条 |
| `training_penalty_exceeds_cost` | `penalty_amount > training_cost` | high | statute | 劳动合同法第二十二条 |
| `non_compete_too_long` | `non_compete_months > 24` | high | statute | 劳动合同法第二十四条 |
| `non_compete_no_compensation` | `non_compete_months > 0` 且 `non_compete_compensation_monthly` 为 None 或 0 | medium | judicial_interpretation | 劳动合同法第二十三条；劳动争议解释（一）第三十六条（消息写明：可主张离职前 12 个月平均工资 30%，且不低于当地最低工资） |
| `withhold_documents_or_deposit` | `withhold_documents` 或 `charges_deposit_to_worker`（labor） | high | statute | 劳动合同法第九条、第八十四条 |
| `deposit_forfeit_unconditional` | rental 且 `deposit_forfeit_unconditional` | high | statute | 民法典第五百八十五条；合同编通则解释第六十五条；住房租赁条例押金条款 |
| `rental_penalty_high` | `penalty_months_of_rent >= 2` | medium | heuristic | 民法典第五百八十五条；合同编通则解释第六十五条（消息写明“超过损失 30% 一般可认定过分高于损失，可请求调减”，并注明需结合实际损失） |
| `deposit_unusually_high` | `deposit_months > 3` | low | heuristic | 无法条，仅提示行业惯例 |
| `injury_exemption_void` | `injury_exemption`（任何类型） | high | statute | 民法典第五百零六条 |
| `internship_graduated_disguised_labor` | internship 且 `is_graduated` 为真 | high | statute | 劳动法意见第十二条；劳动合同法第十条、第八十二条（消息：已毕业仍签“实习协议”可能构成劳动关系） |
| `internship_fulltime_warning` | internship 且 `is_graduated` 不为真 且 `weekly_hours >= 40` | medium | heuristic | 劳动法意见第十二条 |
| `internship_penalty_on_student` | internship 且 `worker_penalty_clause` | medium | statute | 民法典第四百九十七条、第五百八十五条（消息：不适用劳动合同法第二十五条，但过高违约金可请求调减，格式条款不合理加重责任可主张无效） |
| `internship_withhold_stipend` | internship 且 `withhold_stipend_on_quit` | medium | statute | 民法典第四百九十七条 |
| `internship_documents_or_deposit` | internship 且（`withhold_documents` 或 `charges_deposit_to_worker`） | high | statute | 职业学校学生实习管理规定相应条款；民法典第四百九十七条 |

`check_internship_traps` 同时包含 `injury_exemption_void`。**关键约束：** `internship` 分支绝不能产出任何以劳动合同法第十九、二十条为依据的 finding。

- [ ] **Step 1: 写失败测试**（每条规则至少 1 个命中 + 1 个不命中，边界必测）
```python
@pytest.mark.parametrize("term,prob,hit", [(2,1,True),(3,1,False),(11.9,2,True),(12,2,False),(12,3,True),(36,6,False),(36,7,True)])
def test_probation_boundaries(term, prob, hit):
    ids = [f.rule_id for f in check_probation_compliance(GlobalFacts(contract_term_months=term, probation_months=prob))]
    assert (("probation_too_long" in ids) or ("probation_not_allowed" in ids)) == hit
def test_open_ended_allows_six(): assert check_probation_compliance(GlobalFacts(open_ended=True, probation_months=6)) == []
def test_probation_salary_80_percent():
    assert check_probation_compliance(GlobalFacts(regular_salary=10000, probation_salary=8000)) == []
    assert check_probation_compliance(GlobalFacts(regular_salary=10000, probation_salary=7999))[0].rule_id == "probation_salary_too_low"
def test_penalty_allowed_with_training():
    assert check_labor_penalty_compliance(GlobalFacts(worker_penalty_clause=True, training_cost=20000, penalty_amount=20000)) == []
    assert check_labor_penalty_compliance(GlobalFacts(worker_penalty_clause=True))[0].rule_id == "illegal_worker_penalty"
def test_non_compete_24_months_boundary():
    assert [f.rule_id for f in check_non_compete_compliance(GlobalFacts(non_compete_months=24, non_compete_compensation_monthly=3000))] == []
    assert "non_compete_too_long" in [f.rule_id for f in check_non_compete_compliance(GlobalFacts(non_compete_months=25, non_compete_compensation_monthly=3000))]
def test_internship_never_cites_probation_articles(registry):
    fs = run_rules("internship", GlobalFacts(contract_term_months=6, probation_months=3, regular_salary=3000, probation_salary=1000, worker_penalty_clause=True), registry)
    assert not any(c.article_no in ("第十九条","第二十条") and "劳动合同法" in c.law_name for f in fs for c in f.citations)
def test_findings_carry_clause_ids_and_resolved_citations(registry):
    f = run_rules("labor", GlobalFacts(contract_term_months=12, probation_months=6, fact_sources={"probation_months":["c004"]}), registry)[0]
    assert f.clause_ids == ["c004"] and f.citations[0].chunk_id == "labor_contract_law-19" and f.citations[0].content
def test_rental_heuristic_marked(): assert check_rental_deposit_and_penalty(GlobalFacts(penalty_months_of_rent=3))[0].basis == "heuristic"
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS。
- [ ] **Step 5:** `core-notes.md`「rule_tools」节：为什么数值/法定上限交给代码而不是 LLM、statute vs heuristic 的区别、实习 vs 劳动的法理边界。
- [ ] **Step 6:** 提交 `feat(core): 三域确定性法规规则工具`。

---

### Task 6: 条款切分器 `splitter.py`

**Files:**
- Create: `backend/app/core/splitter.py`、`tests/test_splitter.py`

**Interfaces:**
- Consumes: `normalize_text`、`Clause`。
- Produces: `split_clauses(normalized_text: str) -> list[Clause]`（调用方保证已规范化）。
- 算法（定死）：候选边界（行首）四级：L1 `^\s*第[一二三四五六七八九十百零〇\d]+条`；L2 `^\s*[一二三四五六七八九十]+[、.．]`；L3 `^\s*\d+(?:\.\d+)*[、.．\s]`；L4 `^\s*[（(][一二三四五六七八九十\d]+[)）]`。选择**出现 ≥ 3 次的最高层级**为条款边界，其余层级留在条款内；第一个边界之前的文本作为 `c000`（title=“合同首部”，若非空）。无任何层级达到 3 次 → 按 `。；;` 句末切分，累积到 ≥ 80 字成一条。单条 > 600 字 → 在句末拆成多条，title 追加“（续）”。去掉首尾空白后 < 8 字的条款并入下一条。`clause_id` 按顺序 `c000/c001/...`（无首部时从 `c001` 起）；`title` = 边界行的前 30 字。
- 不变式：`normalized_text[c.start:c.end] == c.text`，条款按 start 升序、互不重叠。

- [ ] **Step 1: 写失败测试**
```python
def _inv(text, cs): assert all(text[c.start:c.end] == c.text for c in cs) and all(a.end <= b.start for a, b in zip(cs, cs[1:]))
def test_split_by_di_x_tiao():
    t = normalize_text("房屋租赁合同\n甲方：[甲方姓名]\n第一条 租期一年。\n第二条 月租金2500元。\n1. 每月5日前支付。\n第三条 押金5000元。")
    cs = split_clauses(t); _inv(t, cs)
    assert [c.clause_id for c in cs] == ["c000","c001","c002","c003"] and "每月5日" in cs[2].text
def test_falls_back_to_numeric_level():
    t = normalize_text("1. 租期一年，自签订之日起计算。\n2. 租金每月2500元整。\n3. 押金两个月租金。\n4. 退租需提前一个月通知。")
    assert len(split_clauses(t)) == 4
def test_split_unnumbered_paragraphs():
    t = normalize_text("房东说押金不退。" * 3 + "租期一年，每月租金两千五百元，按月支付，逾期每天收取百分之五的滞纳金。" * 4)
    cs = split_clauses(t); _inv(t, cs); assert len(cs) >= 3
def test_long_clause_is_split_with_continuation_title():
    t = normalize_text("第一条 " + "乙方应当遵守物业管理规定。" * 60 + "\n第二条 a\n第三条 b")
    cs = split_clauses(t); _inv(t, cs); assert any("（续）" in (c.title or "") for c in cs)
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS。
- [ ] **Step 5:** `core-notes.md`「splitter」节；提交 `feat(core): 结构感知条款切分与偏移映射`。

> **Week 1 结束检查点：** `uv run pytest -q` 全绿后，交回规划模型做阶段评审（附：测试数量、知识库 chunk 数、两套向量是否都建成、缺失来源清单）。

---

# Week 2 — 大脑：网关、校验器、状态机、接口

### Task 7: 数据模型、SSRF 防护、BYOK 解析与 LLM 网关

**Files:**
- Create: `backend/app/models.py`（按“核心数据契约”原样落地；Task 2~6 中先行定义的模型迁移到这里统一导入）、`app/security/ssrf.py`、`app/api/deps.py`、`app/core/llm.py`、`tests/fakes.py`、`tests/test_ssrf.py`、`tests/test_deps.py`、`tests/test_llm_json.py`

**Interfaces:**
- Produces:
  - `validate_base_url(url: str, allow_insecure: bool) -> str`，失败抛 `UnsafeURLError(ValueError)`；DNS 解析用 `socket.getaddrinfo`（测试中 monkeypatch）。
  - `@dataclass(frozen=True) class EndpointConfig: base_url: str; api_key: str; model: str`，`__repr__` 不含 key；`@dataclass class LLMConfig: chat: EndpointConfig; vision: EndpointConfig | None; embed: EndpointConfig | None`。
  - `async def get_llm_config(request: Request) -> LLMConfig`（FastAPI 依赖，缺必填头 → 401 `{"code":"byok_missing"}`；URL 不安全 → 400 `{"code":"unsafe_base_url"}`）。
  - `class LLMGateway(Protocol)`：`async def chat_json(self, messages: list[dict], schema: type[T], *, temperature: float = 0.1) -> tuple[T, Usage]`；`async def chat_with_tools(self, messages, tools) -> tuple[dict, Usage]`（返回 assistant message dict，可含 `tool_calls`）；`def chat_stream(self, messages) -> AsyncIterator[str]`；`async def embed(self, texts: list[str]) -> list[list[float]]`；`async def vision_extract(self, images: list[tuple[bytes, str]], prompt: str) -> tuple[str, Usage]`（元组为 (字节, MIME)）；属性 `embed_model: str | None`、`has_vision: bool`、`chat_model: str`。
  - `class OpenAICompatGateway(LLMGateway)`（每个 EndpointConfig 一个 `AsyncOpenAI(timeout=60, max_retries=1)`；`aclose()`）；`class LLMOutputError(Exception)`。
  - `chat_json`：`response_format={"type":"json_object"}`，去掉 ```json 围栏后 `schema.model_validate_json`；失败则追加一条 user 消息（含 Pydantic 错误摘要）重试 **1 次**，仍失败抛 `LLMOutputError`。embed 对 `text-embedding-v3` 传 `dimensions=1024`，每批 10 条。
  - `tests/fakes.py::FakeGateway(handlers: dict[type, Callable[[list[dict]], BaseModel | Exception]], embed_vectors=None, embed_error=None, embed_model=None, vision_texts=None, tool_turns=None, stream_tokens=None)`：按 `schema` 类型路由，`calls: Counter` 记录调用次数。

- [ ] **Step 1: 写失败测试**
```python
@pytest.mark.parametrize("url", ["http://api.x.com/v1","https://127.0.0.1/v1","https://10.0.0.5/v1","https://169.254.169.254/","https://100.100.100.200/","https://[::1]/"])
def test_rejects_unsafe(url, public_dns):
    with pytest.raises(UnsafeURLError): validate_base_url(url, allow_insecure=False)
def test_rejects_hostname_resolving_private(monkeypatch):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(None,None,None,None,("192.168.1.2",443))])
    with pytest.raises(UnsafeURLError): validate_base_url("https://evil.example.com/v1", False)
def test_allows_public_https(public_dns): assert validate_base_url("https://api.siliconflow.cn/v1", False)
def test_insecure_flag_allows_localhost(): assert validate_base_url("http://127.0.0.1:9999/v1", True)
def test_missing_headers_401(client): assert client.post("/api/v1/byok/test").status_code == 401
def test_endpoint_repr_hides_key(): assert "sk-secret" not in repr(EndpointConfig("https://a", "sk-secret", "m"))
async def test_optional_groups_inherit_main(make_request, public_dns):
    cfg = await get_llm_config(make_request({"X-LLM-Base-URL":"https://api.siliconflow.cn/v1","X-LLM-API-Key":"k","X-LLM-Chat-Model":"c","X-Embed-Model":"BAAI/bge-m3"}))
    assert cfg.embed.base_url == cfg.chat.base_url and cfg.embed.model == "BAAI/bge-m3" and cfg.vision is None
async def test_chat_json_retries_once_then_raises(fake_openai_returning):  # 打桩 AsyncOpenAI.chat.completions.create
    gw = fake_openai_returning(["not json", '{"suspect_clause_ids":[], "facts":{}}'])
    out, _ = await gw.chat_json([{"role":"user","content":"x"}], TriageResult); assert out.suspect_clause_ids == []
    gw2 = fake_openai_returning(["bad", "bad"])
    with pytest.raises(LLMOutputError): await gw2.chat_json([{"role":"user","content":"x"}], TriageResult)
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现（`/api/v1/byok/test` 在本任务先占位：调用 `get_llm_config` 后返回 `{"ok": true}`，Task 10 补全）→ **Step 4:** PASS。
- [ ] **Step 5:** 提交 `feat(core): 数据契约、SSRF 防护、BYOK 解析与 LLM 网关`。

---

### Task 8: 防幻觉校验器 `verifier.py`

**Files:**
- Create: `backend/app/core/verifier.py`、`tests/test_verifier.py`

**Interfaces:**
- Consumes: `ClauseAuditLLM`、`RetrievedChunk`、`RuleFinding`、`ArticleRegistry`、`find_quote_span`、`normalize_law_name`、`parse_article_num`。
- Produces:
  - `allowed_keys(retrieved: list[RetrievedChunk], findings: list[RuleFinding], registry) -> set[str]`（chunk_id 集合）
  - `verify(out: ClauseAuditLLM, clause: Clause, allowed: set[str], findings: list[RuleFinding], registry) -> list[VerifierIssue]`
  - `feedback_message(issues: list[VerifierIssue], allowed: set[str], registry) -> str`（给重试用：列出问题 + 合法法条白名单“法名+条号”）
  - `finalize(out: ClauseAuditLLM, clause: Clause, issues: list[VerifierIssue], allowed: set[str], findings, registry, retried: bool) -> tuple[dict, VerifierReport]`，dict 含 `risk_level, title, analysis, evidence_quote, quote_start, quote_end, citations, citation_verified, risk_tags, negotiation`：剥离不在白名单的引用；为保留引用填 `chunk_id`/`content`；最终无引用但存在作用于本条款的 statute/judicial finding 时补入 finding 的引用；quote 找不到 → `evidence_quote=""`、偏移 None；存在 high 级 statute/judicial finding 而 LLM 等级为 safe/low → 升为 high 且 `level_upgraded=True`；`citation_verified = 未剥离任何引用 且 quote 找到`。偏移换算为全文绝对偏移（`clause.start + 相对偏移`）。
- 引用匹配规则：`normalize_law_name(law_name)` + `parse_article_num(article_no)` → `f"{law_key}-{num}"`，解析失败视为不合法。

- [ ] **Step 1: 写失败测试**
```python
def test_fabricated_article_flagged(registry, clause):
    out = ClauseAuditLLM(risk_level="high", title="t", analysis="a", evidence_quote="押金不予退还",
        citations=[CitationRef(law_name="民法典", article_no="第九百九十九条")], risk_tags=[])
    issues = verify(out, clause, {"civil_code-585"}, [], registry)
    assert [i.kind for i in issues] == ["citation_not_allowed"]
def test_alias_and_arabic_numbers_accepted(registry, clause):
    out = _out(citations=[CitationRef(law_name="《中华人民共和国民法典》", article_no="第585条")])
    assert verify(out, clause, {"civil_code-585"}, [], registry) == []
def test_quote_must_be_substring(registry, clause):
    assert "quote_not_in_clause" in [i.kind for i in verify(_out(evidence_quote="押金全额退还"), clause, {"civil_code-585"}, [], registry)]
def test_rule_conflict_detected_and_level_upgraded(registry, clause, high_statute_finding):
    out = _out(risk_level="safe")
    issues = verify(out, clause, {"civil_code-585"}, [high_statute_finding], registry)
    assert "rule_conflict" in [i.kind for i in issues]
    fields, rep = finalize(out, clause, issues, {"civil_code-585"}, [high_statute_finding], registry, retried=True)
    assert fields["risk_level"] == "high" and rep.level_upgraded
def test_finalize_strips_and_marks_unverified(registry, clause):
    out = _out(citations=[CitationRef(law_name="民法典", article_no="第九百九十九条"), CitationRef(law_name="民法典", article_no="第五百八十五条")])
    issues = verify(out, clause, {"civil_code-585"}, [], registry)
    fields, rep = finalize(out, clause, issues, {"civil_code-585"}, [], registry, retried=True)
    assert [c.chunk_id for c in fields["citations"]] == ["civil_code-585"] and fields["citation_verified"] is False and len(rep.removed_citations) == 1
def test_quote_offsets_are_absolute(registry):
    c = Clause(clause_id="c003", index=3, title=None, text="第三条 押金不予退还。", start=100, end=111)
    fields, _ = finalize(_out(evidence_quote="押金不予退还"), c, [], {"civil_code-585"}, [], registry, retried=False)
    assert (fields["quote_start"], fields["quote_end"]) == (104, 110)
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS。
- [ ] **Step 5:** `core-notes.md`「verifier」节（白名单校验、为什么程序化而不是让 LLM 自查、重试 1 次的成本权衡）；提交 `feat(core): 法条引用与原文忠实度校验器`。

---

### Task 9: 两阶段状态机 `orchestrator.py` + 提示词

**Files:**
- Create: `backend/app/core/prompts.py`、`backend/app/core/orchestrator.py`、`tests/test_orchestrator.py`、`tests/fixtures/sample_events.json`（由测试生成）

**Interfaces:**
- Consumes: Tasks 2~8 全部接口。
- Produces:
  - `@dataclass class AuditConfig: retrieval: Literal["hybrid","bm25","none"] = "hybrid"; use_rules: bool = True; use_verifier: bool = True; use_triage: bool = True; max_deep: int = 12; concurrency: int = 5; per_call_timeout: float = 60.0`
  - `@dataclass class AuditEvent: event: str; data: dict`
  - `async def run_audit(text: str, contract_type: ContractType, gateway: LLMGateway, kb: KnowledgeBase, config: AuditConfig = AuditConfig()) -> AsyncIterator[AuditEvent]`
  - `prompts.py`：`build_triage_messages(clauses, contract_type) -> list[dict]`、`build_deep_audit_messages(clause, contract_type, facts, retrieved, findings) -> list[dict]`、`build_negotiation_messages(clause_text, contract_type, analysis) -> list[dict]`、`build_baseline_messages(text, contract_type) -> list[dict]`（Task 19 用）。所有系统提示须写明：只能引用“参考法条”列表中给出的条文；`evidence_quote` 必须逐字摘自条款；internship 身份下不得援引劳动合同法试用期条款；输出 JSON 字段与 schema 一致；风险判断克制，合规条款给 `safe`；高/中危时必须给出 `negotiation`（温和版、坚定版、修订建议）。
- 流程（定死）：
  1. `normalize_text` → `split_clauses` → 发 `meta`（`retrieval_mode` 为“预期模式”：retrieval=hybrid 且 `gateway.embed_model` 在索引映射中 → hybrid；retrieval=none → none；否则 bm25_enhanced_fallback；实际以每条 trace 为准）、`clauses`。
  2. Triage：`use_triage` 时 1 次 `chat_json(TriageResult)`（输入所有条款 `clause_id: text`）；triage 调用失败 → 发 `error{code:"triage_failed"}` 并把 facts 置空、suspect 视为全部长度 ≥ 8 的条款；`use_rules` 时 `run_rules`；`suspect = 规则命中条款(按出现顺序) ∪ LLM 可疑条款`，过滤掉长度 < 8 及不存在的 clause_id，截取前 `max_deep`，余下进 `skipped_suspect_ids`；`use_triage=False` 时 suspect = 全部长度 ≥ 8 的条款（截取规则同上）。发 `triage`，再发 `safe_clauses`（非 suspect 且不在 skipped 中的条款）。
  3. 检索：`retrieval="none"` → 空列表、模式 `none`；`"bm25"` → `retrieve_many(embed=None)`；`"hybrid"` → 传 `gateway.embed` 与 `gateway.embed_model`。所有可疑条款一次批量检索。
  4. 深审：`Semaphore(concurrency)` 并发，每条 `asyncio.wait_for(..., per_call_timeout)`；`use_verifier` 时 verify → 有问题则带 `feedback_message` 重试 1 次 → 再 verify → `finalize`；关闭 verifier 时直接 `finalize(issues=[])` 但不剥离引用、不升级等级，`citation_verified=False`；结果为 low/safe 时置 `negotiation=None`；`trace.raw_citations` 保存第一次 LLM 输出的引用。每条完成立即 `yield clause_result`（用 `asyncio.Queue` 或 `as_completed`）。单条异常（超时 / `LLMOutputError` / 其他）→ `yield error{code:"clause_failed", clause_id, message}`，继续。
  5. Missing：按 `required_clauses[contract_type]` 关键词在全文中查找，缺失项发 `missing_clauses`。
  6. `summary`：overall = 存在 high → high，否则存在 medium → medium，否则 low；counts 中 safe = safe_clauses 数 + 深审结果为 safe 数；usage 为所有调用之和；然后 `done`。

- [ ] **Step 1: 写失败测试**（FakeGateway 按 schema 路由：TriageResult → 指定可疑条款；ClauseAuditLLM → 根据消息中的条款文本返回结果）
```python
async def test_event_order_and_types(kb, fake_gw, rental_text):
    evs = [e async for e in run_audit(rental_text, "rental", fake_gw, kb)]
    names = [e.event for e in evs]
    assert names[:4] == ["meta","clauses","triage","safe_clauses"] and names[-3:] == ["missing_clauses","summary","done"]
    for e in evs:
        if e.event == "clause_result": ClauseAudit.model_validate(e.data)
async def test_only_suspects_are_deep_audited(kb, fake_gw, rental_text):
    _ = [e async for e in run_audit(rental_text, "rental", fake_gw, kb)]
    assert fake_gw.calls[ClauseAuditLLM] == len(fake_gw.suspects)
async def test_rule_hit_forces_deep_audit_even_if_triage_misses(kb, labor_text):
    gw = FakeGateway({TriageResult: lambda m: TriageResult(facts=GlobalFacts(contract_term_months=12, probation_months=6, fact_sources={"probation_months":["c004"]}), suspect_clause_ids=[]), ClauseAuditLLM: ok_audit})
    evs = [e async for e in run_audit(labor_text, "labor", gw, kb)]
    assert any(e.event == "clause_result" and e.data["clause_id"] == "c004" for e in evs)
async def test_one_clause_failure_is_isolated(kb, rental_text):
    gw = fake_gw_where_clause_raises("c002", LLMOutputError("bad"))
    names = [e.event async for e in run_audit(rental_text, "rental", gw, kb)]
    assert "error" in names and names[-1] == "done" and names.count("clause_result") >= 1
async def test_audit_completes_when_embedding_fails(kb, rental_text):
    gw = fake_gw_with(embed_error=TimeoutError(), embed_model="BAAI/bge-m3")
    evs = [e async for e in run_audit(rental_text, "rental", gw, kb)]
    assert evs[-1].event == "done"
    assert all(e.data["trace"]["retrieval_mode"] == "bm25_enhanced_fallback" for e in evs if e.event == "clause_result")
async def test_verifier_retry_happens_once(kb, rental_text):
    gw = fake_gw_first_fabricated_then_valid()
    evs = [e async for e in run_audit(rental_text, "rental", gw, kb)]
    r = next(e for e in evs if e.event == "clause_result"); assert r.data["trace"]["verifier"]["retried"] is True and r.data["citation_verified"]
async def test_max_deep_cap(kb, long_text_20_risky):
    evs = [e async for e in run_audit(long_text_20_risky, "rental", fake_gw_all_suspect(), kb, AuditConfig(max_deep=12))]
    assert sum(e.event == "clause_result" for e in evs) == 12 and len(next(e for e in evs if e.event == "triage").data["skipped_suspect_ids"]) > 0
async def test_write_contract_fixture(kb, fake_gw, rental_text):   # 生成前后端共享契约样本
    evs = [e async for e in run_audit(rental_text, "rental", fake_gw, kb)]
    FIXTURE.write_text(json.dumps([{"event": e.event, "data": e.data} for e in evs], ensure_ascii=False, indent=2), "utf-8")
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现（`orchestrator.py` ≤ 350 行；单条审查抽成 `_audit_one(...)`）→ **Step 4:** PASS，并确认 `tests/fixtures/sample_events.json` 已生成且入库。
- [ ] **Step 5:** `core-notes.md`「orchestrator」节（两阶段路由为什么省 Token、并发与错误隔离、为什么规则命中要强制进深审、meta 预期模式 vs trace 实际模式）；提交 `feat(core): 两阶段粗筛+并发精审状态机`。

---

### Task 10: HTTP 接口：审查 SSE、按需话术、BYOK 测试

**Files:**
- Create: `backend/app/api/routes_audit.py`、`tests/test_api_audit.py`、`tests/fixtures/rental_smoke.json`
- Modify: `app/api/routes_misc.py`、`app/main.py`

**Interfaces:**
- Consumes: `run_audit`、`get_llm_config`、`OpenAICompatGateway`、`load_kb`。
- Produces:
  - `POST /api/v1/audit`，body `AuditRequest`，返回 `EventSourceResponse`（sse-starlette，`ping=15`，headers 含 `X-Accel-Buffering: no`、`Cache-Control: no-cache`），每个 `AuditEvent` → `event: <name>\ndata: <json>`；全局 `asyncio.Semaphore(max_concurrent_audits)`，`locked()` 时 429 `{"code":"busy"}`；信号量和网关都在生成器 finally 中释放 / `aclose()`。
  - `POST /api/v1/negotiate`，body `{contract_type, clause_text (≤3000), analysis (≤2000)}` → `Negotiation` JSON。
  - `POST /api/v1/byok/test` → `{"chat_ok": bool, "embed_ok": bool | null, "vision_configured": bool, "retrieval_mode": RetrievalMode, "error": str | null}`（chat 用 `max_tokens=1` 的最小调用；embed 只在配置了 embed 时测 1 条；error 文本不得含 Key）。
  - 依赖覆盖点：`get_gateway(cfg: LLMConfig = Depends(get_llm_config)) -> LLMGateway`（测试中 `app.dependency_overrides` 注入 FakeGateway）。
  - 错误响应统一 `{"code": str, "message": str}`；`RequestValidationError` → 422。

- [ ] **Step 1: 写失败测试**
```python
def test_audit_streams_events(client_with_fake, rental_text, byok_headers):
    with client_with_fake.stream("POST", "/api/v1/audit", json={"text": rental_text, "contract_type": "rental"}, headers=byok_headers) as r:
        assert r.status_code == 200 and r.headers["x-accel-buffering"] == "no"
        body = "".join(r.iter_text())
    assert "event: meta" in body and "event: done" in body
def test_audit_rejects_oversized_text(client_with_fake, byok_headers):
    assert client_with_fake.post("/api/v1/audit", json={"text": "租" * 30001, "contract_type": "rental"}, headers=byok_headers).status_code == 422
def test_audit_rejects_bad_contract_type(client_with_fake, byok_headers):
    assert client_with_fake.post("/api/v1/audit", json={"text": "x"*50, "contract_type": "loan"}, headers=byok_headers).status_code == 422
def test_api_key_never_in_stream(client_with_fake, rental_text, byok_headers):
    with client_with_fake.stream("POST", "/api/v1/audit", json={"text": rental_text, "contract_type": "rental"}, headers=byok_headers) as r:
        assert byok_headers["X-LLM-API-Key"] not in "".join(r.iter_text())
def test_busy_returns_429(client_with_fake, saturate_audit_semaphore, rental_text, byok_headers):
    assert client_with_fake.post("/api/v1/audit", json={"text": rental_text, "contract_type": "rental"}, headers=byok_headers).status_code == 429
def test_negotiate_returns_two_styles(client_with_fake, byok_headers):
    j = client_with_fake.post("/api/v1/negotiate", json={"contract_type":"rental","clause_text":"押金不予退还","analysis":"a"}, headers=byok_headers).json()
    assert j["polite"] and j["firm"] and j["suggested_revision"]
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS。
- [ ] **Step 5:** 真实冒烟（需开发者 Key，从 `.env` 读）：启动服务后用 `curl.exe -N -X POST http://127.0.0.1:7860/api/v1/audit -H "Content-Type: application/json" -H "X-LLM-Base-URL: ..." -H "X-LLM-API-Key: ..." -H "X-LLM-Chat-Model: ..." -H "X-Embed-Model: ..." --data-binary "@tests/fixtures/rental_smoke.json"`，期望逐条看到 `event: clause_result`，最后 `event: done`；把 summary 中 usage 总 Token 与 latency 记入 core-notes「冒烟记录」（应在 8k~18k 附近；明显超出在 Week 2 检查点汇报）。
- [ ] **Step 6:** 提交 `feat(api): 审查 SSE、按需话术与 BYOK 连通测试`。

---

### Task 11: 单条款追问 Agent `followup_agent.py` + `/followup`

**Files:**
- Create: `backend/app/core/followup_agent.py`、`tests/test_followup_agent.py`
- Modify: `app/api/routes_audit.py`

**Interfaces:**
- Consumes: `LLMGateway.chat_with_tools / chat_stream`、`HybridRetriever.search`、`run_rule_by_id`、`RULE_REGISTRY`。
- Produces:
  - `TOOLS: list[dict]`（OpenAI tools 格式）：`search_legal_kb(query: str, domain: "rental"|"labor"|"internship")` → 返回 top3 `{law_name, article_no, content}`；`run_rule_calculator(rule_id: enum(RULE_REGISTRY 键), params: object)` → 返回 findings 摘要。
  - `FollowUpRequest(contract_type, clause_text: str (≤3000), audit_summary: str (≤2000), history: list[{role: "user"|"assistant", content: str}] (≤10 条), question: str (≤500))`。
  - `async def run_followup(req: FollowUpRequest, gateway, kb) -> AsyncIterator[AuditEvent]`，事件：`tool_call {name, args, result_preview}`、`token {text}`、`done {usage}`、`error {code, message}`。
  - 循环：最多 3 轮 `chat_with_tools`；某轮返回无 `tool_calls` → 用当前 messages 调 `chat_stream` 流式产出最终回答；3 轮后仍要求调用工具 → 追加系统消息“请基于已有信息直接回答”后流式输出。工具参数 JSON 解析失败或 `run_rule_by_id` 抛错 → 把错误文本作为 tool 结果返回给模型，不抛出。
  - `POST /api/v1/followup` → SSE。

- [ ] **Step 1: 写失败测试**
```python
async def test_tool_loop_then_stream(kb):
    gw = FakeGateway({}, tool_turns=[tool_call("search_legal_kb", {"query":"押金","domain":"rental"}), final()], stream_tokens=["可以", "主张退还"])
    evs = [e async for e in run_followup(req("押金不退合法吗"), gw, kb)]
    assert [e.event for e in evs] == ["tool_call","token","token","done"]
async def test_tool_loop_capped_at_three(kb):
    gw = FakeGateway({}, tool_turns=[tool_call("search_legal_kb", {"query":"x","domain":"rental"})]*5, stream_tokens=["答"])
    evs = [e async for e in run_followup(req("q"), gw, kb)]
    assert sum(e.event == "tool_call" for e in evs) == 3 and evs[-1].event == "done"
async def test_bad_tool_args_do_not_crash(kb):
    gw = FakeGateway({}, tool_turns=[raw_tool_call("run_rule_calculator", "{not json"), final()], stream_tokens=["好"])
    assert [e async for e in run_followup(req("q"), gw, kb)][-1].event == "done"
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS → **Step 5:** 提交 `feat(core): 单条款多轮追问 Agent`。

---

### Task 12: 扫描件 / 拍照视觉解析 `/parse/vision`

**Files:**
- Create: `backend/app/core/vision.py`、`backend/app/api/routes_parse.py`、`tests/test_vision.py`

**Interfaces:**
- Produces: `VISION_PROMPT`（要求：逐字转录合同文字，保留条款编号与换行，表格转 Markdown 表格，不总结、不改写、不补全看不清的字，看不清处写 `[无法辨认]`）；`async def extract_text(images: list[tuple[bytes, str]], gateway) -> tuple[str, Usage]`（按顺序逐张调用、用 `\n\n` 拼接）；`POST /api/v1/parse/vision`（`multipart/form-data`，字段 `files`，> 5 个 → 413，任一 > 4 MB → 413，MIME 不在 `image/jpeg|image/png|image/webp` → 415）→ `{"text": str, "usage": Usage}`；未配置视觉模型（`gateway.has_vision` 为假）→ 400 `{"code":"vision_not_configured"}`。

- [ ] **Step 1: 写失败测试**
```python
def test_rejects_too_many_files(client_with_fake, byok_vision_headers, jpg):
    files = [("files", (f"{i}.jpg", jpg, "image/jpeg")) for i in range(6)]
    assert client_with_fake.post("/api/v1/parse/vision", files=files, headers=byok_vision_headers).status_code == 413
def test_rejects_non_image(client_with_fake, byok_vision_headers):
    assert client_with_fake.post("/api/v1/parse/vision", files=[("files", ("a.pdf", b"%PDF", "application/pdf"))], headers=byok_vision_headers).status_code == 415
def test_requires_vision_config(client_with_fake_no_vision, byok_headers, jpg):
    assert client_with_fake_no_vision.post("/api/v1/parse/vision", files=[("files", ("a.jpg", jpg, "image/jpeg"))], headers=byok_headers).json()["code"] == "vision_not_configured"
async def test_pages_joined_in_order():
    gw = FakeGateway({}, vision_texts=["第一页", "第二页"]); text, _ = await extract_text([(b"a","image/jpeg"), (b"b","image/jpeg")], gw); assert text == "第一页\n\n第二页"
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现（图片以 `data:<mime>;base64,...` 放入 `image_url` 内容块）→ **Step 4:** PASS。
- [ ] **Step 5:** 真实冒烟：用一张示例合同照片调用接口，人工核对转录准确度，结论写进 core-notes。提交 `feat(api): 扫描件与拍照合同视觉解析`。

> **Week 2 结束检查点：** 后端 `uv run pytest -q` 全绿、`uv run ruff check .` 无错误；交回规划模型评审（附：真实冒烟的 Token 消耗、耗时、发现的问题）。

---

# Week 3 — 前端体验与隐私闭环

### Task 13: 前端骨架、类型镜像与事件 reducer

**Files:**
- Create: `frontend/`（`npm create vite@latest frontend -- --template react-ts`）、`vite.config.ts`、`src/types/events.ts`、`src/state/auditReducer.ts`、`src/state/auditReducer.test.ts`、`src/App.tsx`、`src/main.tsx`、`src/index.css`
- Modify: `backend/app/main.py`、新增 `backend/tests/test_spa.py`

**Interfaces:**
- Produces:
  - `types/events.ts`：与“核心数据契约”逐字段对应的 TS 类型 + 判别联合 `type AuditEvent = { event: "meta"; data: Meta } | { event: "clauses"; data: ClausesData } | ...`（覆盖全部 10 种事件）。
  - `type AuditState = { status: "idle"|"streaming"|"done"|"error"; meta?: Meta; normalizedText: string; clauses: Clause[]; results: Record<string, ClauseAudit>; safeIds: string[]; triage?: TriageData; missing: MissingClause[]; summary?: Summary; errors: {code:string; message:string; clause_id?:string}[]; failMessage?: string }`
  - `initialAuditState`、`auditReducer(state, action: {type:"event"; event: AuditEvent} | {type:"reset"} | {type:"start"} | {type:"fail"; message: string}): AuditState`
- 配置：`npm i react-router-dom pdfjs-dist mammoth @microsoft/fetch-event-source`；`npm i -D tailwindcss @tailwindcss/vite vitest @testing-library/react @testing-library/jest-dom jsdom`；`vite.config.ts` 中 `plugins: [react(), tailwindcss()]`、`server.proxy: {"/api": "http://127.0.0.1:7860"}`、`build.outDir: "../backend/app/static"`、`build.emptyOutDir: true`、`test.environment: "jsdom"`；`tsconfig` 开启 `resolveJsonModule`；路由 `/` → WorkspacePage（占位）、`/eval` → EvalPage（占位）。

- [ ] **Step 1: 写失败测试**（直接读后端生成的契约样本）
```ts
import events from "../../../backend/tests/fixtures/sample_events.json";
test("replaying backend fixture yields done state", () => {
  const s = (events as AuditEvent[]).reduce((st, e) => auditReducer(st, { type: "event", event: e }), auditReducer(initialAuditState, { type: "start" }));
  expect(s.status).toBe("done");
  expect(s.clauses.length).toBeGreaterThan(0);
  expect(Object.keys(s.results).length + s.safeIds.length).toBeGreaterThan(0);
  expect(s.summary?.overall_risk).toMatch(/high|medium|low/);
});
test("error event keeps streaming", () => {
  const s = auditReducer({ ...initialAuditState, status: "streaming" }, { type: "event", event: { event: "error", data: { code: "clause_failed", message: "x", clause_id: "c002" } } });
  expect(s.status).toBe("streaming"); expect(s.errors).toHaveLength(1);
});
```
- [ ] **Step 2:** `npx vitest run` → FAIL → **Step 3:** 实现 → **Step 4:** PASS；`npm run build` 成功并输出到 `backend/app/static`。
- [ ] **Step 5:** `backend/app/main.py`：若 `app/static/index.html` 存在，挂载 `/assets` 等静态资源，并对非 `/api` 开头的 GET 请求回退到 `index.html`（支持刷新 `/eval`）。后端测试 `test_spa_fallback_serves_index`（用临时 static 目录，断言 `GET /eval` 返回 index 内容、`GET /api/v1/nope` 仍 404）。提交 `feat(web): 前端骨架、类型镜像与事件 reducer`。

---

### Task 14: 浏览器本地解析与 PII 脱敏

**Files:**
- Create: `src/lib/parse/pdf.ts`、`src/lib/parse/docx.ts`、`src/lib/parse/image.ts`、`src/lib/pii/redact.ts`、`src/lib/parse/parse.test.ts`、`src/lib/pii/redact.test.ts`

**Interfaces:**
- Produces:
  - `joinPdfTextItems(items: {str: string; hasEOL?: boolean}[]): string`（纯函数）；`async function parsePdf(file: File): Promise<{ text: string; scannedPages: number[]; pageCount: number }>`（页面非空白字符 < 20 视为扫描页）；`async function renderPdfPagesToJpeg(file: File, pages: number[]): Promise<Blob[]>`（最多 5 页）。pdfjs worker：`import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url"; GlobalWorkerOptions.workerSrc = workerSrc;`
  - `htmlToContractText(html: string): string`（段落换行，`<table>` 转 Markdown 表格行）；`async function parseDocx(file: File): Promise<string>`（`mammoth.convertToHtml({arrayBuffer})` → `htmlToContractText`）。
  - `async function compressImage(file: Blob, maxEdge = 2000, quality = 0.85): Promise<Blob>`。
  - `type PiiKind = "id_card"|"phone"|"bank_card"|"email"|"wechat"|"address"|"party_name"|"custom"`；`type PiiHit = { kind: PiiKind; start: number; end: number; original: string; placeholder: string }`；`detectPii(text: string, customTerms?: string[]): PiiHit[]`；`applyRedaction(text: string, hits: PiiHit[], enabledKinds: Set<PiiKind>): string`；`luhn(digits: string): boolean`；`MAX_TEXT_CHARS = 30000`；`validateTextLength(text): {ok: boolean; message?: string}`。
- 识别规则（定死）：身份证 `(?<!\d)[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)`；手机 `(?<!\d)1[3-9]\d{9}(?!\d)`；银行卡 `(?<!\d)\d{16,19}(?!\d)` 且 Luhn 校验通过；邮箱常规正则；微信 `微信(?:号)?[:：]\s*([A-Za-z][-_A-Za-z0-9]{5,19})` 只替换号码；地址 `(?:地址|住址|坐落于|房屋位于)[:：]?\s*([^\n，。]{4,60})` 只替换捕获组；当事人姓名 `(甲方|乙方|出租人|承租人|出租方|承租方|用人单位|劳动者|实习生)(?:（[^）]*）)?[:：]\s*([^\s，。\n]{2,20})` 只替换捕获组（用人单位名称也替换，占位为 `[用人单位名称]`）。占位符：按角色词 `[甲方姓名]`/`[乙方姓名]`/`[出租人姓名]`…、`[身份证号_1]`、`[手机号_1]`、`[银行卡号_1]`、`[邮箱_1]`、`[微信号_1]`、`[地址_1]`、`[自定义_1]`；相同原文复用同一占位符。命中区间重叠时保留更长者。

- [ ] **Step 1: 写失败测试**
```ts
test("detects and redacts core PII", () => {
  const t = "甲方：张三\n身份证号：110101199003077777\n电话：13812345678\n房屋位于：广州市天河区某某路88号1201房";
  const out = applyRedaction(t, detectPii(t), new Set(["party_name","id_card","phone","address"]));
  expect(out).toContain("[甲方姓名]"); expect(out).not.toContain("张三");
  expect(out).not.toContain("13812345678"); expect(out).toContain("[地址_1]");
});
test("keeps amounts dates and article numbers", () => {
  const t = "第3条 月租金2500元，押二付一，自2027年7月1日起，违约金为12000元。合同编号20270701123456";
  expect(applyRedaction(t, detectPii(t), new Set(["id_card","phone","bank_card","email","address","party_name"]))).toBe(t);
});
test("bank card requires luhn", () => {
  const n = "6222020200112233445";
  expect(detectPii(`卡号${n}`).filter(h => h.kind === "bank_card")).toHaveLength(luhn(n) ? 1 : 0);
});
test("same original reuses placeholder", () => { const t = "电话13812345678，再次确认13812345678"; expect(applyRedaction(t, detectPii(t), new Set(["phone"])).match(/\[手机号_1\]/g)).toHaveLength(2); });
test("custom terms redacted", () => { const t = "房东王大锤"; expect(applyRedaction(t, detectPii(t, ["王大锤"]), new Set(["custom"]))).toBe("房东[自定义_1]"); });
test("rejects text over limit", () => { expect(validateTextLength("租".repeat(30001)).ok).toBe(false); });
test("html table to markdown", () => { expect(htmlToContractText("<p>第一条</p><table><tr><td>租金</td><td>2500</td></tr></table>")).toContain("| 租金 | 2500 |"); });
test("pdf items joined by EOL", () => { expect(joinPdfTextItems([{str:"第一条",hasEOL:true},{str:"租期"}])).toBe("第一条\n租期"); });
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS → **Step 5:** 提交 `feat(web): 浏览器本地文档解析与 PII 脱敏`。

---

### Task 15: BYOK 存储与 API 客户端

**Files:**
- Create: `src/config/providers.ts`、`src/lib/byok/store.ts`、`src/lib/api/client.ts`、`src/lib/byok/store.test.ts`

**Interfaces:**
- Produces:
  - `type Provider = { id: "dashscope"|"siliconflow"|"deepseek"|"custom"; label: string; baseUrl: string; chatModel: string; visionModel?: string; embedModel?: string; signupUrl?: string }`；`PROVIDERS: Provider[]`（见计划头部预设表；执行时打开各厂商官方文档核对模型名，有变动以文档为准并在提交说明中注明）。
  - `type ByokConfig = { providerId: string; baseUrl: string; apiKey: string; chatModel: string; vision?: { baseUrl?: string; apiKey?: string; model: string }; embed?: { baseUrl?: string; apiKey?: string; model: string } }`
  - `createByokStore(storage?: Storage | null): { load(): ByokConfig | null; save(c: ByokConfig): void; clear(): void; persistent: boolean }`：探测存储可写（try/catch 写读删测试键），不可写 → 内存态且 `persistent=false`；存储键 `cg.byok.v1`。
  - `byokHeaders(c: ByokConfig): Record<string,string>`（只输出非空字段）。
  - `class ApiError extends Error { code: string; status: number }`；`streamAudit(body: {text: string; contract_type: ContractType}, cfg: ByokConfig, onEvent: (e: AuditEvent) => void, signal: AbortSignal): Promise<void>`（`fetchEventSource`，`openWhenHidden: true`，`onopen` 非 2xx 时解析 `{code,message}` 抛 `ApiError`，`onerror` 重新抛出以禁止自动重连）；`streamFollowup(body, cfg, onEvent, signal)` 同形；`negotiate(body, cfg): Promise<Negotiation>`；`testByok(cfg)`；`parseVision(files: Blob[], cfg): Promise<{text: string}>`。

- [ ] **Step 1: 写失败测试**
```ts
test("falls back to memory when storage throws", () => {
  const broken = { setItem() { throw new Error("denied"); }, getItem() { return null; }, removeItem() {} } as unknown as Storage;
  const s = createByokStore(broken); s.save(cfg); expect(s.persistent).toBe(false); expect(s.load()).toEqual(cfg);
});
test("persists with working storage", () => { const s = createByokStore(window.localStorage); s.save(cfg); expect(createByokStore(window.localStorage).load()).toEqual(cfg); });
test("headers omit empty optional groups", () => {
  expect(byokHeaders({ ...cfg, vision: undefined, embed: { model: "BAAI/bge-m3" } })).toEqual({ "X-LLM-Base-URL": cfg.baseUrl, "X-LLM-API-Key": cfg.apiKey, "X-LLM-Chat-Model": cfg.chatModel, "X-Embed-Model": "BAAI/bge-m3" });
});
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS → **Step 5:** 提交 `feat(web): BYOK 存储降级与 API 客户端`。

---

### Task 16: 审查工作台 UI

**Files:**
- Create: `src/pages/WorkspacePage.tsx`、`src/components/{InputPanel,RedactionReview,ByokDrawer,ContractView,ResultPanel,SummaryBar,RiskCard,TracePanel,Disclaimer}.tsx`、`src/components/segment.ts`、`src/components/segment.test.ts`、`src/lib/report/exportMarkdown.ts`、`src/lib/report/exportMarkdown.test.ts`

**Interfaces:**
- Consumes: Tasks 13~15。
- Produces: `segmentText(normalizedText: string, clauses: Clause[], results: Record<string, ClauseAudit>): Segment[]`（`Segment = { clauseId: string; text: string; level: RiskLevel | "pending"; isQuote: boolean }`；条款之间的空隙文本输出为 `clauseId:""`、`level:"pending"` 段，保证拼接还原原文；safe 条款 level 为 `safe`）；`exportMarkdown(state: AuditState, contractType: ContractType): string`（首行为免责声明，随后按 高风险→中风险→低风险 分节，再列缺失条款）；`guessContractType(text: string): ContractType`（含“租赁/出租/承租”→rental，含“实习”→internship，否则 labor）。
- 页面流程：
  1. **InputPanel**：三个入口——粘贴文本（textarea）、上传 PDF/DOCX（本地解析）、上传图片（≤5 张，需视觉模型，未配置则禁用并提示）；PDF 有扫描页时显示“检测到 N 页扫描件，可用视觉模型识别（会把这些页面图片发送给你配置的模型）”按钮。顶部有样例画廊入口（Task 18 接入）。
  2. **RedactionReview**：合同身份三选一（`guessContractType` 预选，可改）；PII 命中列表按类别带开关、可添加自定义打码词；实时预览脱敏后文本；字数超限时禁用提交并提示；“开始审查”需已配置 BYOK，否则打开 ByokDrawer。
  3. **ByokDrawer**：预设下拉、Key 输入（`type=password`）、高级折叠区（Vision/Embedding 覆盖）、“连通性测试”显示 `testByok` 结果与将使用的检索模式；`persistent=false` 时显示“当前环境无法本地保存，请在新标签页打开以保存配置”。说明文案：“Key 仅保存在当前浏览器，请求时直接转发给你选择的模型服务，服务端不记录。”
  4. **分屏**（≥1024px 左右分栏，窄屏上下堆叠）：左 `ContractView` 渲染 `segmentText`，high/medium/low 分别 `bg-red-100`/`bg-orange-100`/`bg-sky-100`，引用片段加下划线，每个条款元素 `id="clause-<id>"`；右 `SummaryBar`（类型、整体风险、计数、缺失条款数、“导出报告”按钮下载 `.md`）+ `RiskCard` 列表（按 high→medium→low 排序，流式追加）+ 缺失条款清单 + 错误条目（“该条分析失败”）。点击卡片 → 左侧 `scrollIntoView({behavior:"smooth", block:"center"})` 并闪烁 1.2s；点击左侧条款 → 右侧对应卡片滚动高亮。
  5. **RiskCard**：等级徽章、标题、分析、规则徽章（来自 `trace.rule_findings`，heuristic 标“经验提示”）、法条折叠区（`citation_verified` 为真显示“已通过原文校验 ✓”，否则“部分引用已移除，建议人工复核”）、话术区（温和/坚定 Tab + 修订建议 + 复制按钮；`negotiation` 为空时显示“生成协商话术”按钮→`negotiate`）、“查看 AI 证据链”（TracePanel：检索模式、Top-K 法条及 bm25/vector/trap 排名与 rrf 分数、规则输入输出、校验记录、耗时、Token）、“继续追问”（Task 17）。
  6. 页面底部 `Disclaimer` 固定文案。

- [ ] **Step 1: 写失败测试**
```ts
test("segments cover full text and mark quote", () => {
  const text = "第一条 租期一年。\n第二条 押金不予退还。";
  const clauses = [{clause_id:"c001",index:1,title:null,text:"第一条 租期一年。",start:0,end:9},{clause_id:"c002",index:2,title:null,text:"第二条 押金不予退还。",start:10,end:21}];
  const segs = segmentText(text, clauses, { c002: audit({ risk_level: "high", quote_start: 14, quote_end: 20 }) });
  expect(segs.map(s => s.text).join("")).toBe(text);
  expect(segs.find(s => s.isQuote)?.text).toBe("押金不予退还");
});
test("export starts with disclaimer", () => {
  const md = exportMarkdown(doneStateFromFixture(), "rental");
  expect(md.split("\n")[0]).toContain("不构成法律意见");
});
test("guess contract type", () => { expect(guessContractType("房屋租赁合同 出租方")).toBe("rental"); expect(guessContractType("实习协议")).toBe("internship"); expect(guessContractType("劳动合同书")).toBe("labor"); });
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS。
- [ ] **Step 5: 手动验证**（`uv run uvicorn app.main:create_app --factory --port 7860` + `npm run dev`，用开发者 Key）：粘贴一份租房合同 → 脱敏确认 → 卡片逐条流入 → 点卡片左侧定位闪烁 → 展开证据链 → 导出 Markdown；用 DeepSeek 单 Key 时证据链显示 `bm25_enhanced_fallback`。
- [ ] **Step 6:** 提交 `feat(web): 分屏审查工作台`。

---

### Task 17: 追问抽屉与按需话术

**Files:**
- Create: `src/components/FollowUpDrawer.tsx`、`src/components/FollowUpDrawer.test.tsx`

**Interfaces:**
- Consumes: `streamFollowup`、`negotiate`、`ClauseAudit`。
- Produces: `<FollowUpDrawer audit={ClauseAudit} clauseText={string} contractType={ContractType} onClose={() => void} />`；三个快捷问题按钮固定文案：「如果我签了这条，法律上真的有效吗？」「对方拒绝修改这条，我该怎么留证据？」「这条最坏情况下我要赔多少？」；`tool_call` 事件渲染为小灰条（`search_legal_kb` → “正在检索法条…”，`run_rule_calculator` → “正在计算规则…”）；`token` 追加到当前回答；历史最多保留 10 条传给后端；关闭抽屉时 abort 当前流。

- [ ] **Step 1: 写失败测试**：mock `streamFollowup` 依次触发 `tool_call(search_legal_kb)`、`token("可以")`、`token("主张")`、`done`，断言渲染出“正在检索法条”与“可以主张”，并且第二次提问时传入的 `history` 长度为 2。
- [ ] **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS → **Step 5:** 手动验证一次真实追问 → 提交 `feat(web): 单条款追问抽屉`。

---

### Task 18: 4 份经典样例与离线回放

**Files:**
- Create: `backend/eval/schema.py`（先只放 `EvalCase`/`ExpectedRisk`/`load_cases`，定义见 Task 19）、`backend/eval/datasets/cases/{rental_trap_01,labor_trap_01,internship_trap_01,clean_rental_01}.json`、`backend/scripts/record_sample.py`、`frontend/public/samples/*.json`、`frontend/public/samples/index.json`、`src/lib/replay/replayer.ts`、`src/lib/replay/replayer.test.ts`、`src/components/SampleGallery.tsx`

**Interfaces:**
- Produces:
  - 样例文件格式：`{ sample_id, title, subtitle, contract_type, input_text, recorded_at, chat_model, events: { t_ms: number; event: string; data: object }[] }`；`index.json`：`[{sample_id, title, subtitle, contract_type}]`。
  - `record_sample.py --case <id> --provider dashscope|siliconflow --out <path>`：读 `.env` 的 Key，构造 `OpenAICompatGateway`，直接调用 `run_audit`，按相对时间戳写出；写出前断言文件内容不含任何 Key 字符串。
  - `replay(sample, onEvent: (e: AuditEvent) => void, opts?: { speed?: number; maxGapMs?: number; signal?: AbortSignal }): Promise<void>`，默认 `speed=1.5`、`maxGapMs=800`。
- 4 份样例按设计文档 5.2 第 1 点编写（人名/地址用虚构或占位符，合同文本必须包含对应陷阱条款原句；`clean_rental_01` 参照官方住房租赁合同示范文本改写，不含霸王条款）。

- [ ] **Step 1: 写失败测试**
```ts
test("replay emits all events in order with capped gaps", async () => {
  vi.useFakeTimers(); const got: string[] = [];
  const p = replay({ ...sample, events: [{t_ms:0,event:"meta",data:{}},{t_ms:10000,event:"done",data:{}}] } as any, e => got.push(e.event), { maxGapMs: 800, speed: 1 });
  await vi.advanceTimersByTimeAsync(800); await p; expect(got).toEqual(["meta","done"]);
});
```
- [ ] **Step 2:** FAIL → **Step 3:** 实现 replayer 与 SampleGallery（卡片点击 → 直接进入分屏并回放，标注“离线示例 · 未消耗 Token”，回放结束显示“用我自己的合同试试”按钮）→ **Step 4:** PASS。
- [ ] **Step 5:** 录制：`uv run python scripts/record_sample.py --case rental_trap_01 --provider dashscope --out ../frontend/public/samples/rental_trap_01.json`（4 份都录）；人工通读每份结果，若有明显错误（误报合规条款、法条张冠李戴），先修提示词/规则再重录。
- [ ] **Step 6: 手动验证**：未配置 Key 的无痕窗口打开首页 → 3 秒内可点样例看到完整回放、证据链可展开。提交 `feat(web): 经典样例离线回放`。

> **Week 3 结束检查点：** 前端 `npx vitest run`、后端 `uv run pytest -q` 全绿，`npm run build` 成功；交回规划模型评审（附：4 份样例录制的人工核对结论、界面截图）。

---

# Week 4 — Eval、上线、包装

### Task 19: Eval 数据集、评测引擎与三组消融

**Files:**
- Create: `backend/eval/{__init__,metrics,baselines,runner,run}.py`、补全 `eval/schema.py`、`eval/datasets/cases/*.json`（补齐到 27 份）、`tests/test_eval_metrics.py`、`tests/test_eval_runner.py`

**Interfaces:**
- Produces:
  - `EvalCase(BaseModel)`：`id; category: Literal["rental_traps","labor_traps","internship_traps","adversarial_traps","clean_negatives"]; contract_type; title; text; expected: list[ExpectedRisk]; acceptable_extra: list[str] = []; expected_rule_ids: list[str] = []`；`ExpectedRisk(anchor: str, min_level: Literal["medium","high"], expected_chunk_ids: list[str] = [], note: str = "")`。`anchor` 是能唯一定位条款的原文子串。`load_cases(dir) -> list[EvalCase]`。
  - `map_anchor_to_clause(clauses: list[Clause], anchor: str) -> str`（找不到或多处命中 → `ValueError`）。
  - `@dataclass CaseOutcome: case_id; flagged: dict[str, RiskLevel]（clause_id→等级，仅 medium/high 记入）; citations_raw: list[CitationRef]; citations_final: list[CitationRef]; quotes_total: int; quotes_grounded: int; rule_ids: list[str]; schema_failures: int; llm_calls: int; usage: Usage; latency_ms: int`
  - `metrics.py`：`score(cases: list[EvalCase], outcomes: list[CaseOutcome], registry) -> EvalMetrics`，字段：`recall, precision, f1, clean_fpr（clean_negatives 中被标红条款数 / 其总条款数）, clean_doc_fpr（至少一条被标红的 clean 文档比例）, citation_hallucination_raw, citation_hallucination_final（不在知识库注册表中的引用 / 全部引用，无引用时为 0）, quote_grounding_rate, rule_tool_accuracy（expected_rule_ids 被命中的比例；无期望规则的用例产生任何 high 级 statute finding 计为错误）, schema_valid_rate, avg_tokens, avg_latency_ms, est_cost_cny`。TP = expected 条款被标红且等级 ≥ `min_level`；FP = 标红但不在 expected ∪ acceptable_extra；FN = expected 未达标。
  - `baselines.py`：`async def baseline_audit(case, gateway) -> CaseOutcome`（整份合同一次 `chat_json`，schema `BaselineOutput(items: list[BaselineItem(evidence_quote, risk_level, citations)])`，按 quote 映射回条款，映射不到的计为 FP 且 quote 不 grounded）。
  - `runner.py`：`CONFIGS = {"baseline": None, "v1_bm25": AuditConfig(retrieval="bm25", use_rules=False, use_verifier=False), "v2_full": AuditConfig()}`；`async def run_eval(cases, gateway_factory, kb, config_names, concurrency=2) -> dict[str, EvalMetrics]`；同时写 `reports/<config>.raw.jsonl`（每用例的 outcome 与事件，供 Badcase 分析）。
  - CLI：`uv run python -m eval.run --configs baseline,v1_bm25,v2_full --provider dashscope [--cases eval/datasets/cases] [--out eval/reports] [--publish ../frontend/public/eval/eval_report.json] [--fake]`；`main_async(argv) -> dict`；输出 `eval_report.json`（`{generated_at, provider, chat_model, embed_model, dataset:{total, by_category}, results:{config: EvalMetrics}, highlights: [{case_id, clause_anchor, baseline, v2_full, note}], iterations: []}`）与 `eval_report.md`（对比表 + 3~5 条 Badcase 改进说明 + 迭代记录表）。`--fake` 使用 FakeGateway 跑通流程，供 CI。
- 数据集组成（共 27）：rental_traps 8、labor_traps 7、internship_traps 4、adversarial_traps 4、clean_negatives 4（含 Task 18 的 4 份）。每个陷阱用例 2~4 个 expected；adversarial 必须覆盖：跨条款冲突、模糊措辞免责、长文中埋 1 句霸王条款（≥ 25 条）、实习协议里伪装劳动关系。

- [ ] **Step 1: 写失败测试**
```python
def test_dataset_is_valid():
    cases = load_cases(CASES_DIR); assert len(cases) == 27
    assert Counter(c.category for c in cases) == {"rental_traps":8,"labor_traps":7,"internship_traps":4,"adversarial_traps":4,"clean_negatives":4}
    for c in cases:
        clauses = split_clauses(normalize_text(c.text))
        for e in c.expected: map_anchor_to_clause(clauses, e.anchor)        # 不抛即通过
def test_score_basic(registry):
    m = score([case_with_two_expected], [outcome(flagged={"c001":"high","c003":"medium"})], registry)  # c001、c002 期望；c003 非期望
    assert (m.recall, m.precision) == (0.5, 0.5)
def test_hallucination_counts_unknown_articles(registry):
    m = score([case_any], [outcome(citations_raw=[ref("民法典","第九百九十九条"), ref("民法典","第五百八十五条")], citations_final=[ref("民法典","第五百八十五条")])], registry)
    assert m.citation_hallucination_raw == 0.5 and m.citation_hallucination_final == 0.0
async def test_runner_fake_mode_produces_report(tmp_path):
    await main_async(["--configs","baseline,v1_bm25,v2_full","--fake","--out",str(tmp_path)])
    assert set(json.loads((tmp_path/"eval_report.json").read_text("utf-8"))["results"]) == {"baseline","v1_bm25","v2_full"}
```
- [ ] **Step 2:** FAIL → **Step 3:** 编写 23 份新用例 + 实现 → **Step 4:** PASS。
- [ ] **Step 5: 真实跑批**：`uv run python -m eval.run --configs baseline,v1_bm25,v2_full --provider dashscope --publish ../frontend/public/eval/eval_report.json`。验收：`v2_full.citation_hallucination_final == 0`、`rule_tool_accuracy == 1.0`、`schema_valid_rate ≥ 0.98`、`avg_tokens` 在 8k~18k 附近；`v2_full.f1` 高于 baseline。
- [ ] **Step 6: Badcase 迭代**：读 `eval/reports/*.raw.jsonl` 中 FN/FP，分类记录（提示词 / 检索 / 规则 / 切分），每轮只改一类并重跑 v2_full，最多 3 轮；每轮结果追加到 `iterations`（轮次、改动、F1、clean FPR、幻觉率），最后重跑三组并 `--publish`。**严禁为了刷分修改用例标注**；标注确有错误时单独提交并在说明里写明理由。
- [ ] **Step 7:** `core-notes.md`「eval」节；提交 `feat(eval): 黄金/对抗评测集与三组消融`。

---

### Task 20: `/eval` 评测基准页

**Files:**
- Create: `src/pages/EvalPage.tsx`、`src/components/MetricBars.tsx`、`src/pages/EvalPage.test.tsx`

**Interfaces:**
- Consumes: `/eval/eval_report.json`（静态文件）。
- Produces: 页面区块——数据集构成（按类别计数）、指标卡（v2_full 的 F1、Precision、Recall、clean FPR、法条编造率、规则准确率、平均 Token、平均耗时）、三组消融对比（纯 CSS 横向条形图，不引图表库）、Badcase 改进案例列表、迭代记录表、模型与生成时间说明；文件缺失时显示“尚未生成评测报告”。

- [ ] **Step 1:** 测试：mock `fetch` 返回最小报告，断言渲染出三组配置名与 v2_full 的 F1 数值；返回 404 时显示“尚未生成评测报告”。 **Step 2:** FAIL → **Step 3:** 实现 → **Step 4:** PASS → **Step 5:** 提交 `feat(web): 评测基准展示页`。

---

### Task 21: Docker 镜像与魔搭创空间上线

**Files:**
- Create: `Dockerfile`、`.dockerignore`、（按魔搭文档需要的）配置文件
- Modify: `README.md`（部署小节）、`backend/app/main.py`（启动预热）

**Interfaces:**
- Dockerfile（多阶段）：Stage 1 `node:22-alpine`：在 `/app/frontend` 执行 `npm ci && npm run build`（输出到 `/app/backend/app/static`）；Stage 2 `python:3.12-slim`：安装 uv，`uv sync --frozen --no-dev`，拷贝 `backend/`（含 `knowledge/build`）与 Stage 1 的 static，`ENV PORT=7860`，`EXPOSE 7860`，`CMD ["sh","-c","uv run --no-dev uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT} --proxy-headers"]`。`.dockerignore` 排除 `node_modules`、`.venv`、`.env`、`backend/eval/reports`、`backend/tests`。
- 启动预热：`create_app` 中加载 KB 并初始化 jieba（避免首个请求慢）。

- [ ] **Step 1:** 本机没有 Docker，先做“生产形态”本地验证：`cd frontend; npm run build`，`cd ../backend; uv run uvicorn app.main:create_app --factory --port 7860`，浏览器访问 `http://127.0.0.1:7860/` 与 `/eval`（刷新不 404），跑一次真实审查。
- [ ] **Step 2:** 用 `search_web` 查阅魔搭创空间 Docker 部署官方文档，按文档准备仓库/配置（端口 7860）；推送到魔搭创空间需要用户的魔搭账号，未登录则交回给用户操作。
- [ ] **Step 3: 线上验收**（全部满足）：HTTPS 地址在国内网络可直接打开；无痕窗口样例回放正常；配置真实 Key 后，完整审查的 SSE 卡片**逐条**出现，而不是最后一次性出现（一次性出现说明被代理缓冲了，检查响应头与心跳）；`/eval` 正常；嵌入 iframe 和新标签页两种打开方式下，BYOK 保存提示都正确；冷启动时间记入 README。
- [ ] **Step 4:** 提交 `chore(deploy): Docker 镜像与魔搭创空间部署`。

---

### Task 22: README、核心代码讲解与简历/面试材料

**Files:**
- Modify: `README.md`、`docs/core-notes.md`
- Create: `docs/resume-and-interview.md`

**Interfaces:**
- README：一句话定位、在线体验链接、截图、架构 mermaid（复用设计文档 5.1 简化版）、隐私设计、`eval_report.md` 的对比表（嵌入真实数字）、本地运行命令、免责声明。
- `docs/resume-and-interview.md`：
  - 简历项目经历 4~5 条 STAR 要点，写两套措辞（AI 应用开发版 + 测开版）。**所有数字必须取自 `eval_report.json` 和 core-notes 冒烟记录**，不得估算或编造；没有真实用户数据就不写用户数。
  - 高频面试题 15 道及答案要点：RAG 切分与 RRF、两阶段路由省 Token、verifier 设计、实习 vs 劳动法理边界、BYOK 安全与 SSRF、SSE 代理缓冲、Eval 指标定义与消融结论、做过哪些 Badcase 迭代、为什么不用 LangChain。
- [ ] **Step 1:** 编写三份文档。 **Step 2:** 核对 README 与简历稿中的每个数字，都要能在 `eval_report.json` 或冒烟记录里找到出处，逐项列在 `resume-and-interview.md` 末尾的“数据出处”表。 **Step 3:** 提交 `docs: README、核心讲解与简历面试材料`。

> **Week 4 结束：** 交回规划模型做最终评审（附：线上地址、最终 eval 指标、未完成项）。

---

## 验证总表

| 层面 | 命令 | 通过标准 |
|---|---|---|
| 后端单测 | `cd backend; uv run pytest -q` | 全部 PASS |
| 后端静态检查 | `cd backend; uv run ruff check .` | 无错误 |
| 前端单测 | `cd frontend; npx vitest run` | 全部 PASS |
| 前端构建 | `cd frontend; npm run build` | 成功，产物在 `backend/app/static` |
| Eval（离线） | `cd backend; uv run python -m eval.run --configs baseline,v1_bm25,v2_full --fake --out <tmp>` | 生成含三组结果的报告 |
| Eval（真实） | 同上去掉 `--fake`、加 `--provider` | v2_full 法条编造率 0、规则准确率 1.0、F1 > baseline |
| 线上 | 魔搭 HTTPS 地址 | Task 21 Step 3 全部满足 |

## Re-plan if（出现以下情况先交回规划模型，不要自行变通）

- 表中前 5 部法规（民法典、合同编通则解释、劳动合同法、劳动争议解释（一）、社会保险法）任何一部拿不到官方原文；或《住房租赁条例》查证不存在、条文与设计假设（含押金条款）不符。
- 只能拿到一家厂商的 Key，或两家厂商的 Embedding 模型名/维度与计划不符（影响静态向量设计）。
- 真实冒烟时单份标准合同 Token 持续 > 25k，或完整审查耗时 > 90 s。
- 某厂商不支持 `response_format={"type":"json_object"}` 或 tools 调用，导致 `chat_json` / 追问 Agent 无法工作。
- `orchestrator.py` 无法控制在 350 行内，或 6 个核心模块合计明显超过 1,200 行。
- 魔搭创空间不支持 Docker 部署、不允许出网访问外部模型 API，或强制缓冲 SSE。
- 真实 eval 中 v2_full 的 F1 不高于 baseline，或 3 轮迭代后 clean 文档误报率仍 > 25%。
- 用户在执行中提出改变范围的新要求。
