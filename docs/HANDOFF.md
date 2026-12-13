# ContractGuard AI（契盾 AI）跨会话交接文档

> 本文档更新于 **2026-12-13**，用于新建会话时快速接续 **ContractGuard AI（契盾 AI）** 的线上收尾确认、模拟面试/简历打磨、GitHub 开源包装或后续功能迭代。**Week 1 ~ Week 4（Task 1 ~ Task 22）及 2026-12-13 页面包装 / WebSocket 防缓冲 / 自动模型识别 / 合同修订防暗坑对比升级已全部完成。**

---

## 1. 项目定位、线上地址与硬性约束

- **用户背景与求职目标**：和思倓，湘潭大学计算机科学与技术 2027 届本科生（广州、随时到岗），主投 **AI 应用开发**、次投 **测试开发**（冲刺 2027 年 1 月日常实习与春招），强调能逐行讲清核心工程代码与取舍原理。
- **项目定位**：ContractGuard AI（契盾 AI）—— 面向应届生与打工人的「租房合同 / 正式劳动合同 / 在校生实习协议」签约前避坑审查 Agent。
- **魔搭创空间线上地址**：
  - 创空间主页：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI`（状态：**运行中**，国内免登录 HTTPS 直连）
  - 全屏模式：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI?mode=full`
  - `/eval` 评测基准：`https://www.modelscope.cn/studios/Introverted/ContractGuardAI?mode=full&app_path=%2Feval`
  - 应用运行子帧域：`https://introverted-contractguardai.ms.show`（仅作了解；魔搭直接访问会跳转回 `?mode=full` 嵌入页）
- **独立仓库路径**：`d:\PROJECT\Antigravity\Works\contractguard-ai`
  > 注意：上级工作区根目录 `d:\PROJECT\Antigravity\Works` 本身不是 git 仓库，所有 `git` 命令必须在 `contractguard-ai` 下运行。
- **语言规范**：全部回复、注释、文档、工具摘要、UI 文案和提交说明一律使用**简体中文**；代码标识符使用英文。
- **安全与隐私红线**：
  - API Key 仅经 HTTP 请求头（BYOK）传入并在单次请求内存中使用，**严禁**写入磁盘、数据库、日志、SSE 事件或 Trace；**严禁**在回复或 git 中输出、暂存或提交 `backend/.env` 及任何明文 API Key / 魔搭访问令牌。
  - 自定义 `BaseURL` 严格走 SSRF 防护（`app/security/ssrf.py`），显式拦截 `100.64.0.0/10`（含 `100.100.100.200`）与 `169.254.0.0/16`，公网禁止 HTTP，仅本地 `ALLOW_INSECURE_LLM_URLS=true` 放行本地调试地址。
  - 合同原文与上传图片完全无状态内存处理，绝不落盘。
- **架构与法理红线**：
  - 后端**禁止引入** LangChain / LlamaIndex / LangGraph 等黑盒编排框架。
  - 6 个核心模块（`splitter.py`、`retriever.py`、`rule_tools.py`、`verifier.py`、`orchestrator.py`、`eval/runner.py`）单文件均 **≤ 350 行**。
  - `internship`（在校生实习）身份严格走 `check_internship_traps`，**绝不能**援引《劳动合同法》第 19/20 条试用期规定。
  - 官方法条均来自 `backend/knowledge/sources/*.md`，禁止凭记忆编造。
- **固定免责声明文案**（页面底部 & 导出报告首行必须保持一致）：
  > 本工具仅提供签约前风险初筛与法规检索参考，不构成法律意见；涉及重大权益请咨询专业律师，或拨打 12333（人社）/ 12345（政务服务）求助。

---

## 2. 权威文档索引（新会话优先按需读取）

- **项目门面与部署指南**：[README.md](../README.md)
- **简历 STAR 与 15 道面试攻防（含数据出处核对表）**：[docs/resume-and-interview.md](resume-and-interview.md)
- **核心模块讲解与冒烟/线上实录**：[docs/core-notes.md](core-notes.md)
- **自动化评测报告**：[backend/eval/reports/eval_report.md](../backend/eval/reports/eval_report.md) / [eval_report.json](../backend/eval/reports/eval_report.json)
- **设计文档与实施计划**：[2026-12-09-contractguard-ai-design.md](superpowers/specs/2026-12-09-contractguard-ai-design.md) / [2026-12-09-contractguard-ai.md](superpowers/plans/2026-12-09-contractguard-ai.md)

---

## 3. 全量完成进度与最新验证基线（Task 1 ~ 22 全部完成）

### Week 4 Git 提交进展（紧接 Week 1~3 基线 `91cde3f`，最新 `972b640`）
- `6daba56` `fix(eval): 修正 labor_trap_01 期望规则 ID 笔误（illegal_worker_penalty）`
- `d232db1` `feat(eval): 黄金/对抗评测集与三组消融`（27 份数据集、`eval/{metrics,baselines,runner,run}.py`、4 轮 Badcase 迭代、发布 `eval_report.json` 并重录 `labor_trap_01.json`）
- `4025db6` `feat(web): 评测基准展示页`（`EvalPage.tsx`、`MetricBars.tsx`、`EvalPage.test.tsx` 及 `WorkspacePage.tsx` 左侧 `lg:sticky` 优化）
- `2e4a37b` `chore(deploy): Docker 镜像与魔搭创空间部署`（`Dockerfile`、`.dockerignore`、`main.py` 启动 `jieba` 预热与本地生产形态全量验收）
- `481539b` `docs: README、核心讲解与简历面试材料`
- `e9e9c5c` `Merge remote-tracking branch 'modelscope/master'`（合入魔搭初始化仓库记录）
- `bce279b` `fix(deploy): 前端生产构建排除测试夹具依赖并直接调用虚拟环境 uvicorn`（新增 `frontend/tsconfig.build.json`，解决魔搭 Docker 构建期 `TS2307`）
- `972b640` `docs: 回填魔搭创空间公网地址与线上验收实录`

### 2026-12-13 页面包装、流式防缓冲、自动模型发现与 `/compare` 升级提交
- `0802df2` `docs: 新增页面包装、防缓冲流式、自动模型发现与合同对比设计及计划文档`
- `3a274ba` `feat(api): 新增 /api/v1/byok/models 自动模型列表拉取与智能分类接口`
- `8e1c3e1` `feat(backend): 新增合同修订防暗坑增量复审引擎 comparator 与 /api/v1/compare/audit 接口`（`comparator.py` 310 行，跨条款 `fact_sources` 归因 + Verifier 防洗白）
- `e8dbc1d` `feat(streaming): 新增无状态 WebSocket 零缓冲主推通道并加固 SSE 防代理缓冲`（`/api/v1/ws/{audit,compare/audit,followup}` + SSE `no-transform`/4KB padding）
- `b00705a` `feat(samples): 真实录制租房合同 V1 vs V2 修订防暗坑 0-Key 对比演示样例`（`compare_rental_v1_v2.json`，4 条变动覆盖 `risk_resolved`/`risk_persists`/`new_trap`，省约 75% 开销）
- `35b304b` `feat(web-core): 新增双文档共享脱敏、本地条款 Diff、WS+SSE 双保险传输与 12 厂商配置`（`redactPair`、12 家主流厂商预设、百炼诚实降级说明）
- `dfc544d` `feat(ui): 建立现代法务科技风 AppShell、全局 BYOK 状态与自动识别模型选择器`
- `a1f8ad9` `feat(web): 升级首页 Hero、工作台实时进度条、移动端双 Tab、打印报告与 /eval 看板`
- `89f7ae4` `feat(compare): 实现 /compare 合同修订防暗坑对比页与 0-Key 流式回放`

### 最新本地回归验证基线（2026-12-13）
- **后端单测**：`cd backend; uv run pytest -q` → **112 passed**
- **后端检查**：`cd backend; uv run ruff check .` → **All checks passed!**
- **Eval 离线回归**：`cd backend; uv run python -m eval.run --configs baseline,v1_bm25,v2_full --fake ...` → **三组 27 份全通**
- **前端单测**：`cd frontend; npx.cmd vitest run` → **13 个测试文件 40 passed**
- **前端构建**：`cd frontend; npm run build` → `tsc -p tsconfig.build.json --noEmit && vite build` 通过，产物输出到 `backend/app/static/`
- **本地生产形态实测（`127.0.0.1:7860`）**：`/`、`/compare`、`/eval`、`/api/v1/health` 均 HTTP `200`；真实 `SILICONFLOW_API_KEY` 实测 `POST /api/v1/byok/models` 返回 `supported=True, chat=67, vision=6, embed=8, indexed=['BAAI/bge-m3']`；浏览器桌面（`1280×800`）与移动（`390×844`）视口实测首页 4+1 样例回放、12 厂商 BYOK 抽屉、`/compare?demo=compare_rental_v1_v2` 省 75% 开销演示、`/eval` 看板与窄屏粘性双 Tab 全通，0 Console/网络报错、0 横向溢出。

### 6 大原核心模块 + 新增对比引擎行数统计（全部 ≤ 350 行）

| 模块路径 | 职责摘要 | 实际行数 |
|---|---|---:|
| `backend/app/core/splitter.py` | 四级中文条款切分与绝对偏移不变式 | 186 |
| `backend/app/core/retriever.py` | 法条级 BM25 + 静态向量 + 陷阱图谱 RRF 融合与单 Key 降级 | 229 |
| `backend/app/core/rule_tools.py` | 租房 / 正式劳动 / 在校实习三域确定性法规规则引擎 | 298 |
| `backend/app/core/verifier.py` | 法条白名单、原文子串偏移与规则冲突三重校验及定向重试 | 200 |
| `backend/app/core/orchestrator.py` | 两阶段粗筛 + 并发精审状态机与单条故障隔离 SSE 推送 | 324 |
| `backend/app/core/comparator.py` | V1 vs V2 增量防暗坑复审、跨条款 `fact_sources` 归因与防洗白 | 310 |
| `backend/eval/runner.py` | 三组消融评测编排、逐用例指标采集与 `.raw.jsonl` 归因导出 | 245 |
| **合计** | **7 个核心 Python 模块** | **1,792** |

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

### 4.2 重录样例、单能力冒烟与本地/线上验收实测
- **4 份离线样例**：`rental_trap_01`（`10,139` Tokens / `35,044 ms` / 6/6 校验通过）、`labor_trap_01`（**重录后** `high=5, medium=1, safe=5` / `c006` 检出 `illegal_worker_penalty` / `9,313` Tokens / `35,149 ms` / 6/6 校验通过）、`internship_trap_01`（`7,418` Tokens / `29,139 ms` / 4/4 校验通过）、`clean_rental_01`（`1,036` Tokens / `8,881 ms` / 0 误报）。
- **视觉解析（`Qwen/Qwen3-VL-32B-Instruct`）**：`623` Tokens，`3,667 ms`，100% 逐字还原。
- **单条款追问（`Qwen/Qwen2.5-72B-Instruct`）**：触发 1 次 `search_legal_kb`，流式 `453` 字，`2,145` Tokens，`27,006 ms`。
- **本地生产形态（`127.0.0.1:7860`）**：`jieba` 启动预热 `0.354 s`，`POST /api/v1/audit` `X-Accel-Buffering: no` 逐条事件 `0.43s → 27.14s` 流式到达，浏览器验证首页回放、`sticky` 滚动、双向联动及 `/eval` 刷新 200 零报错。
- **魔搭创空间线上验收**：主页免登录 HTTP `200`（`domcontentloaded` `1132ms`~`3004ms`），`/eval`（`?mode=full&app_path=%2Feval`）刷新 HTTP `200`。

---

## 5. 已知坑点、部署经验与安全待办

1. **Shell 与本机环境**：Windows 11 + **Windows PowerShell 5.1**（命令间用 `;` 并检查 `$LASTEXITCODE`，禁止 `&&`/`||`）；Node v24.20.0 / npm 11.19.0；`uv` 管理 Python 3.12；**本机未安装 Docker**。
2. **可用 Key 情况**：`backend/.env` 配有 `SILICONFLOW_API_KEY`；`DASHSCOPE_API_KEY` 仍为空（因此百炼 `text-embedding-v3` 静态向量暂未预计算）。
3. **测试文件噪声**：跑完 `pytest` 后 `tests/test_orchestrator.py::test_write_contract_fixture` 会修改 `backend/tests/fixtures/sample_events.json` 的动态字段，提交前用 `git checkout -- backend/tests/fixtures/sample_events.json` 还原。
4. **魔搭 Docker 构建与运行特性**：
   - 前端单测引用了被 `.dockerignore` 排除的 `backend/tests/fixtures/sample_events.json`，生产构建必须走 `npm run build`（即 `tsc -p tsconfig.build.json --noEmit && vite build`）。
   - 魔搭创空间运行在跨域 `iframe`（`*.ms.show`）内且启用防 SDK 直连网关策略（外部脚本直连 `*.ms.show/api/v1/health` 返回 `403`、`api-inference.modelscope.net` 需 Token 返回 `401`），自动化浏览器代理在通配符 `"*"` 授权下无法操作跨域子帧 DOM。
5. **⚠️ 待用户优先处理的安全收尾项**：
   - 前一会话截图中曾暴露过魔搭个人 Git 访问令牌（`ms-...`），请用户前往魔搭 **个人中心 → 访问令牌** 删除/重置该旧令牌，并在本地执行：
     `git remote set-url modelscope https://www.modelscope.cn/studios/Introverted/ContractGuardAI.git` 清理远程配置中的明文令牌。

---

## 6. 待人工确认项与下一会话可衔接方向

### 待用户在自己浏览器完成的手点收尾（约 30 秒）
1. 推送含线上公网地址的最新文档 commit 到魔搭：`git push modelscope master:master`（重置令牌后用新令牌认证）。
2. 无痕浏览器访问 `https://www.modelscope.cn/studios/Introverted/ContractGuardAI` 手点确认：
   - 点击经典样例离线回放及左右定位联动正常；
   - 打开「配置模型 Key (BYOK)」抽屉确认 iframe 与全屏模式下的存储/降级提示正确；
   - 填入真实 Key 提交短合同审查，确认右侧风险卡片**逐条流式**出现而非尾部一次性弹出（核实魔搭反代未缓冲 SSE）。

### 下一会话推荐接续方向（按需选择）
- **方向 A（求职冲刺 / 面试模拟）**：基于 [docs/resume-and-interview.md](resume-and-interview.md) 对照你的个人简历排版（Word/LaTeX），做 1v1 模拟深挖面试或补充真实项目截图/GIF。
- **方向 B（GitHub 开源包装）**：如后续准备同步推送至 GitHub，可补录演示动图/截图、添加 GitHub Actions CI（跑 `pytest`、`ruff`、`vitest` 与 `eval --fake`），并再次确认不含 `.env` 与个人令牌。
- **方向 C（功能/能力扩展）**：如获取百炼 `DASHSCOPE_API_KEY` 后补跑 `text-embedding-v3` 静态向量；或扩展合同对比模式/移动端细节打磨。

---

## 7. 常用本地命令速查

```powershell
# 1. 本地单进程生产形态预览（访问 http://127.0.0.1:7860/ 与 /eval）
cd "d:\PROJECT\Antigravity\Works\contractguard-ai\backend"
uv run uvicorn app.main:create_app --factory --host 127.0.0.1 --port 7860

# 2. 全量测试与静态检查
cd "d:\PROJECT\Antigravity\Works\contractguard-ai\backend"; uv run pytest -q; uv run ruff check .
cd "d:\PROJECT\Antigravity\Works\contractguard-ai\frontend"; npx.cmd vitest run; npm run build
```
