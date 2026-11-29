# 第 021 组　约翰迪尔 8R 欧洲版原厂诊断表

本组交付 115 个有独立知识编号的故障条目，覆盖 531 个带控制器前缀的完整代码。第一批为 13 条、49 码，后续增量为 102 条、482 码。5 个适用型号共用同一套编号。

| 文件 | 用途 |
| --- | --- |
| `first-batch/` | 冻结的第一批文件，供复核首批 13 条 |
| `delta-after-first/review.json` | 后续新增 102 条，可接到第一批之后 |
| `delta-after-first/expected.jsonl` | 后续 482 个代码各自应命中的知识编号、中文释义、页脚、配置及原行 |
| `delta-after-first/checks.json` | 后续逐码问题及适配正负例 |
| `delta-after-first/manifest.json` | 增量散列、与已接入首批的交集、首批 3 个零件目录关系修订 |
| `review.json`、`checks.json` | 包含第一批在内的 115 条正文与 531 个逐码验收样例 |
| `source-audit.json`、`verification.json` | 全量来源、条数、核验结果及比对时的本机工作目录状态 |
| `chapter-inventory.jsonl`、`chapter-inventory-summary.json` | 第 130 章全部 1,176 个原实体行的来源定位、处理状态与未收原由 |
| `draft-dispositions.json` | 旧 375 个草案的筛选结果，列出全部 457 个码对应的原表三格散列和厂家章节行号 |

## 手册与适用条件

原厂封面在 PDF 物理第 2 页。生产资料编者印为 John Deere Waterloo Works，英文版编号 **OMRE314063 ISSUE D1**，封面明确标示 **European Edition**。适用型号为 **8245R、8270R、8295R、8320R、8345R**，整机序列号 **016001 起，含 016001**。版次、市场、控制器前缀和实装设备均随报文校验。本文未取得上述定版在中国的投放或保有量证据。[厂家电子手册入口](https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/omre314063)

用于物理页定位的 PDF 共 450 页、29,876,496 字节，SHA-256 为 `8fc6eafd10f84448a0cd62ad34d817fff98d80e85bda102bfcb560b9a3131d3c`。分发站再次返回 HTTP 200，读取全部文件后所得散列和字节数均一致，回执见 `work/mirror-receipt.json`。分发商在文件首尾附广告。第 130 章处于物理 384–419 页，印刷页 130-1 至 130-36，物理 420 页转入第 135 章。实际定位采用纸页脚与 PN 页号。制造商电子目录返回的 22 个原章均从厂家域名取得，每个提交码附直接原章链接、HTML 表行号、PDF 表号与行号，另附英文短句和各格散列。[PDF 分发副本](https://aa-p.ru/content/files/pricepdf/JOHN%20DEERE%20OPERATORS%20MANUAL%208245R%208270R%208295R%208320R%20and%208345R%20Tractors.pdf) [厂家原章目录接口](https://common-content-api.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/omtoc?manualno=omre314063)

原章导言要求在服务或信息提示亮起时置驻车位并关闭发动机。联系经销商前，按本机规程重新起动以确认活动故障码是否重现。确认显示提示后，如果条件持续，故障码仍可能重现。各具体行的处理以该行所列条件为准。[第 130 章导言](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80baba29.html)

## 原表检查

- 已目视复核封面、导言及第 130 章 35 个报码表所在物理页。完整电子章与纸面原件 1,137 个含代码表行的代码、显示和说明三格逐一吻合，涉及 1,129 种完整控制器代码。原版有复用代码、同格多码，以及漏留空格的 `PTI523912.13`。
- 两种独立 PDF 解析器对 1,158 个完整三格行（含标题和空白代码格）重取文本，共复查 3,474 格。另有 18 个跨列标题无三格正文。第 391 页因网格偏移在 PDF 表格分析中出现一个空的虚拟列，程序按三只实际可见单元格取值。所用代码的查核同时要求厂家电子表三格相符。
- 旧草案共 375 组、457 码。327 组全部保留，47 组暂缓，1 组部分保留。采纳旧草案中原行可核的 398 码，另从同一本刊补回 133 码。中文根据英文原行重新编写，旧稿仅用于枚举候审行。一个典型补回项是 `ECU 97.16`，油水分离器满、发动机限功率，原表要求排水，见物理 395 页、130-12。[ECU 原厂诊断表](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80bdf9ad.html)
- 同一原章中相同英文事实与处置跨卡重复数为 0。每个完整代码只属于一个知识编号。531 码中有 231 码的数字和控制器也出现在已登记的天津 7M K5 资料里。两册的型号、版次和市场分别校核。
- 第 393 页 CLC 表首条释义没有代码，相邻若干 `.5` 与 `.6` 行又指向不同灯具，电子章也有同样情况。该页旧草案 18 组留待技术手册或厂方勘误。第 396 页第六缸喷油器两条电流相关行也暂缓。第 397 页 `ECU 637.10` 原文写凸轮轴，和同章其他 `637` 码所列曲轴对象存在疑点，未沿编号外推。第 417 页 SV1 多次复用同码并列出多种动作，本批也未取作单一释义。[CLC 原厂诊断表](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80bcb4b8.html) [ECU 原厂诊断表](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80bdf9ad.html)
- 对全部 531 码提供 `reporting_controller` 和 `part_evidence`。两者均有原文定位，合计复查 1,062 个部件出处。389 码可直接关联到原表明确的部件或检查对象，另 142 码采用有出处的报告控制器。检测到压力、温度或动作，不自动产生具体传感器损坏结论。部分条目还记录经核实的安装要求，如 AutoPowr、PowerShift、AutoTrac 或特定编号的选择控制阀。

## 根集成与实际验收

现有第一批的 13 个编号均保留。以 `verification.json` 记录的可读 wave3 工作目录为基准，102 个后续编号与现有正式索引重叠为 0。只读 Git 比对基准为 `b5d413302496e35679dab5f8e91e42c2463d33d9`。未提交工作目录的散列和已经存在的 13 个编号单列在回执中。

根集成可读取 `delta-after-first/review.json` 填入原来源编号 `SRC-JD-8R-OMRE314063-D1-EU`。每个条目的 `code_branches` 保存码对应的中文正文，`code_evidence` 保存其独立页、条件与原句，`hierarchy_components` 保存经核的目录关系。原书第 419 页外层章题用 VCI，内表题和实列代码均用 VLC，保留每个实际发报码的前缀。PTI 与 PTP 分别绑定 AutoPowr 和 PowerShift。代码不同的操作条件须逐码执行。

离线审包共跑通 2,655 个准确型号正例、4,530 个缺模型/前缀、错误版次/整机号/选装条件等反例。这里记录的是引用门槛和页行核对。这个独立审核过程未调用开发站问答，实际网站检索、入库后的统计及发布由集成方验证。每码的预期返回 ID、处置句及实际物理页均已提供。

## 重复核验

在本目录执行以下命令。默认使用相邻工作目录中已登记散列的 PDF。其他位置可用 `verify_source.py --pdf 文件` 与 `verify_delivery.py --pdf 文件` 指定。用于 PDFMiner/pdfplumber 和 lxml 的解释器可用 `verify_source.py --pdfminer-python 路径` 指定。

```sh
python3 verify_source.py --refresh --render
python3 compile_review.py
"$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3" verify_delivery.py
python3 package_delta.py
python3 chapter_inventory.py
```

第一步重新取厂家目录和原章，从纸面表格独立定位行与物理页，在图像中可查看每一页的表格线与字体。纸面每格同时用 PyMuPDF 和 PDFMiner 核对。第二步据人工按行编写的五个 `rules-*.psv` 生成中文条目，每个处置短语均以本行原文为边界。第三步使用另一套 HTML 解析器和重新读取的 PDF 字形，独立重放来源、部件关系、旧草案去向和逐码条件。第四步对产物散列和原始第一批逐条复查，生成不会重复第一批的增量。重跑时的日期及其他工具正在修改的产品工作目录，仅影响回执的时间和被观察到的本地状态。

`work/` 保存取证过程需要的厂家 HTML、逐行英文和页图，仅用于本地复核。集成所需的中文及短句都在审校文件中。
