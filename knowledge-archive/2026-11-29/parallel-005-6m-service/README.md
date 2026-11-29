# 005 号约翰迪尔 6M 中国版 H1 保养复核包

`apply_r005.py <AgriDx工作树>` 会先检查冲突并列出待写文件，加 `--write` 才写入。包复用已有 H1 来源，包含 KB-CNOM-R005-001 至 006 六个条目。二次导入没有文件变动。

原厂整册、目录和 9 个网页正文的完整性检验见 `live-sources.json`。`r005-package/review-evidence.json` 记载每项工序、正文范围、印刷页、PDF 坐标、证据散列、车型范围和逐条去重结论。7 个候选中保留 6 个技术问题，排除开罩准备动作，另核验 2 个补充章节。后桥润滑量在本版中文中写作“6 至 8 层”，本包保留适用周期、润滑位置和油脂种类。

`validation-summary.json` 汇总独立工作树的检索、目录及索引检查。详情在 `agent-proof.json`、`catalog-proof.json`、`natural-proof.json` 和 `index-report.json`。自然问题全部首条命中，三项直接回答，三项触发既有安全提示并引用正确条目。`check-natural.mjs` 的严格断言会在未直接给出正文时返回非零。`tests.log` 是整套仓库测试的运行输出。
