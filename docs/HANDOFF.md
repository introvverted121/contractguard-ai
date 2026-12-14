# ContractGuard AI（契盾 AI）跨会话交接文档

> 本文档更新于 **2026-12-14**，用于新建会话时快速接续 **ContractGuard AI（契盾 AI）** 的简历/模拟面试或后续功能迭代。**Week 1 ~ Week 4（Task 1 ~ Task 22）及 2026-12-13 全量升级已推送至魔搭创空间（`eeab31a`）并通过线上 0-Key 与真实 Key 验收；GitHub 公开仓库 `https://github.com/introvverted121/contractguard-ai` 已建仓推送，首次 GitHub Actions CI（`Run #49255564731`）三阶段流水线一次全绿通过。**

---

## 1. 项目定位、线上地址与硬性约束

- **用户背景与求职目标**：和思倓，湘潭大学计算机科学与技术 2027 届本科生（广州、随时到岗），主投 **AI 应用开发**、次投 **测试开发**（冲刺 2027 年 1 月日常实习与春招），强调能逐行讲清核心工程代码与取舍原理。
- **项目定位**：ContractGuard AI（契盾 AI）—— 面向应届生与打工人的「租房合同 / 正式劳动合同 / 在校生实习协议」签约前避坑审查与修订防暗坑核验 Agent。
- **GitHub 开源仓库与 CI**：
  - 仓库主页：`https://github.com/introvverted121/contractguard-ai`（已配置 10 个主题标签与实时 CI 徽章）
  - Actions CI：`https://github.com/introvverted121/contractguard-ai/actions`（首次流水线 `Run #49255564731` 三阶段全绿）
- **魔搭创空间线上地址**：
  - 创空间主页：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI`（状态：**运行中**，国内免登录 HTTPS 直连）
  - 全屏模式：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI?mode=full`
  - `/compare` 修订防暗坑对比页：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI?mode=full&app_path=%2Fcompare`（已上线运行中）
  - `/eval` 评测基准：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI?mode=full&app_path=%2Feval`
  - 应用运行子帧域：`https://introverted-contractguardai.ms.show`（仅作了解；魔搭直接访问会跳转回 `?mode=full` 嵌入页）
- **独立仓库路径**：`d:\PROJECT\Antigravity\Works\contractguard-ai`
  > 注意：上级工作区根目录 `d:\PROJECT\Antigravity\Works` 本身不是 git 仓库，所有 `git` 命令必须在 `contractguard-ai` 下运行。
- **语言规范**：全部回复、注释、文档、工具摘要、UI 文案和提交说明一律使用**简体中文**；代码标识符使用英文。
- **安全与隐私红线**：
  - API Key 仅经 HTTP 请求头（BYOK）或 WebSocket 首帧 JSON 传入并在单次请求内存中使用，**严禁**放进 URL query string、写入磁盘、数据库、日志、SSE/WS 事件或 Trace；**严禁**在回复或 git 中输出、暂存或提交 `backend/.env` 及任何明文 API Key / 魔搭访问令牌。
  - 自定义 `BaseURL`（含 `/api/v1/byok/models` 与 WS 首帧鉴权）严格走 SSRF 防护（`app/security/ssrf.py`），显式拦截 `100.64.0.0/10`（含 `100.100.100.200`）与 `169.254.0.0/16`，公网禁止 HTTP，仅本地 `ALLOW_INSECURE_LLM_URLS=true` 放行本地调试地址。
  - 合同原文、对比双版文本与上传图片完全无状态内存处理，绝不落盘；前端对比双文档先过本地共享映射 PII 脱敏再发网。
- **架构与法理红线**：
  - 后端**禁止引入** LangChain / LlamaIndex / LangGraph 等黑盒编排框架。
  - 7 个核心 Python 模块（原 6 个 `splitter.py`、`retriever.py`、`rule_tools.py`、`verifier.py`、`orchestrator.py`、`eval/runner.py` + 新增对比引擎 `comparator.py` 310 行）单文件均 **≤ 350 行**。
  - `internship`（在校生实习）身份在审查与对比复审中均严格走 `check_internship_traps`，**绝不能**援引《劳动合同法》第 19/20 条试用期规定。
  - 官方法条均来自 `backend/knowledge/sources/*.md`，禁止凭记忆编造。
- **固定免责声明文案**（页面底部、`.md` 导出首行、待谈清单与 `@media print` 报告必须一字不差保留）：
  > 本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。

---

## 2. 权威文档索引（新会话优先按需读取）

- **项目门面与部署指南**：[README.md](../README.md)
- **2026-12-13 页面包装 / 流式防缓冲 / 自动模型发现 / `/compare` 规格与计划**：
  - [2026-12-13-ui-packaging-and-compare-design.md](superpowers/specs/2026-12-13-ui-packaging-and-compare-design.md)
  - [2026-12-13-ui-packaging-and-compare.md](superpowers/plans/2026-12-13-ui-packaging-and-compare.md)
- **简历 STAR 与 15 道面试攻防（含数据出处核对表）**：[docs/resume-and-interview.md](resume-and-interview.md)
  > ⚠️ 备注：`resume-and-interview.md` 与 `core-notes.md` 撰写于 Week 4 基线期，**尚未同步 2026-12-13/14 新增的 WebSocket+SSE 防缓冲双通道、12 厂商自动模型发现、V1/V2 增量对比引擎（`comparator.py`）、GitHub Actions 三阶段 CI 与容器冒烟门禁亮点**，下一会话如需做模拟面试或简历打磨，建议先同步补充。
- **核心模块讲解与冒烟/线上实录**：[docs/core-notes.md](core-notes.md)
- **自动化评测报告**：[backend/eval/reports/eval_report.md](../backend/eval/reports/eval_report.md) / [eval_report.json](../backend/eval/reports/eval_report.json)
- **初版设计文档与实施计划**：[2026-12-09-contractguard-ai-design.md](superpowers/specs/2026-12-09-contractguard-ai-design.md) / [2026-12-09-contractguard-ai.md](superpowers/plans/2026-12-09-contractguard-ai.md)

---

## 3. 全量完成进度与最新验证基线

### Week 4 Git 提交进展（紧接 Week 1~3 基线 `91cde3f` 至 `972b640`，均已推魔搭）
- `6daba56` `fix(eval): 修正 labor_trap_01 期望规则 ID 笔误（illegal_worker_penalty）`
- `d232db1` `feat(eval): 黄金/对抗评测集与三组消融`（27 份数据集、`eval/{metrics,baselines,runner,run}.py`、4 轮 Badcase 迭代、发布 `eval_report.json` 并重录 `labor_trap_01.json`）
- `4025db6` `feat(web): 评测基准展示页`（`EvalPage.tsx`、`MetricBars.tsx`、`EvalPage.test.tsx`）
- `2e4a37b` `chore(deploy): Docker 镜像与魔搭创空间部署`（`Dockerfile`、`.dockerignore`、`main.py` 启动 `jieba` 预热）
- `481539b` `docs: README、核心讲解与简历面试材料`
- `e9e9c5c` `Merge remote-tracking branch 'modelscope/master'`
- `bce279b` `fix(deploy): 前端生产构建排除测试夹具依赖并直接调用虚拟环境 uvicorn`
- `972b640` `docs: 回填魔搭创空间公网地址与线上验收实录`

### 2026-12-13 页面包装、流式防缓冲、自动模型发现与 `/compare` 升级提交（已推送至 `modelscope` 与 `origin` 并在线上运行）
- `0802df2` `docs: 新增页面包装、防缓冲流式、自动模型发现与合同对比设计及计划文档`
- `3a274ba` `feat(api): 新增 /api/v1/byok/models 自动模型列表拉取与智能分类接口`
- `8e1c3e1` `feat(backend): 新增合同修订防暗坑增量复审引擎 comparator 与 /api/v1/compare/audit 接口`（`comparator.py` 311 行，跨条款 `fact_sources` 归因 + Verifier 防洗白）
- `e8dbc1d` `feat(streaming): 新增无状态 WebSocket 零缓冲主推通道并加固 SSE 防代理缓冲`（`/api/v1/ws/{audit,compare/audit,followup}` + SSE `no-transform`/4KB padding）
- `b00705a` `feat(samples): 真实录制租房合同 V1 vs V2 修订防暗坑 0-Key 对比演示样例`（同步修补 `routes_ws.py` 断开监听 + `compare_rental_v1_v2.json`）
- `35b304b` `feat(web-core): 新增双文档共享脱敏、本地条款 Diff、WS+SSE 双保险传输与 12 厂商配置`（`redactPair`、12 家主流厂商预设、百炼诚实降级说明）
- `dfc544d` `feat(ui): 建立现代法务科技风 AppShell、全局 BYOK 状态与自动识别模型选择器`
- `a1f8ad9` `feat(web): 升级首页 Hero、工作台实时进度条、移动端双 Tab、打印报告与 /eval 看板`
- `89f7ae4` `feat(compare): 实现 /compare 合同修订防暗坑对比页与 0-Key 流式回放`
- `58051d7` `docs: 同步 README 与 HANDOFF 交接文档并完成全量回归验收`
- `eeab31a` `docs: 完善 2026-12-13 跨会话交接文档与新会话开场白模板`

### 2026-12-14 GitHub 开源仓库整理与 Actions CI 提交（已推送至 `origin`，领先 `modelscope` 纯文档/CI 提交）
- `61b987b` `chore(opensource): 新增 MIT 协议、GitHub Actions CI 门禁与 PR/Issue 模板`
- `8707f62` `docs: 补充四张功能预览截图并升级 README 架构图与交接文档`
- `35573b9` `docs: 绑定 GitHub 仓库地址与 Actions CI 实时状态徽章`

### 最新本地与 GitHub Actions CI 验证基线（2026-12-14）
- **后端单测**：`cd backend; uv run pytest -q` → **112 passed**
- **后端检查**：`cd backend; uv run ruff check .` → **All checks passed!**
- **Eval 离线回归**：`cd backend; uv run python -m eval.run --configs baseline,v1_bm25,v2_full --fake ...` → **三组 27 份全通**（`v2_full` 零编造 `0.0`、Schema 合规 `1.0`、`F1=0.5544`、`rule_acc=0.6863`）
- **前端单测**：`cd frontend; npx.cmd vitest run` → **13 个测试文件 40 passed**
- **前端构建**：`cd frontend; npm run build` → `tsc -p tsconfig.build.json --noEmit && vite build` 通过，产物输出到 `backend/app/static/`
- **GitHub Actions CI 首次线上全绿（[`Run #49255564731`](https://github.com/introvverted121/contractguard-ai/actions/runs/49255564731)）**：
  - `Backend (Lint · Test · 350-Line Gate · Eval)`：**`success`**（21s，含 7 核心模块 `<= 350` 行门禁与离线 Eval 门禁）
  - `Frontend (Vitest · TypeScript · Vite Build)`：**`success`**（23s，含构建产物完整性校验）
  - `Docker Build & Health Smoke`：**`success`**（1m21s，Linux Runner 构建多阶段生产镜像并启动容器校验 `/api/v1/health` `kb_chunks=87`、`/compare`、`/eval` HTTP `200`）
- **本地生产形态实测（`127.0.0.1:7860`）**：`/`、`/compare`、`/eval`、`/api/v1/health` 均 HTTP `200`；真实 `SILICONFLOW_API_KEY` 实测 `POST /api/v1/byok/models` 返回 `supported=True, chat=67, vision=6, embed=8, indexed=['BAAI/bge-m3']`；浏览器桌面（`1280×800`）与移动（`390×844`）视口实测全通，并已截取 4 张高清预览图保存至 `docs/assets/`。

### 6 大原核心模块 + 新增对比引擎行数统计（全部 ≤ 350 行，已纳入 CI 门禁）

| 模块路径 | 职责摘要 | 实际行数 |
|---|---|---:|
| `backend/app/core/splitter.py` | 四级中文条款切分与绝对偏移不变式 | 187 |
| `backend/app/core/retriever.py` | 法条级 BM25 + 静态向量 + 陷阱图谱 RRF 融合与单 Key 降级 | 229 |
| `backend/app/core/rule_tools.py` | 租房 / 正式劳动 / 在校实习三域确定性法规规则引擎 | 298 |
| `backend/app/core/verifier.py` | 法条白名单、原文子串偏移与规则冲突三重校验及定向重试 | 200 |
| `backend/app/core/orchestrator.py` | 两阶段粗筛 + 并发精审状态机与单条故障隔离 SSE/WS 推送 | 328 |
| `backend/app/core/comparator.py` | V1 vs V2 增量防暗坑复审、跨条款 `fact_sources` 归因与防洗白 | 311 |
| `backend/eval/runner.py` | 三组消融评测编排、逐用例指标采集与 `.raw.jsonl` 归因导出 | 245 |
| **合计** | **7 个核心 Python 模块** | **1,798** |

---

## 4. 真实评测消融与冒烟/线上实测数据汇总（全量可溯源）

### 4.1 27 份数据集三组消融定稿指标（硅基流动 `Qwen/Qwen2.5-72B-Instruct` + `BAAI/bge-m3`）
数据集构成：`rental_traps` 8、`labor_traps` 7、`internship_traps` 4、`adversarial_traps` 4、`clean_negatives` 4。

| 配置 | Precision | Recall | F1 | 负样本条款误报率 | 负样本整篇误报率 | 原始编造率 | 最终编造率 | 原文忠实度 | 规则准确率 | Schema 合规率 | 平均 Token | 平均耗时 (ms) | 单份成本 (￥) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `baseline` | 0.9455 | 0.7761 | **0.8525** | 0.0588 | 0.2500 | 0.6237 | **0.6237** | 0.9855 | 0.1569 | 1.0000 | 607.4 | 9725.4 | 0.0025 |
| `v1_bm25` | 1.0000 | 0.8955 | **0.9449** | 0.0000 | 0.0000 | 0.0198 | **0.0198** | 1.0000 | 0.1569 | 1.0000 | 4505.4 | 28370.1 | 0.0186 |
| `v2_full` | **1.0000** | **1.0000** | **1.0000** | **0.0000** | **0.0000** | 0.0377 | **0.0000** | **1.0000** | **1.0000** | **1.0000** | 4883.3 | 27867.8 | 0.0202 |

- **迭代轨迹（4 轮）**：Round 0 (`F1=0.9474`, `rule_acc=0.9400`) → Round 1 修复 `rule_tools.py` 跨条款竞业误屏蔽与正常期限条款误锚定 (`P=1.0000`, `F1=0.9458`) → Round 2 优化 `prompts.py` `training_cost` 口径与三域粗筛 (`R=0.9701`, `F1=0.9848`, `rule_acc=0.9608`) → Round 3/3b 精细化押金没收/必填 `fact_sources`/`injury_exemption` 口径 (**`F1=1.0000`**, **`rule_acc=1.0000`**)。全部 4 份实习协议 + `adversarial_04` 对《劳动合同法》19/20 条误援引数为 **0**。

### 4.2 真实录制样例、单能力冒烟与本地/线上实测
- **4 份审查离线样例**：`rental_trap_01`（`10,139` Tokens / `35,044 ms` / 6/6 校验通过）、`labor_trap_01`（`high=5, medium=1, safe=5` / `c006` 检出 `illegal_worker_penalty` / `9,313` Tokens / `35,149 ms` / 6/6 校验通过）、`internship_trap_01`（`7,418` Tokens / `29,139 ms` / 4/4 校验通过）、`clean_rental_01`（`1,036` Tokens / `8,881 ms` / 0 误报）。
- **1 份修订对比离线样例（`compare_rental_v1_v2`）**：硅基流动 `Qwen/Qwen2.5-72B-Instruct` + `BAAI/bge-m3` 真实录制；4 条变更命中 `chg_c006` (`risk_resolved`, `safe`)、`chg_c007` (`risk_persists`, `medium`)、`chg_c008` & `chg_c015` (`new_trap`, `high`)，**4/4 通过法条校验**，跳过 12 条未改动条款（`estimated_saved_pct = 75%`）。
- **自动模型发现（`POST /api/v1/byok/models`）**：本机 `127.0.0.1:7860` 用真实 `SILICONFLOW_API_KEY` 实测返回 `supported=True`，自动分类 `chat=67`、`vision=6`、`embed=8`、`indexed=['BAAI/bge-m3']`。
- **视觉解析（`Qwen/Qwen3-VL-32B-Instruct`）**：`623` Tokens，`3,667 ms`，100% 逐字还原。
- **单条款追问（`Qwen/Qwen2.5-72B-Instruct`）**：触发 1 次 `search_legal_kb`，流式 `453` 字，`2,145` Tokens，`27,006 ms`。
- **魔搭创空间线上验收（2026-12-13 `eeab31a` 上线实测）**：
  - **0-Key 公开项**：首页 4+1 样例回放（`35.0s / 10,139 Tokens`）及「导入改后 V2 核验 →」带入 704 字 V1 跳 `/compare` 正常；`?mode=full&app_path=%2Fcompare` 直达 HTTP `200`，0-Key 对比演示展示 32 `<del>` / 42 `<ins>` Diff、`2 暗改新坑 / 1 风险残留 / 1 风险化解`、跳过 12 条约省 75% 开销、4/4 通过校验；`?mode=full&app_path=%2Feval` 直达 HTTP `200`，三组消融与 Round 0~4 轨迹正常；应用 iframe 内 Console 报错 **0 条**。（备注：魔搭 `?mode=full` 外层壳窄屏时锁定 iframe 宽为 `1280px`，故窄屏双 Tab 断点在独立标签页/本地 `127.0.0.1:7860` 下生效。）
  - **真实 Key（DeepSeek 官方）**：BYOK 抽屉点击 `读取可用模型` 自动展示 `已识别 2 个对话模型`（`deepseek-flash`、`deepseek-v4-pro` 实测可用 + 2 推荐）并显示 `自动降级增强 BM25`；提交 4 条测试租房合同（`deepseek-flash · bm25_enhanced_fallback`）实时流式观测：`T+1.4s`（26%）→ `T+10.4s`（40%）→ `T+14.2s`（56% 第 1 张卡）→ `T+15.5s`（72% 第 2 张卡）→ `T+18.1s`（100% 第 3 张卡汇总完成，`HIGH`，`16.9s / 9,354 Tokens`，**3/3 通过原文校验 ✓**），实证逐卡流式弹出、不再尾部一次性吐出。

---

## 5. 已知坑点、工程约定与安全待办

1. **Shell 与本机环境**：Windows 11 + **Windows PowerShell 5.1**（命令间用 `;` 并检查 `$LASTEXITCODE`，禁止 `&&`/`||`）；Node v24.20.0 / npm 11.19.0；`uv` 管理 Python 3.12；**本机未安装 Docker**。
2. **可用 Key 与百炼向量现状**：`backend/.env` 配有 `SILICONFLOW_API_KEY`；`DASHSCOPE_API_KEY` 为空（百炼 `text-embedding-v3` 静态向量暂未预计算）。`providers.ts` 中百炼预设已诚实清空默认 `embedModel` 并提示自动走增强 BM25（高级选项仍支持手动覆盖）。
3. **测试文件噪声**：跑完 `pytest` 后 `tests/test_orchestrator.py::test_write_contract_fixture` 会修改 `backend/tests/fixtures/sample_events.json` 的动态字段，提交前须用 `git checkout -- backend/tests/fixtures/sample_events.json` 还原。
4. **魔搭反代缓冲与双通道流式约定**：
   - 此前魔搭 `*.ms.show` 反代缓冲导致 SSE 尾部一次性弹出；现已升级为 **WebSocket 优先（`/api/v1/ws/*`，首帧传 `auth`+`payload`、15s `ping` 心跳）+ 加固 SSE（`Cache-Control: no-cache, no-transform`、`Content-Encoding: identity` + 首包 4KB comment padding）**。
   - 前端 `streamViaWsOrSse` 严格保证：**仅在未收到首个业务事件且非服务端显式拒绝（401/400/429/`fatal`）前降级 SSE**，防止重复扣费。
5. **对比模式（`/compare`）4 项核心约定**：
   - 跨条款规则归因：`comparator.py` 对 V2 全文跑 `GlobalFacts` + `run_rules()`，再经 `finding.inputs` 反查 `facts.fact_sources` 将改动诱发违法挂载到对应 `change_id` 并阻止 Verifier 洗白（未破坏 `rule_tools.py` 与 Eval F1=1.0000 基线）；无关存量违法展示在顶部警示横幅。
   - 双文档共享脱敏：`redactPair(v1, v2)` 共用占位符映射与编号计数器，避免 V2 前部增删 PII 导致后文 `[手机号_N]` 编号漂移制造假 Diff。
   - 防一字暗改：12 条上限内全部变更都精审，不让 Stage 1 跳过微调；超 12 条由用户勾选或转全量审查。
   - 演示回放映射：`ComparePage` 按标准化条款文本将录制样例中的 `chg_c006` 等 ID 对齐到 `diffContracts` 生成的 `chg_001`..`chg_004`。
6. **隔离测试兼容性**：`useByok()` 在无 `<ByokProvider>` 包裹时自动返回安全空壳，确保 `EvalPage.test.tsx` 等孤立组件测试不报错；`npm run build` 使用 `tsconfig.build.json` 排除测试夹具。
7. **安全收尾与双远程同步状态**：
   - 本地 `modelscope` remote URL 已清理为无明文凭据纯净地址（`https://www.modelscope.cn/studios/Introverted/ContractGuardAI.git`）；若魔搭 **个人中心 → 访问令牌** 中此前暴露过的旧令牌（`ms-...`）尚未删除/重置，请确认重置完成。
   - 双远程现状：`origin`（GitHub `introvverted121/contractguard-ai`）已同步至最新 `master`；`modelscope` 运行着功能代码完全一致的 `eeab31a`，`origin` 领先的 `61b987b`~最新提交均为纯开源包装/CI/文档更新，按需执行 `git push modelscope master:master` 即可同步最新 `README.md` 与截图。

---

## 6. 开源整理进展与下一会话可衔接方向

### 已完成（2026-12-13 ~ 2026-12-14 收尾）
1. **魔搭创空间上线与远程清理**：`modelscope` remote URL 已清理为无明文凭据纯净地址，`eeab31a` 已推送并完成线上 0-Key + 真实 Key 验收。
2. **GitHub 开源仓库、CI 与首次全绿验收**：新增 MIT [LICENSE](../LICENSE)、[.github/workflows/ci.yml](../.github/workflows/ci.yml)（`backend`、`frontend`、`docker` 三阶段门禁）、中文 PR/Issue 模板、4 张本地无水印高清预览图（[docs/assets/](assets/)）以及升级版 [README.md](../README.md)；已创建公开仓库 `introvverted121/contractguard-ai`（`origin`）并推送 `master`，首次 CI（[`Run #49255564731`](https://github.com/introvverted121/contractguard-ai/actions/runs/49255564731)）三个 Job 一次全部 `success`。

### 下一会话推荐接续方向（按需选择）
- **方向 A（求职冲刺 / 面试模拟 — 最推荐）**：将 2026-12-13/14 新增的「WebSocket 防反代缓冲双通道 + 12 厂商自动模型发现 + V1/V2 增量对比跨条款归因 + GitHub Actions 三阶段 CI 门禁与容器冒烟」亮点同步更新到 [docs/resume-and-interview.md](resume-and-interview.md) 与 [docs/core-notes.md](core-notes.md)，然后对照个人简历做 1v1 AI 应用开发 / 测试开发模拟深挖面试。
- **方向 B（双远程文档对齐 / 百炼静态向量）**：按需执行 `git push modelscope master:master` 将最新 `README.md` 同步到魔搭创空间；或若拿到 `DASHSCOPE_API_KEY`，执行 `uv run python scripts/build_kb.py --provider dashscope` 补齐 `text-embedding-v3` `.npz` 并恢复 [providers.ts](file:///d:/PROJECT/Antigravity/Works/contractguard-ai/frontend/src/config/providers.ts) 百炼混合检索配置。

---

## 7. 常用本地命令速查

```powershell
# 1. 本地单进程生产形态预览（访问 http://127.0.0.1:7860/ 、/compare 与 /eval）
cd "d:\PROJECT\Antigravity\Works\contractguard-ai\backend"
uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 7860

# 2. 全量测试、静态检查与生产构建
cd "d:\PROJECT\Antigravity\Works\contractguard-ai\backend"; uv run pytest -q; uv run ruff check .
cd "d:\PROJECT\Antigravity\Works\contractguard-ai\frontend"; npx.cmd vitest run; npm run build

# 3. 提交前还原动态测试夹具噪声
cd "d:\PROJECT\Antigravity\Works\contractguard-ai"
git checkout -- backend/tests/fixtures/sample_events.json
```

---

## 8. 新会话一键开场白（可直接复制）

```text
请先阅读 d:\PROJECT\Antigravity\Works\contractguard-ai\docs\HANDOFF.md 了解 ContractGuard AI（契盾 AI）的完整交付状态与最新约束，然后帮我继续推进：【在此填写目标，例如：把 2026-12-13/14 新亮点与 CI 门禁同步到 resume-and-interview.md / core-notes.md 并进行 1v1 模拟面试 / 将最新 README 与预览图同步到魔搭创空间 / 补充阿里云百炼 text-embedding-v3 静态向量】。
```
