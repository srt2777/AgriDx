# 043　约翰迪尔 8R 驾驶室玻璃清洗泵

[审核增量](delivery/review.json)含 1 个条目、4 个完整码。知识编号为 `KB-JD-8R-EU-D1-DTC-VLC-WASHER-PUMP`，沿用 `SRC-JD-8R-OMRE314063-D1-EU`。

| PDF 原始行键 | 完整故障码 | 原厂说明的中文含义 | 实车对应部件 |
| --- | --- | --- | --- |
| 419.1.21 | VLC 522311.5 | 后窗玻璃清洗泵电流偏低。 | 后窗玻璃清洗泵 |
| 419.1.22 | VLC 522311.6 | 后窗玻璃清洗泵故障。 | 后窗玻璃清洗泵 |
| 419.1.23 | VLC 522312.5 | 前风窗玻璃清洗泵电路电流偏低。 | 前风窗玻璃清洗泵 |
| 419.1.24 | VLC 522312.6 | 前风窗玻璃清洗泵故障。 | 前风窗玻璃清洗泵 |

四行都在物理第 419 页、印刷页 130-36，第 1 表第 21 至 24 行。原表的显示列均为 `Washer System`，两条 `.6` 的说明均只写对应的泵故障。四行均未列故障原因、数值阈值或处理动作。外层章题含 VCI，内表题及实际码格均为 VLC。新增目录部件为 `cab/window-washer-pump`（玻璃清洗泵）。逐码保留前、后侧的英文部件名和三格指纹，报码控制器另引原行 419.1.3。[厂家诊断章 09001faa80bcb4b9](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80bcb4b9.html)

英文欧洲版 OMRE314063 ISSUE D1 封面在物理第 2 页。适用 8245R、8270R、8295R、8320R、8345R，整机序列号自 016001 起。物理第 83 页、印刷页 25-8 分别说明前风窗与后窗清洗装置，后窗标题明确标有 “If Equipped”。每个码按对应侧核对硬件。[前风窗原厂章](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80a0622d.html) [后窗原厂章](https://om-content.apps-prod-vpn.us.e06.c01.johndeerecloud.com/content/manuals/manualbooks/omre314063/omre314063_09001faa80a0622e.html)

整册 PDF 的 SHA-256 为 `8fc6eafd10f84448a0cd62ad34d817fff98d80e85bda102bfcb560b9a3131d3c`，厂家诊断章 HTML 为 `6b0f4a6183efd572eec701dacf661eeba7ab622e7e664c96359d8dc577edd27e`。三章在线均返回 HTTP 200，回执列有各章字节数和 SHA-256。[厂家来源回执](equipment-source/source-receipt.json)

## 去重与反例

核对 wave4 的 `5860491f780747864ec841194d2931c9f28534c8` 和同版工作目录正文，既有 115 条 D1、531 个完整码。4 个候选与既有条目的知识编号、规范化完整码、原行、英文故障说明交集均为零。同一页的选择控制阀回路 VLC 522310.6、喇叭回路 VLC 522620.6 和空调离合器 VLC 1550.6 都有独立的原厂行。

天津 7M-2204 K5 的 `VLC 522311.06`、`VLC 522312.06` 归一化后与 D1 的两条 `.6` 同码。K5 的条目 `KB-JD-7M-K5-DTC-319-11` 有电流异常和联系经销商的说明，其适用型号、市场、版次和原页与本条不同。逐码反例还覆盖仅配另一侧清洗泵、缺设备、误用 VCI、缺前缀、016000、未定市场和未定版次。[逐码样例](delivery/checks.json)

[独立核验结果](delivery/verification.json)记录两个 PDF 阅读器与厂家原章对 12 个表格单元的一致性。24 个正例含五个准确型号的逐码验证及双侧均安装时的 4 例。60 个负例通过。验证范围是本地原件、现库去重和按码引用条件。

## 复核与接入

在 `AgriDx-300k-work` 目录运行以下命令。第一步复用 021 编译器，额外加载本目录的部件锚点与逐码配置。第二步需要 pdfplumber、pypdf 和 lxml，Codex 捆绑的 Python 已包含这些依赖。

```sh
python3 parallel-043/compile_increment.py --rules parallel-043/rules.psv --out parallel-043/delivery
"$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3" parallel-043/verify_increment.py parallel-043/delivery
```

使用整册重建器时，将本增量的单个审核对象追加到既有 115 个 D1 审核对象，将新部件追加到来源审核的 `proposed_hierarchy_parts`。诊断原页为 419，配置证据页为 83。
