# 农机展厅模型

展厅提供 12 台展示模型。工作台和目录使用透明 WebP 预览，打开单台展机时才加载对应的 GLB、Three.js 和本地 Meshopt 解码器。园区保留轻量模型和原有漫游入口。点击“查看精细模型”会切换到单机模式，释放园区画布。

## 建模依据与精度

所有几何体均由 `build_hall.py` 在 Blender 中构造。外形比例参考下表的公开产品资料摘要及项目原有展机清单，没有导入厂商 CAD、第三方模型或商标贴图。部分资料页在当前网络中仅取得搜索摘要。已知尺寸约束只覆盖所列外廓、轴距或行数。零件安装角度、驾驶室内饰、附件与配色为示意，无法确认其与某一出厂序列号逐项一致。请勿据此判断零件互换、拆装次序、扭矩或安全间隙。示意说明不进入正式知识索引。

| 展机 | 对照依据 | 采用的约束 |
| --- | --- | --- |
| A1 东方红 LX2204 | [YTO LX2204 / ELX2404](https://ytocorp.com/5-1-220-240hp-tractor-elx-series.html)、[LX2004 / LX2204](http://product.nongjigou.cn/lunshituolaji/yituodongfanghong/ssw.html) | LX2204 栏，外廓 5.430 × 2.750 × 3.130 m，轴距 2.928 m。前后轮距分别取 1.904 和 2.000 m，均在可调范围内 |
| A2 约翰迪尔 6M-2104(G4) | [OMAL249104](https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/omal249104) 中文版 15SEP2026，编号 `SRC-JD-6M-OMAL249104-100001-CN` | MR47 单轮。轴距 2.800 m，长 5.580 m，宽取 2.806 m，顶板高 3.050 m。前悬挂为示意选装件 |
| A3 雷沃 P7000 | [系列介绍](https://www.lovol.com/news/medianews-detail-1799.htm)、[雷沃 P2404-7V](https://www.lovol.com/m_agricultural/m_pro-detail-848.htm)、[潍柴动力 P2404-7V](https://www.weichaipower.com/eportal/ui?pageId=829777433d50486ea5c023c4fa1af631&articleKey=54fa814e8e7647fabf57ed1111df23ea&columnId=f2e59eb1bc804df09b36526256211092) | 无级变速展机以 P2404-7V 作对照。采用雷沃表的 5.710 × 2.730 × 3.200 m、轴距 2.975 m，前后轮距取 2.000 m |
| B1 沃得 2BF-24 | 项目原有展示记录 | 24 组播种单元，双圆盘开沟器，交错布置。未核实该型号实车尺寸 |
| B2 雷沃 M2004 | [潍柴动力 M2004-5RP](https://www.weichaipower.com/subsidiary/weichaipower/cn/products/agricultural-equipment/tractor/dry-field/2026082922322281054/index.html)、[潍柴产品站 M2004-5RP](https://product.weichai.com/group/product/cn/products/agricultural-equipment/tractor/dry-field/2026051208544727033) | 取潍柴动力 M2004-5RP 同一张表的 5.400 × 2.300 × 3.200 m 和轴距 2.740 m |
| B3 气吸播种机 | [24 行集中供种机具目录](http://manuals.deere.com/omview/OMA110150_19/toc.html) | 24 组开沟与镇压单元，集中种箱和风机布局。未指定制造商 |
| C1 久保田 PRO688Q | [产品页](https://a.nongjitong.com/product/38774.html)、[经销商参数](https://a.nongjitong.com/dealer/jitejx/378489.html) | 履带，开放驾驶台，外廓 5.190 × 2.420 × 2.800 m |
| C2 约翰迪尔 S760 | [约翰迪尔 MY2024 配置资料](https://www.deere.com/assets/pdfs/region-4/industries/government-and-military-sales/contracts/price-pages/agricultural/Combines_Less%20PUKs_01Nov2023.pdf) | 轮式示例，带粮箱、卸粮筒和割台。未核定实际割幅或运输宽度 |
| C3 雷沃谷神 GE80 | [GE80-H 配置表](https://wd.nongji360.com/product/view?id=65468&dmname=shop33531198) | 外廓参考 2.750 m 割幅配置的 6.800 × 3.080 × 3.440 m，其他变型不套用 |
| D1 植保无人机 T60 | [大疆农业规格](https://ag.dji.com/cn/mobile/t60/specs)、[技术支持](https://www.dji.com/cn/support/product/t60) | 最大对角轴距 2.270 m，展开喷洒姿态外廓 2.870 × 3.295 × 0.900 m。几何约束不足以确定真实机臂角和旋翼姿态 |
| D2 导航终端、D3 田间小车 | 项目示例 | 通用终端、接收单元与传感器支杆示意，无特定型号或实测数据 |

### 同型号不同版本

A2 以序列号 100001 起的中文手册为依据。PDF 第 35 页（10-1）核对机架版本与轴距，第 155 页（80-10）核对 540/65R30 和 650/65R42 轮胎组合，第 310 页（500A-1）核对侧面、正面、长宽高与轴距。宽度 2.806 至 3.540 m 取下限，顶高取该后胎配置。轮胎几何按标称规格表达，SRI 不能直接当半径。[OMAL235255 H1](https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/omal235255) 第 123 页（145-1）为另一版本，轴距 2.685 m，长 5.450 m。两册的尺寸分开显示。

A3 的 P2404-7V 两张表轴距一致，潍柴动力表另列全长 5.620 m。P7000 发布资料只说明无级变速平台，不能据此确定全系列尺寸。B2 的潍柴产品站另列轴距 2.730 m，两站未指明差异原因。尺寸问答、资料入口和页面同时限定到对照机型，不能将 M2004-5RP 参数移用到 M2004-6W。这里的产品页是展机比例依据，未计入知识库归档数。

四台轮式拖拉机都先锁定两轴中心，让前后轮分别落地。带配重的三台通过调整前支架长度匹配全长，不对整车纵向拉伸。GLB 解码后逐台核对接地点、轴心位置和标尺。未核定的轮胎轮廓、外饰件、悬挂姿态及所有零件的加工尺寸仍为示意。

有来源的参考尺寸采用模型局部坐标标记，切换后将两个测点纳入相机计算。与 WebGL 同帧投影，正对标线端点、画外、部件聚焦和分解状态不显示测量线。标注反映展机选配，不是对用户实车的测量。没有可靠数值的设备不显示标尺。

## 重新生成

在已具备 Blender 4.3、项目锁定依赖和 Node.js 的环境中，从仓库根目录执行以下命令。可将 `--out` 改为临时目录。部分重建时必须保留同一目录其余模型的 GLB 和 PNG。

```sh
blender --background --factory-startup -t 2 --python-exit-code 1 -P tools/blender/build_hall.py -- --out tmp/hall --models a1 a2 a3 b1 b2 b3 c1 c2 c3 d1 d2 d3 --render --width 960 --samples 32
node tools/blender/pack-hall.mjs tmp/hall
node --import tsx --test tests/hall-assets.test.ts tests/hall-machines.test.ts tests/campus-equipment.test.ts
```

Blender 使用米制坐标，向前为负 Y，向上为正 Z。导出 glTF 后为正 Z 向前、正 Y 向上。压缩脚本对每个缓冲区解码后逐字节比对，保留原始顶点、法线、索引顺序以及 `extras.assembly`。构建结果的 SHA-256 前缀用于资源更新，重新渲染预览时可能因设备与 Blender 版本不同而变化。

## 实现与验收

- 展机及方向选择使用 [Three.js OrbitControls](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/controls/OrbitControls.js)。交互参考 [Google model-viewer 控制器](https://github.com/google/model-viewer/blob/master/packages/model-viewer/src/features/controls.ts) 的手动接管、取景与交互提示。相机适配和部件说明在本项目实现。
- 基于实际顶点和深度计算透视视锥，支持竖屏、长横梁和分解位置。切换视角取方位角短弧，拖动或滚轮可立即接管。暂停环绕时消除残余角速度，页面隐藏或画布离开视口时停止绘制。
- 目录搜索支持全角、大小写、空格和连字符差异。进入问答时仅写入可编辑草稿，资料查询沿用原机型号。原有示例状态和管理人从园区查看。
- 自动测试按模型核对摘要、三角面、部件名称、中英文标签、地面、法线、参考尺寸、播种行数和投影边界。切换 12 台展机、断网重试、减少动态、选部件、暂停与问答跳转还需做浏览器验收。
