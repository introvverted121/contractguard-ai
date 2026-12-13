# ContractGuard AI（契盾 AI）页面包装升级、流式防缓冲、自动模型识别与合同修订对比实施计划

> **工作仓库路径**：`d:\PROJECT\Antigravity\Works\contractguard-ai`（注意：当前工作区是 `plugins exploration`，**所有文件修改、命令与 `git` 操作必须在 `d:\PROJECT\Antigravity\Works\contractguard-ai` 下执行**）。
> **Shell 规范**：Windows PowerShell 5.1，多命令用 `;` 分隔并检查 `$LASTEXITCODE`，禁止 `&&`/`||`。
> **语言规范**：全部回复、文档、UI 文案、代码注释与 commit 说明使用**简体中文**；代码标识符使用英文。
> **设计规格**：[2026-12-13-ui-packaging-and-compare-design.md](../specs/2026-12-13-ui-packaging-and-compare-design.md)

---

## 全局约束与红线（任何任务均须严守）
1. **后端零黑盒框架与行数红线**：禁止引入 LangChain/LlamaIndex/LangGraph；原有 6 大核心模块（`splitter.py`、`retriever.py`、`rule_tools.py`、`verifier.py`、`orchestrator.py`、`eval/runner.py`）**原则上不改动并严格 ≤ 350 行**；新增 `backend/app/core/comparator.py` 同样必须 **≤ 350 行**。
2. **安全与隐私零妥协**：
   - API Key 仅在单次请求/单次 WS 会话内存中使用，**严禁**出现在 URL query string、磁盘、数据库、日志、SSE/WS 事件、Trace 或录制 JSON 中；严禁输出、暂存或提交 `backend/.env`；
   - 所有对外模型端点（含新 `/byok/models` 与 WS 首帧鉴权）强制走 `app/security/ssrf.py::validate_base_url`；
   - 合同原文与对比文本无状态零留存，发往任何 LLM 前必须先过本地 PII 脱敏。
3. **法理与免责声明红线**：
   - `internship` 身份在审查与对比复审中均严禁援引《劳动合同法》第 19/20 条；官方法条仅来自 `backend/knowledge/sources/*.md`；
   - 固定免责声明文案一字不改地保留在所有页面底部、`.md` 导出首行、待谈清单与 `@media print` 报告中：`本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。`
4. **轻量零重依赖原则**：后端零新增包（`uvicorn[standard]` 已在 `pyproject.toml` 中，原生支持 WebSocket）；前端零新增图标/图表/Diff/PDF 第三方大依赖。
5. **Pitfall 提醒**：每次跑完 `uv run pytest -q` 后，`tests/test_orchestrator.py::test_write_contract_fixture` 会改动 `backend/tests/fixtures/sample_events.json` 动态字段，每次 `git commit` 前须执行 `git checkout -- backend/tests/fixtures/sample_events.json` 还原。

---

## 审查重点（Review Focus — 必须有单测钉死的 5 大高危边界）
1. **跨条款暗改规则归因**：V2 仅改合同期限（3 年→1 年）而试用期（6 个月）未改动时，`comparator.py` 必须经 `finding.inputs` → `facts.fact_sources` 将 `probation_too_long` 绑定至修改期限的 `change_id` 并阻止 Verifier 降级为 `risk_resolved`/`neutral`。
2. **双文档 PII 占位符编号防漂移**：V2 前部新增一个手机号，后部未变动条款含原手机号时，`redactPair(v1, v2)` 必须让相同原手机号在两版映射为完全相同的 `[手机号_N]`，确保未变动条款 0 假 Diff。
3. **WS 降级防重复扣费**：`streamAudit` / `streamCompareAudit` / `streamFollowup` 仅允许在 WS 握手或收到首个业务事件**之前**静默降级加固 SSE；一旦已收到业务事件或服务端显式应用错误（401/400/429），严禁降级/重连。
4. **`/byok/models` SSRF 与不支持端点的优雅降级**：私网 IP / `100.100.100.200` / 公网 `http://` 必返 `400 unsafe_base_url`；上游返回 404/405（不支持 `/models`）返回 `200 { supported: false, ... }` 而不报错阻断配置。
5. **孤立组件测试兼容与打印免责声明**：`EvalPage` 在无 `<ByokProvider>` 包裹的独立测试中正常渲染不报错；`exportNegotiationChecklist` 与对比报告导出首行/尾行严格包含 `DISCLAIMER_TEXT`。

---

## 实施步骤

- [ ] **任务 0：落盘设计规格与实施计划文档**
  - 文件：`docs/superpowers/specs/2026-12-13-ui-packaging-and-compare-design.md`、`docs/superpowers/plans/2026-12-13-ui-packaging-and-compare.md`
  - Commit：`docs: 新增页面包装、防缓冲流式、自动模型发现与合同对比设计及计划文档`

- [ ] **任务 1：后端 BYOK 自动模型发现接口（`POST /api/v1/byok/models`）**
  - 修改：`backend/app/api/deps.py`、`backend/app/api/routes_misc.py`
  - 测试：`backend/tests/test_byok_models.py`
  - 验证：`uv run pytest tests/test_byok_models.py tests/test_deps.py tests/test_ssrf.py -v; uv run ruff check .`
  - Commit：`feat(api): 新增 /api/v1/byok/models 自动模型列表拉取与智能分类接口`

- [ ] **任务 2：后端合同修订防暗坑增量引擎（`comparator.py` + `routes_compare.py`）**
  - 修改：`backend/app/models.py`、`backend/app/core/prompts.py`、`backend/app/main.py`
  - 创建：`backend/app/core/comparator.py`（≤ 350 行）、`backend/app/api/routes_compare.py`
  - 测试：`backend/tests/test_comparator.py`
  - 验证：`uv run pytest tests/test_comparator.py -v; uv run ruff check .`
  - Commit：`feat(backend): 新增合同修订防暗坑增量复审引擎 comparator 与 /api/v1/compare/audit 接口`

- [ ] **任务 3：抗魔搭反代缓冲双通道流式传输（WebSocket 主推 + SSE 防缓冲加固）**
  - 修改：`backend/app/api/routes_audit.py`、`backend/app/api/routes_compare.py`、`backend/app/main.py`
  - 创建：`backend/app/api/routes_ws.py`
  - 测试：`backend/tests/test_ws_streaming.py`
  - 验证：`uv run pytest -q; uv run ruff check .`
  - Commit：`feat(streaming): 新增无状态 WebSocket 零缓冲主推通道并加固 SSE 防代理缓冲`

- [ ] **任务 4：录制 1 组真实 0-Key「租房 V1 vs V2 修订防暗坑」对比演示样例**
  - 创建：`backend/scripts/record_compare_sample.py`、`frontend/public/samples/compare_rental_v1_v2.json`
  - 验证：4 条变更覆盖 `risk_resolved` / `risk_persists` / `new_trap` 且含 `api_key not in raw_json` 断言
  - Commit：`feat(samples): 真实录制租房合同 V1 vs V2 修订防暗坑 0-Key 对比演示样例`

- [ ] **任务 5：前端核心底座——双文档共享 PII 脱敏、条款/字符级 Diff 引擎、WS+SSE 客户端与主流厂商配置**
  - 修改：`frontend/vite.config.ts`、`frontend/src/types/events.ts`、`frontend/src/config/providers.ts`、`frontend/src/lib/pii/redact.ts`、`frontend/src/lib/api/client.ts`、`frontend/src/lib/report/exportMarkdown.ts`
  - 创建：`frontend/src/lib/compare/diff.ts`、`frontend/src/lib/replay/compareReplayer.ts`
  - 测试：`redact.test.ts`、`diff.test.ts`、`client.test.ts`、`exportMarkdown.test.ts`
  - 验证：`npx.cmd vitest run`
  - Commit：`feat(web-core): 新增双文档共享脱敏、本地条款 Diff、WS+SSE 双保险传输与 12 厂商配置`

- [ ] **任务 6：全站现代法务科技风设计系统、`AppShell`、全局 `ByokContext` 与自动模型发现 `ByokDrawer`**
  - 创建：`frontend/public/favicon.svg`、`frontend/src/components/Icons.tsx`、`frontend/src/state/ByokContext.tsx`、`frontend/src/components/AppShell.tsx`
  - 修改：`frontend/index.html`、`frontend/src/index.css`、`frontend/src/components/ByokDrawer.tsx`、`frontend/src/App.tsx`
  - 测试：`frontend/src/components/ByokDrawer.test.tsx`
  - 验证：`npx.cmd vitest run`
  - Commit：`feat(ui): 建立现代法务科技风 AppShell、全局 BYOK 状态与自动识别模型选择器`

- [ ] **任务 7：首页紧凑 Hero 包装、审查工作台 4 阶段进度条、移动端双 Tab、打印/清单导出与 `/eval` 升级**
  - 创建：`frontend/src/components/HeroBanner.tsx`、`frontend/src/components/AuditProgressBar.tsx`
  - 修改：`SampleGallery.tsx`、`InputPanel.tsx`、`RedactionReview.tsx`、`SummaryBar.tsx`、`ResultPanel.tsx`、`RiskCard.tsx`、`ContractView.tsx`、`TracePanel.tsx`、`FollowUpDrawer.tsx`、`WorkspacePage.tsx`、`EvalPage.tsx`、`MetricBars.tsx`
  - 验证：`npx.cmd vitest run; npm run build`
  - Commit：`feat(web): 升级首页 Hero、工作台实时进度条、移动端双 Tab、打印报告与 /eval 看板`

- [ ] **任务 8：合同修订防暗坑对比页（`/compare`）完整交互与 0-Key 回放**
  - 创建：`frontend/src/state/compareReducer.ts`、`frontend/src/components/CompareDiffView.tsx`、`frontend/src/pages/ComparePage.tsx`
  - 测试：`frontend/src/pages/ComparePage.test.tsx`
  - 验证：`npx.cmd vitest run; npm run build`
  - Commit：`feat(compare): 实现 /compare 合同修订防暗坑对比页与 0-Key 流式回放`

- [ ] **任务 9：全量回归验证、本地生产形态实测与文档同步**
  - 修改：`README.md`、`docs/HANDOFF.md`
  - 验证：后端单测 + ruff + eval fake 回归 + 模块行数校验 + 前端单测 + build + 7860 生产进程实测
  - Commit：`docs: 同步 README 与 HANDOFF 交接文档并完成全量回归验收`
