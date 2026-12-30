# 4.2 整机与剖面

## 站点入口

在展厅选中约翰迪尔 6M-2104（`/#/?equipment=a2`），切到「精细」，点「打开机罩」。转动机身可以看发动机和散热器的相对位置。点选这两个总成会优先单独显示。切换到整机环境可查看周围的管路、支架与罩壳。

在模型工坊打开鸿鹄 T70（`/#/models?machine=t70`）。拖动「展开」滑块可以比较四个轮端、轮毂、电池舱和车身的相对位置。点选部件后可聚焦、隔离或透视。驱动电机入口指向电驱剖面。需要看柴油发动机联动时，先切换到柴油拖拉机。

从任一模型的「部件剖面」进入对应系统。17 套结构中两台车共用控制板、线束插接件和螺纹连接。可选择总成内的零件、改变展开程度、在整件与剖面间切换，也可把现象带到对话。支持运动演示的部件由 `src/features/sections/catalog.ts` 中的 `movingSections` 指定。

## 精度范围

| 机型 | 网站静止时三角面 | 独立总成 | 可核对的范围 |
| --- | ---: | ---: | --- |
| 6M-2104 | 710,156 | 11 | [OMAL249104 的 MR47 配置](HALL.md#建模依据与精度)。长 5,580、宽 2,806、高 3,050、轴距 2,800，单位为毫米。轮胎按标称尺寸配对。 |
| 鸿鹄 T70 | 861,978 | 14 | 仓库已有分件模型的轮心、相对比例、曲面、部件 ID 和三张贴图。原件没有可核定的实车比例。 |

6M 机罩绕后上缘转动。固定部件、管线、紧固件、发动机附件和散热片用于讲解结构。T70 轮端、灯具、壳体标识和舱盖细节按已有展品拟合。轮毂沿轮轴先从胎圈中分离，保留原始分解向量并用 `inspection_offset` 表示精细版的展示位移。底盘和电池舱在轮胎邻近区域做了让位处理。车顶传感器与原有外壳沿分件接缝嵌合。

用户能从图中观察装配关系。禁止据展示角度、移动路径、螺纹或电路外观推断拆装顺序、检修尺寸、扭矩、引脚、走线或故障结论。判断实际配置要核对铭牌、序列号和对应的维修资料。T70 的公开介绍只支持资料中明确提到的内容。模型不增加知识库归档数。

## 网页加载

- 大厅场景和目录沿用轻量资产。单机画布按需读取一个档位。默认优先精细，省流量、2G、设备内存或核心数偏低时优先轻量。浏览器会话按机型保存主动选择。打开 6M 内部总成链接时先尝试精细版。
- 构建时写出 `shared/inspection-models.json`。请求的短版本标识来自文件 SHA-256。读取时校验文件长度，在可用时比对摘要，按需解码。精细版加载中断时可退回轻量版并手动重试。没有 WebGL 时保留部件说明。
- 同一套顶点可使用两段索引。持续运动超出帧预算才启用较短的一段，停稳后恢复完整几何和阴影。精细版停下后在像素预算内提高采样，避免小字与格栅出现明显锯齿。T70 用着色器提示掠射边缘，无需为整车重复计算轮廓线。
- 站点的 GLB 使用 Meshopt，T70 贴图使用 WebP。需要在通用三维软件中编辑时，可从源网格导出带动画的标准 GLB。独立文件用时间轴演示，站点用交互控制两套姿态。

## 复建和检查

在项目根目录使用现有的 Blender 4.3、Node 和仓库依赖。以下整机命令只生成三维模型。临时目录在仓库外，最后的打包步骤更新两份站点资源和清单。

```bash
out="$(mktemp -d)"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tools/blender/build_hall.py -- --models a2 --precision --rays 96 --out "$out/source"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tools/blender/t70_precision.py -- --rays 64 --out "$out/source"
node tools/blender/pack-precision.mjs "$out/source"
node --import tsx tools/blender/export-exhibits.mjs "$out/source" "$out/edit"
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tools/blender/check_exhibits.py -- "$out/edit"
node --import tsx --test tests/precision-models.test.ts tests/hall-assets.test.ts tests/parts-tractor.test.ts
```

压缩时对解码后的三角形逐面核对索引、朝向和属性。检查脚本重新导入标准 GLB，逐帧检查机罩开启的 48 个位置，抽查 T70 轮毂从胎圈中抽出时的间隙，检查回到整机时各节点的变换。检查只覆盖脚本所列部件和姿态。

以下命令从网页的三维构件导出 17 个剖面的四种状态。原理演示的尺寸无实车比例。Blender 中第 1 帧为组合，第 73 帧为展开。

```bash
for pose in solid cut split split-cut; do
  node --import tsx tools/blender/export-sections.ts "$out/sections" all "$pose"
done
blender -b --factory-startup --disable-autoexec --python-exit-code 1 --python tools/blender/animate_sections.py -- "$out/sections" "$out/blend"
```
