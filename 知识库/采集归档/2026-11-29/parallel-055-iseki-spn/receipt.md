# 井关 TG 系列 SPN/FMI 故障表复核回执

2026 年 11 月 24 日，开发工作树以 4.1.83 基底 `d292ba223236c601a2b8aee674ad5dfc437234d5` 复现旧卡漏召回。用井关 TG6407 查询 9501/00、9502/00 和 3071/02 时，真实 Agent 的 `search_knowledge` 均返回空数组。修复沿用原来的 3 个条目编号、来源、索引定位和页码，登记 5 行原表。回放脚本逐字比对了三条 JSONL 与该基底，井关本批新增归档数为 0。[修复前回包](baseline.json) · [修复后逐题回包](replay.json)

## 原厂表与勘误

手册号 `1815-912-105-0-EN`，英文出口版，172 页，42,732,963 字节。实取 PDF 的 SHA-256 为 `37aca9cc22a9da40f1c3a0a0ce3122068f6e5b84458a94140d7424e186859397`。逐页复读第 150 至 152 物理页的表头、行号、故障描述、SPN、FMI、四个配置列及印刷页脚。[厂家手册公开原件](https://www.turfparts.ie/wp-content/uploads/simple-file-list/ISEKI/Iseki-Owners-Manuals/TG6407-6507-6687/archive/OM-TG6407_6507_6557_6687-1815-912-105-0-EN.pdf)

| 原条目后缀 | 原表行 | SPN | FMI | 同行故障描述 | PDF 物理页 | 印刷页 |
|---|---:|---:|---:|---|---:|---:|
| 023 | 33 | 3071 | 01 | 油门手柄传感器读数低于规定值 | 150 | 149 |
| 023 | 34 | 3071 | 02 | 油门手柄传感器读数高于规定值 | 150 | 149 |
| 023 | 35 | 3071 | 03 | 油门手柄传感器读数异常 | 150 | 149 |
| 024 | 60 | 9501 | 00 | 车型分类设定数据 | 151 | 150 |
| 025 | 61 | 9502 | 00 | 轮胎直径设定数据 | 152 | 151 |

五行的适用点均覆盖 TG6407/TG6507 双离合器、TG6507/TG6687 HST、TG6557 标准型和 TG6687 标准型。原表用 SPN 与 FMI 两个报码字段定位。旧卡对 3071 的“开路”和“5 V”解释来自同页其他传感器的行，本次已经纠正。页 151 的 HST 校调项目位于第 62 行起，独立于第 61 行的轮胎直径设定数据。[物理页 150 原图](manual-150.png) · [物理页 151 原图](manual-151.png) · [物理页 152 原图](manual-152.png)

## 产品回放

| 本地入口 | 核对结果 |
|---|---|
| Agent `get_knowledge_entry` | 3/3 旧条目的来源、页码和原行一致 |
| Agent `search_knowledge` | 五行逐一查询四个机型，20/20 只返回对应行。另用缺 FMI 的旧标题查询四个机型，4/4 只给该表的页码参考并追问 FMI |
| Express `POST /api/chat` | 30/30 返回 HTTP 200；20 次完整组合、9 次缺字段或冲突和 1 次用户补报。外部模型调用 0 次 |

例如 TG6507 用户先报 SPN 3071，系统追问同一条报码的 FMI。用户补充 FMI 02 后，本地答复给出第 34 行「油门手柄传感器读数高于规定值」，并引用物理页 150、印刷页 149。反例包含未登记 FMI、TG6657、另一本井关手册、其他品牌、ACU 前缀、两个不同完整报码和结构字段中的未识别附加报码。[完整请求和答复](replay.json)

36 项定向回归通过，涵盖井关的字段补报、相反配置与用户身份、日版久保田的品番与控制器、约翰迪尔的控制器与序列号、纽荷兰整数码，以及既有诊断路由。三套 TypeScript 检查和后端构建通过。[测试日志](code-regressions.log) · [类型检查](typecheck.log) · [后端构建](build-server.log)

索引校验使用本地原 PDF 比对 SHA-256、页数及来源记录。校验时工作树有 11,650 条归档和 187 个来源，当前三条井关卡在校验结果中没有告警。整库结果为 0 个错误和 55 个正文长度提醒。整库合计包含同一时段的其他工作批次。[索引校验报告](index.json)

## 重演

进入开发工作树后运行下列命令。回放仅监听 127.0.0.1 的临时端口，使用内存数据库并关闭网络模型。在本地开发工作树验证，线上部署和实车验证均未执行。

```sh
node --import tsx ../parallel-055-iseki-spn/replay.mjs
node --import tsx --test tests/knowledge-iseki-tg-spn.test.ts tests/deere-7m-controller-codes.test.ts tests/knowledge-kubota-m7-jp-codes.test.ts tests/new-holland-integer-codes.test.ts tests/diagnosis-router.test.ts tests/diagnosis-reply.test.ts
python3 知识库/工具/校验索引.py --full --external-pdf SRC-ISEKI-TG6407-TG6507-TG6557-TG6687-1815-912-105-0-EN=../iseki/TG6407-TG6507-TG6557-TG6687-EN.pdf --report ../parallel-055-iseki-spn/index.json
```
