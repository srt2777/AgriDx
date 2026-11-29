# 129 批知识条目合集（2026-11-20 生成）

## 这包里有什么

- `batches/`：按批次分文件夹，每个批次里是该批的 `entries.jsonl`（条目索引：编号、定位、适用范围、类型）与 `knowledge-card-additions.md`（知识卡正文）。嵌套路径用 `__` 展平，例如 `work__entries.jsonl`。
- `merged/all-entries.jsonl`：全部批次的 entries 合并为一个文件，共 **19,018 行**，可直接喂给 GPT 做检索或去重。
- `merged/all-knowledge-cards.md`：全部知识卡正文合并为一个文件（约 27 MB），每批开头有 `## 批次：xxx` 分隔标题。
- `清单.md`：每批的行数与文件数。

## 数字口径（重要）

- 合并 entries 为 **19,018 行**，协调员口径的“已整理 19,031 条”相差 13 行：差额是在途批次的增量/口径差异，以协调员报数为准，合并文件以磁盘实测为准。
- 行数是原始行：含 `superseded`（被取代）条目与可能的跨批重复行。算“实际可新增”时，须按 `entry_id` 去重，再按正文比对去重，`superseded` 的不计。
- 129 个批次目录中，只有 38 批有 `entries.jsonl`、62 批有知识卡文件。其余批次（主要是最早的 12 批：#302、B2050、MF8600、B2320、Mahindra、Landini、NH Workmaster、SAME、Fendt 900、TYM、Deutz-Fahr、Case IH，共 4,122 条）的条目已写进本地分支/worktree，不在 batch2 暂存文件里——知识卡正文在包里，entries 需从分支提取，如需另行再打。
- 已排除两个非批次文件：`jd5-branch/` 里的 9,066 行完整 entries 副本（那是当时主干归档的全量文件，不是新增条目）和 `test-logs-kioti-dk/tmp/` 里的 211 行部署测试产物。

## 怎么用（给 GPT / 去重）

1. 用 `entry_id` 先去重，再用知识卡正文逐条比对。
2. 正式库总量仍为 16,495 条（main d94eb26 / 4.1.43），本包的条目均未入库、未推 GitHub。
3. 本地 Mac 知识库 8,831 条（维修与保养知识）与本包的重合量须实测，不能直接相加。
