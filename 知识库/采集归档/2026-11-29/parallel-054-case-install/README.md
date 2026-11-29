# 四型拖拉机可靠性试验案例审核

2026 年 11 月 24 日，四本可靠性试验报告和四本推广鉴定报告共核验 36 个原始页面。开发工作树已增录 4 型、8 台样机、12 个故障事件，生成 4 张知识卡和 8 份来源记录。条目及导航分别由 11,638 增至 11,650，登记来源由 179 增至 187。逐行原词、故障及处置、样机出厂编号、物理页和印刷页、跨报告关系与文件哈希见 [审核明细](case-audit.json)。

| 受试型号 | 原试验号 | 推广鉴定号 | 核验结果 |
| --- | --- | --- | --- |
| 东方红 LX1200 | LT11GK0121 | B2013TJ02086 | 鉴定合订件物理第 37 页的型号、日期、机构、两台负荷系数及试验结果吻合，正文没有试验号。投档链接可定位两份文件，正式采信关系保留未知。故障行仅适用于原受试 LX1200。 |
| 雷沃 M1404-X | NJJC20180802-BK | GT202037225 | 物理第 9 页明确采信两台 M1404-X 的试验。鉴定主机型为 M1404-5X。原试验物理第 1 页盖章将正文误号 NJJC201800802-BK 更正为左列号码。 |
| 沃得 WG2604 | 202001032 | JS2020TJ01046 | 鉴定主机型 WG2404，同单元另列 WG2204、WG2004。物理第 14 页引用两台同底盘 WG2604 的试验。原试验累计工时为 751.2 h 和 751.0 h；1 号机两次提升故障共用 5 月 21 日的一行考核后测量。 |
| 东风 DF1404-X1 | YH2021WJ01225 | JS2022TJ01042 | 鉴定物理第 9 页载明原号及受试型号。投档所用的 (G4) 后缀不扩展样机记录的适用范围。 |

12 行中有 5 行可关联同机考核后的测量，共涉及 4 行独立测量。故障处置当日的专项复测记录为 0。另有 DF2204 候选，原试验写新疆裕民县，鉴定写山东潍坊、利津并缺原试验号，收录 0 条。原 PDF、公开投档网页及其校验程序在[上游离线审核目录](../parallel-051-domestic-case-batch/)，核验页图在[原件页图目录](visual/)。

## 问答与索引复验

合并后本机启动 Express，实测健康端点返回 4.1.83。193 道问答通过 193 道，含 73 道正例和 120 道反例。另有沃得纯数字试验号 7 道，包括正确号的两种写法、截短号、加长号和邻号。7 道均通过。12 项来源目录查验及 6 项定向回归全部通过，后端构建成功。原件索引核验零错误，本批零警告，整个索引报告保留 55 条存量警告。

- [193 道原请求及逐题期望、12 项目录查询](requests-expected.json)
- [193 道 HTTP 原回包、目录及健康端点回包](runtime.json)
- [7 道纯数字试验号的原请求、期望及 HTTP 原回包](numeric-runtime.json)
- [定向回归](targeted.log)、[后端构建](build.log)、[索引结果](index-summary.json)
- [数据写入回执](installation.json)、[数据二次预检](repeat.json)、[检索代码二次预检](code-repeat.json)

## 本地复现

在本审核目录执行以下命令。两个安装脚本默认预检。加入 `--write` 时事务会重新读取目标树，逐文件核对写前字节，使用同一编号的条目或文档出现内容冲突时会中止。目标工作树可用 `--repo` 指定。原始验收的写入回执保留在上面的链接中。

```sh
python3 apply-runtime.py --receipt code-preview-new.json
python3 install.py --receipt data-preview-new.json
python3 apply-runtime.py --write --receipt code-applied-new.json
python3 install.py --write --receipt data-applied-new.json
python3 verify-index.py --repo ../development-knowledge-wave6-20261124 --output index-new.json
cd ../development-knowledge-wave6-20261124
node --import tsx ../parallel-054-case-install/verify-http.mts replay.json
node --import tsx ../parallel-054-case-install/verify-numeric-report.mts numeric-replay.json
node --import tsx --test tests/knowledge-trial-report-scope.test.ts
npm run build:server
```

上述回包对应本地开发工作树。复验其他开发实例时，可按请求清单逐题发送并保留该实例的响应、时间与版本。
