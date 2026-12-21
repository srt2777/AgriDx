# 把固定版本的知识交给检索、评测和模型团队

知识库团队维护知识卡、条目索引、来源及复核记录。使用方固定一个 Git 提交和一份导出清单，在独立目录建立自己的索引、向量、评测集或训练数据。导出和读取均不连接模型。正式归档只按条目编号去重计数。分册证据、学习资料、提问改写、分段和派生样本各自计量。

## 生成和验收

从干净的主线提交运行，使用仓库已有的 Node 环境。先运行索引校验和现有知识检查。将下方绝对路径换成工作树外尚不存在的目录，父目录须已存在。

~~~sh
python3 知识库/工具/校验索引.py
npm run knowledge:graph:check
npm run knowledge:handoff -- /data/snapshots/kb-001
~~~

命令核对内容版本和图谱输入，复用与 Agent 相同的归档加载器。清单最后写入，输出目录已存在会停止。单独保存输出中的 `manifestSha256` 和 Git 提交。交付三个数据文件，并附带相同工具版本的 `scripts/knowledge-handoff/reader.py`。清单哈希要通过可信记录核对，不能只信来历不明的压缩包里自带的哈希。

| 文件 | 用法 |
| --- | --- |
| `manifest.json` | `git.commit`、树、知识库独立版本、网站 `snapshotSha256`、知识卡内容指纹、文件哈希、数量、复核路径和组件词表。网站指纹仅覆盖三个逻辑索引，不代替正文和清单校验。 |
| `entries.jsonl.gz` | 每行只有一个 `entryId`。`index`、`editionIndex` 保留原索引。`components` 只用于导航。`views` 按原册和各核对分册分别给出证据。 |
| `sources.jsonl.gz` | 用 `source.source_id` 联结。`digest` 对应来源登记对象，`source.sha256` 对应登记路径的文件。链接登记模式下，原 PDF 使用 `manual_sha256`。 |

每个 `view.id` 由稳定的 `entryId@sourceId` 组成。`revision` 绑定版本、正文、条件、检索字段和核验依据。重新构建索引时按编号和版本比较，并移除新快照中已消失的证据。若改动标题、分组、原始索引或复核文件，也要检查 `lineage.indexSha256`、`reviewPaths`、清单中对应文件指纹及组件。实际向量缓存键还需包含最终输入文本、编码器版本和分段策略。旧向量只服务旧快照。

- `text` 保留整段证据、原始参数、限定语、单位和例外。不得把孤立数值当作答案。`scope` 含条目与来源合成的机型、序列号、市场、印次、发动机、排放、选装件和适用边界。未登记字段表示未知。
- `citation` 记录来源 ID、标题、卡片路径、原定位、页码、版本、原件哈希及网址。`pages` 可以有多个物理页和印刷页组合，不能把区间当成单页。旧式页码识别不完整时使用 `locator`。网页按原章节定位。没有原件哈希或印刷页时不补造。
- `review.status` 与 `review.verification` 说明所引材料的检查状态。`sourceCheck` 单独记录来源整体状态。`lineage.reviewPaths` 是含该编号的变更记录路径，可按固定提交回查，可能提及历史版本或被否决的方案。文件提及、全书登记、审核通过和实车验证是不同结论。
- `lane=evidence` 表示已核验的安全、操作、维护或系统安装类证据候选，回答前仍需匹配具体车辆和安全规则。`reference` 单独查询资料索引、资料核验、机型资料等，不能当作确诊。`quarantine` 隔离待核、失败、未核验或无明确核验记录的材料，不进入默认检索或分组。
- 导出不含手册原件、未入库的候选片段、学习库、用户对话和偏好。`trainingPermission=not-assessed` 表示未判断训练许可，公开可读和已核对不能代替使用权评估。

## 只读查询

使用 Python 标准库。下面的 `PIN` 是可信清单 SHA-256。先校验文件、逐条证据与来源关系、核验分类及数量，再创建本地 SQLite。索引不放在 Git 工作树或快照中。使用自己核验后建立的索引，避免加载外部数据库。

~~~sh
PIN='<可信的清单 SHA-256>'
DB=/data/derived/kb-001.sqlite
READER=scripts/knowledge-handoff/reader.py
python3 "$READER" --pin "$PIN" --index "$DB" index /data/snapshots/kb-001
python3 "$READER" --pin "$PIN" --index "$DB" lookup --model 7M-2204 --code 'ECU 97.03'
python3 "$READER" --pin "$PIN" --index "$DB" lookup --brand 约翰迪尔 --model 7210R --manual OMRE579770 --issue J5 --serial 080001 --keyword 防冻液 --contains 定期
python3 "$READER" --pin "$PIN" --index "$DB" lookup --lane reference --model 6120R --manual OMAL219396 --issue L6 --market EU --evidence KB-JD-6R-L6-RIM-P377-073@SRC-JD-OMAL219396-L6-EU
~~~

`--keyword` 匹配已登记的完整关键词，`--contains` 在已筛选的标题和该分册正文中查连续文字。型号和故障码匹配完整字段，保留前导零、控制器和小数后缀。`--serial` 仅接受写有范围的分册，其他显式配置过滤也拒绝未知值。可选 `--market`、`--configuration`、`--drive`、`--service`、`--engine` 和 `--emission`。未给出的条件不自动推断，结果仅供召回，返回顺序不代表置信度。

多机型共用的 6M、6R 轮距表在 citation.locatorsByModel 中保留各机型对应的页序。指定机型检索时，优先使用结果顶层的 modelLocator 做引用。第一处是本机型的读数页，后续是相关表头、脚注或同一交付栏的依据。上例中，6120R 应先引用 PDF 物理第 381 页、印刷第 65-21 页。条目 ID 中的 P377 不能用于推断具体车型的读数页。原始 evidence.citation.locator、审校状态、版本和全文保持不变。

同一行的多个引用沿用一个知识编号。导出后派生对话时保留该行的所有适用条件，按原有用户场景、机型与分册共同隔离。同一条目的不同机型问法不得跨训练集和评测集。轮距表属于参考资料，不能仅凭读数推荐安装、调整或上路。

构建语义检索时先选允许的证据和版本，再分别计算关键词与向量候选。将 `title`、`lookup.keywords`、当前分册的 `text` 和条件一并交给重排。`lookup.allOfAny` 中每条查值规则都要求所有组成立，每组至少命中一个同义项。专用表格仍走应用的原列、行和条件匹配。语义分不能放宽机型、报码、配置与安全约束。按 `entryId` 去重后引用选中的 `view.id`，不能拼接其他版本的数值和页码。

手册的分写编号如 `OMAR 194992` 可按 `OMAR194992` 查询。连写的 `ACU000177.17` 与 `ACU 000177.17` 都保留控制器、前导零和完整后缀。附件可用 `--attachment front_pto` 等已登记取值精确筛选。选装件用 `--service`，印次用 `--issue`。未传入条件只表示未筛选，不能视为实车满足要求。简体中文出口版仍属 `EXPORT`，不能据语言认定中国市场版本。

## 派生数据的分组约束

先制定可复用的场景词表，例如同一保养周期问题的不同问法沿用同一个标签。把全部派生记录及其引用写进独立 JSONL，每条需唯一编号、场景和全部证据 ID。无需传入用户对话。以下仅示范一行输入格式。

~~~json
{"id":"case-001","scenario":"coolant_interval","evidence":["KB-JD-7R-J5-P618-003@SRC-JD-7R-OMRE579770"],"split":"auto"}
~~~

~~~sh
python3 "$READER" --pin "$PIN" --index "$DB" plan /data/derived/cases.jsonl --out /data/derived/groups-v1.jsonl
~~~

- 使用方将全部拟训练、验证、测试的记录一起检查。`train`、`validation`、`test` 为锁定用途。`auto` 按连通组哈希分桶，目标比例约为 8∶1∶1。比例按组分配，大组会使数量失衡，可能出现空集。不要拆开关联组凑比例。
- 同一记录、同一条目、原件、手册号、来源、机型、场景、相同标题或相同要点等均会连接，包含未选用的其他分册和间接关联。缺明确机型、无场景或核验不足会拒绝。冲突时报错并中止输出。跨版本使用 `--prior 旧分组文件`，可多次指定，传入全部历史锁。分组编号可随新关联变化，既有用途不得漂移。
- 输出是带固定提交、快照、引用、正文哈希、条件、审核记录和分组依据的清单。使用方派生样本时保留这些字段，按相同清单、证据编号与版本取回正文，不能仅留问答文本。先检查分组数量、未见机型、场景标签一致性、跨语言近义重复及权利范围。程序不能自动识别任意释义或错误场景标签。
- 评测区分允许查手册的检索问答与闭卷记忆。前者允许检索测试来源原文，但测试提问、参考答案和反馈禁止用于训练、选参或制作少样本示例。后者还需隔离检索索引。基线分别统计召回、第一名命中、机型版本误用、参数与单位、必要条件、来源页码、安全边界和响应时间。
