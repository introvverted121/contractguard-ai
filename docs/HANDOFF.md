# ContractGuard AI（契盾 AI）跨会话交接文档

> 本文档生成于 **2026-12-09**，用于在新建对话会话时无缝接续 **Week 4（Task 19 ~ Task 22）** 的开发、评测与上线包装。

---

## 1. 项目定位与硬性约束

- **用户背景与目标**：和思倓，湘潭大学计算机科学与技术 2027 届本科生（广州、随时到岗），主投 **AI 应用开发**、次投 **测试开发**（冲刺 2027 年 1 月日常实习与春招）。强调自己能逐行看懂核心 AI 工程代码并讲清原理。
- **项目定位**：ContractGuard AI（契盾 AI）— 面向应届生与打工人的「租房 / 正式劳动合同 / 在校生实习协议」避坑审查 Agent。
- **独立仓库路径**：`d:\PROJECT\Antigravity\plugins exploration\contractguard-ai`
  > 注意：工作区根目录 `d:\PROJECT\Antigravity\plugins exploration` 本身不是 git 仓库，所有 `git` 命令必须在 `contractguard-ai` 下运行。
- **语言规范**：全部回复、注释、文档、工具摘要、UI 文案和提交说明一律使用**简体中文**；代码标识符使用英文。
- **安全与隐私红线**：
  - API Key 仅经 HTTP 请求头（BYOK）传入、只在单次请求内存使用，**严禁**写入磁盘、数据库、日志、SSE 事件或 Trace；**严禁**在回复或 git 中输出、暂存或提交 `backend/.env` 及任何明文 API Key。
  - 自定义 BaseURL 严格走 SSRF 防护（`app/security/ssrf.py`），显式拦截 `100.64.0.0/10`（含 `100.100.100.200`）与 `169.254.0.0/16`，公网禁止 HTTP，仅在本地 `ALLOW_INSECURE_LLM_URLS=true` 时放行本地调试地址。
  - 合同原文与上传图片完全无状态内存处理，绝不落盘。
- **架构与法理红线**：
  - 后端**禁止引入** LangChain / LlamaIndex / LangGraph 等黑盒编排框架。
  - 6 个核心模块（`splitter.py`、`retriever.py`、`rule_tools.py`、`verifier.py`、`orchestrator.py`、`eval/runner.py`）单文件 **≤ 350 行**。
  - `internship`（在校生实习）身份严格走 `check_internship_traps`，**绝不能**援引《劳动合同法》第 19/20 条试用期规定。
  - 官方法条禁止凭记忆编造，所有知识库条目均来自官方来源（`backend/knowledge/sources/*.md`）。
- **固定免责声明文案**（页面底部 & 导出报告首行必须保持一致）：
  > 本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。

---

## 2. 权威文档索引（新会话优先按需读取）

- **设计文档**：[docs/superpowers/specs/2026-12-09-contractguard-ai-design.md](superpowers/specs/2026-12-09-contractguard-ai-design.md)
- **实施计划**：[docs/superpowers/plans/2026-12-09-contractguard-ai.md](superpowers/plans/2026-12-09-contractguard-ai.md)（Week 4 Task 19~22 位于第 **884~995 行**）
- **核心模块讲解与冒烟实录**：[docs/core-notes.md](core-notes.md)

---

## 3. 当前进度与验证基线（Week 1 ~ Week 3 / Task 1 ~ 18 已全部完成）

### Git 提交进展（最新 `2c3e41f`）
- **Week 1（Task 1 ~ 6）**：
  - `5282e45` 初始化仓库与后端骨架
  - `90ba7c0` / `4683e20` 9 部官方法规共 **87 条**原文、`traps.yaml` 32 条、`required_clauses.yaml` 13 项、`jieba_userdict.txt` 76 词及 `knowledge/build/chunks.json`
  - `5354a9b` `retriever.py`（**229 行**）法条级混合检索与单 Key 降级
  - `83bf0a9` / `b510084` `rule_tools.py`（**282 行**）三域确定性法规规则工具
  - `8d9f4f7` `splitter.py`（**186 行**）结构感知条款切分与偏移映射（无编号纯段落切分阈值调整为 50 字）
  - `6eaeec7` 预计算硅基流动 `BAAI/bge-m3` 静态法条向量 `embeddings_siliconflow_bge-m3.npz`（`220.92 KB`，`(87, 1024)`）；阿里云百炼 `text-embedding-v3` 向量因暂无百炼 Key 暂未生成
- **Week 2（Task 7 ~ 12）**：
  - `533420c` `models.py`、`ssrf.py`、`deps.py`、`llm.py` 数据契约、SSRF 防护、BYOK 解析与网关
  - `d038a4e` `verifier.py`（**200 行**）法条引用与原文忠实度校验器
  - `63132e2` `orchestrator.py`（**324 行**）两阶段粗筛 + 并发精审状态机与 `prompts.py`
  - `0887b6e` `routes_audit.py` + `routes_misc.py` 审查 SSE、按需话术与 BYOK 连通测试
  - `5963f38` `followup_agent.py`（**196 行**）单条款多轮追问 Agent（`POST /api/v1/followup`）
  - `b89f1f7` `vision.py`（**21 行**）+ `routes_parse.py` 扫描件/拍照视觉解析（`POST /api/v1/parse/vision`）
  - `4ef1181` 补齐视觉解析与追问真实冒烟记录至 `docs/core-notes.md`
- **Week 3（Task 13 ~ 18）**：
  - `54c33c1` 前端骨架、`types/events.ts`、`auditReducer.ts` 及后端 `main.py` 静态托管与 SPA 回退
  - `30b5b3b` 浏览器本地解析（`pdfjs-dist`/`mammoth`/图像压缩）与 PII 脱敏（含 Luhn 与身份证优先规则）
  - `92cc75c` BYOK 存储降级（`createByokStore`）、API 客户端与厂商预设（硅基流动视觉预设更新为实测可用的 `Qwen/Qwen3-VL-32B-Instruct`）
  - `abd654b` 分屏审查工作台 UI（原生 `<dialog>` + `<details>`、`ContractView` 双向定位闪烁、`RiskCard`、`TracePanel`、Markdown 报告导出）
  - `cef96b4` 单条款追问抽屉 `FollowUpDrawer.tsx`
  - `2c3e41f` `backend/eval/schema.py`、4 份标注用例、`backend/scripts/record_sample.py`、前端 `replayer.ts` / `SampleGallery.tsx` 及真实录制好的 `frontend/public/samples/*.json`

### 当前验证基线
- **后端测试**：`cd backend; uv run pytest -q` → **90 passed**
- **后端检查**：`cd backend; uv run ruff check .` → **All checks passed!**
- **前端测试**：`cd frontend; npx.cmd vitest run` → **24 passed（8 个测试文件）**
- **前端构建**：`cd frontend; npm run build` → `tsc --noEmit && vite build` 通过，产物输出到 `backend/app/static/`

---

## 4. 真实云端冒烟与 4 份录制样例实测数据（全量可溯源）

全部真实调用均基于 **硅基流动（SiliconFlow）**：
- **Task 10 SSE 全链路审查**（`Qwen/Qwen2.5-72B-Instruct` + `BAAI/bge-m3`）：`rental_smoke.json`，`retrieval_mode="hybrid"`，7/7 条深审 `verified=True`（`c009` 实际触发 1 次自愈重试并校验通过，编造率 `0%`），消耗 **`11,232` Tokens**（`prompt=7,755` / `completion=3,477`），端到端耗时 **`39,825 ms`**。
- **Task 12 视觉解析**（`Qwen/Qwen3-VL-32B-Instruct`）：测试合同截图 `960x420` PNG，消耗 **`623` Tokens**（`512/111`），耗时 **`3,667 ms`**，**100% 逐字准确还原**。
- **Task 11 单条款追问**（`Qwen/Qwen2.5-72B-Instruct`）：真实触发 1 次 `search_legal_kb` 工具调用并流式回答 `453` 字，准确援引《住房租赁条例》第 10 条与《民法典》第 585 条，消耗 **`2,145` Tokens**（`1,625/520`），耗时 **`27,006 ms`**。
- **Task 18 离线样例真实录制统计**：
  - `rental_trap_01`（`rental`）：high=5, medium=1, low=0, safe=9；`10,139` Tokens，`35,044 ms`；6/6 `citation_verified=True`
  - `labor_trap_01`（`labor`）：high=5, medium=1, low=0, safe=5；`10,892` Tokens，`38,911 ms`；6/6 `citation_verified=True`
  - `internship_trap_01`（`internship`）：high=2, medium=2, low=0, safe=4；`7,418` Tokens，`29,139 ms`；4/4 `citation_verified=True`，**零误套《劳动合同法》第 19/20 条**
  - `clean_rental_01`（`rental`）：`overall=low`，high=0, medium=0, low=0, safe=9；`1,036` Tokens，`8,881 ms`（**误报率 0%**）

---

## 5. 本机环境、已知坑点与待优化清单

1. **Shell 与运行时**：Windows 11 + **Windows PowerShell 5.1**（命令间用 `;` 并检查 `$LASTEXITCODE`，禁止 `&&`/`||`）；Node v24.20.0 / npm 11.19.0；`uv` 管理 Python 3.12.15 虚拟环境；**本机未安装 Docker**。
2. **可用 Key 情况**：`backend/.env` 中已配置有可用余额的 `SILICONFLOW_API_KEY`（Week 4 Eval 跑批直接使用 `--provider siliconflow`，Chat 用 `Qwen/Qwen2.5-72B-Instruct`，Embed 用 `BAAI/bge-m3`）；`DASHSCOPE_API_KEY` 为空。
3. **测试文件噪声提醒**：运行 `pytest` 时，`tests/test_orchestrator.py::test_write_contract_fixture` 会重写 `backend/tests/fixtures/sample_events.json` 中的动态 `request_id` 与 `latency_ms`，提交前记得检查并用 `git checkout -- backend/tests/fixtures/sample_events.json` 还原无关改动。
4. **已定位的 Badcase #1（留作 Task 19 迭代素材）**：
   - 录制 `labor_trap_01` 时发现第 6 条（`c006`：「入职业务培训提前离职须支付违约金 20000 元」）被 Stage 1 漏标了 `worker_penalty_clause` 且未进入高危检出，也未触发 `worker_penalty_forbidden` 规则。
   - **Task 19 在做 Badcase 迭代调优修复后**，别忘了用 `record_sample.py` 顺便重新录制并刷新 `frontend/public/samples/labor_trap_01.json`。
5. **浏览器 UI 预览观察到的体验微调（可在 Task 20 顺手改）**：
   - `frontend/src/pages/WorkspacePage.tsx` 分屏左侧 `ContractView` 容器可加上 `lg:sticky lg:top-20 self-start`，防止长报告向下滚动时左侧原文滚出视口顶部。

---

## 6. 剩余工作路线（Week 4：Task 19 ~ Task 22）

详见 `docs/superpowers/plans/2026-12-09-contractguard-ai.md` 第 884~995 行：
1. **Task 19（Eval 数据集、评测引擎与三组消融）**：
   - 补齐 `backend/eval/datasets/cases/*.json` 至 **27 份**（`rental_traps` 8、`labor_traps` 7、`internship_traps` 4、`adversarial_traps` 4、`clean_negatives` 4），确保全部 `anchor` 在 `split_clauses` 下唯一可映射；
   - 实现 `eval/metrics.py`、`eval/baselines.py`、`eval/runner.py`（≤ 350 行）、`eval/run.py` 与测试 `tests/test_eval_metrics.py`、`tests/test_eval_runner.py`；
   - 运行 `--fake` 离线全通验证 → 使用 `--provider siliconflow` 执行真实三组消融评测（`baseline,v1_bm25,v2_full`）→ 最多 3 轮 Badcase 迭代并重新跑批发布至 `frontend/public/eval/eval_report.json` 与 `backend/eval/reports/eval_report.md`（若修复了上述 `labor_trap_01` 漏报，重录对应样例）。
2. **Task 20（`/eval` 评测基准展示页）**：
   - 实现 `frontend/src/pages/EvalPage.tsx`、`src/components/MetricBars.tsx` 与 `EvalPage.test.tsx`（含 404 空状态提示）；顺手加上左侧原文 `lg:sticky lg:top-20` 优化。
3. **Task 21（Docker 镜像与魔搭创空间上线准备）**：
   - 编写多阶段 `Dockerfile`、`.dockerignore`，在 `backend/app/main.py` 中增加 `jieba` 启动预热；
   - 本地生产静态模式验证（`/` 与 `/eval` 刷新及真实接口），并查证魔搭创空间 Docker 部署最新配置（用户无 Docker 本机打包，引导用户推送到魔搭创空间或线上验收）。
4. **Task 22（README、核心代码讲解与简历/面试材料）**：
   - 编写根级 `README.md`、补齐 `docs/core-notes.md`「`eval/runner.py`」节、创建 `docs/resume-and-interview.md`（AI 应用开发版 + 测开版 STAR 简历要点、15 道高频面试题与文末“数据出处”核对表，100% 数字取自真实 `eval_report.json` 与冒烟记录）。

---

## 7. 本地生产形态预览命令

```powershell
cd "d:\PROJECT\Antigravity\plugins exploration\contractguard-ai\backend"
uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 7860
```
访问 `http://127.0.0.1:7860/` 即可零成本离线演示 4 份经典样例或填入 BYOK Key 实时审查。
