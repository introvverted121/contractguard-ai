## 变更说明

<!-- 请简要说明本次 PR 解决的问题、核心实现思路以及涉及模块 -->

- 变更类型：`feat` / `fix` / `docs` / `test` / `chore`
- 关联 Issue（如有）：

## 本地验证清单

- [ ] `cd backend && uv run ruff check .` 通过
- [ ] `cd backend && uv run pytest -q` 全量通过（提交前已还原 `backend/tests/fixtures/sample_events.json` 动态噪声）
- [ ] `cd backend && uv run python -m eval.run --configs baseline,v1_bm25,v2_full --fake --out eval/reports/_ci_tmp` 通过
- [ ] `cd frontend && npx vitest run && npm run build` 通过

## 安全与架构红线自查

- [ ] **隐私与凭据安全**：未包含任何 `.env`、明文 API Key、`*.raw.jsonl` 或真实合同测试数据
- [ ] **无黑盒框架与行数门禁**：后端未引入 LangChain/LlamaIndex/LangGraph 等框架，7 个核心模块单文件均 `<= 350` 行
- [ ] **法理与免责声明**：`internship` 域未误套《劳动合同法》第 19/20 条；页面及导出均保留约定免责声明
