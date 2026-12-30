# 农机展厅模型

工作台和目录用透明 WebP 展示 12 台农机。单机页按需加载对应的 GLB、Three.js 和本地 Meshopt 解码器。实时视图可环绕、测量、分解和选部件。6M-2104 和鸿鹄 T70 使用[双档实时三维模型](INSPECTION.md)，另有 17 套可操作的部件剖面。其他提供相机按钮的展品仍可查看原有产品图。

园区使用从 12 台展机及工坊柴油机生成的简化模型。进入“查看精细模型”会释放园区画布。模型工坊的“联动与拆解”和“整机与部件定位”读取同一个柴油机文件，前者保留 23 个总成、26 个可展开的子件，后者在私有副本上组合成七个系统。鸿鹄 T70 沿用项目已有的分件模型与颜色、法线贴图。用户导入的模型不参加自动分组。

## 田间看车

东方红 LX2204、约翰迪尔 6M-2104、雷沃 P7000 与 M2004 可以从单机页进入农田。`front` 和 `rear` 仍是原有的可拆总成。它们内部的四个轮子（`wheel_fl/fr/rl/rr`）和两片前挡泥板（`fender_l/r`）分别保留独立节点，轮轴不带动挡泥板滚转。导出后，地面与轮距、轴距按最终网格测量。驾驶场景只调整整体比例与朝向。不要把农田内的展车比例和驾驶速度用作实车尺寸或性能依据。

## 建模依据与精度

12 台展机均由 `build_hall.py` 及同目录的 `hall_*.py` 在 Blender 中构造，工坊柴油机由 `build_workshop.py` 单独生成。外形比例参考下表的公开产品资料摘要及项目原有展机清单，没有导入厂商 CAD、第三方模型或商标贴图。部分资料页在当前网络中仅取得搜索摘要。12 台展品提供 48 项标注，覆盖所列外廓、轮组、作业部件或播种行距。零件安装角度、驾驶室内饰、附件与配色为示意，无法确认其与某一出厂序列号逐项一致。请勿据此判断零件互换、拆装次序、扭矩或安全间隙。示意说明不进入正式知识索引。

| 展机 | 对照依据 | 采用的约束 |
| --- | --- | --- |
| A1 东方红 LX2204 | [YTO LX2204 / ELX2404](https://ytocorp.com/5-1-220-240hp-tractor-elx-series.html)、[LX2004 / LX2204](http://product.nongjigou.cn/lunshituolaji/yituodongfanghong/ssw.html) | LX2204 栏，外廓 5.430 × 2.750 × 3.130 m，轴距 2.928 m。前后轮距分别取 1.904 和 2.000 m，均在可调范围内 |
| A2 约翰迪尔 6M-2104(G4) | [OMAL249104](https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/omal249104) 中文版 15SEP2026，编号 `SRC-JD-6M-OMAL249104-100001-CN` | MR47 单轮。轴距 2.800 m，长 5.580 m，宽取 2.806 m，顶板高 3.050 m。前悬挂为示意选装件 |
| A3 雷沃 P7000 | [系列介绍](https://www.lovol.com/news/medianews-detail-1799.htm)、[雷沃 P2404-7V](https://www.lovol.com/agricultural/pro-detail-858.htm)、[潍柴动力 P2404-7V](https://www.weichaipower.com/eportal/ui?pageId=829777433d50486ea5c023c4fa1af631&articleKey=54fa814e8e7647fabf57ed1111df23ea&columnId=f2e59eb1bc804df09b36526256211092) | 无级变速展机以 P2404-7V 作对照。采用雷沃表的 5.710 × 2.730 × 3.200 m、轴距 2.975 m，前后轮距取 2.000 m |
| B1 谷物条播机 | [新明 2BF-24 产品参数](https://www.nongjitong.com/product/jcxinming_2bf-24_seeder.html) | 工作状态 2.740 × 4.200 × 1.250 m。24 行双圆盘开沟器，行距 150 mm，按 24 个行距计工作幅宽 3.600 m，地轮直径 900 mm |
| B2 雷沃 M2004 | [潍柴动力 M2004-5RP](https://www.weichaipower.com/subsidiary/weichaipower/cn/products/agricultural-equipment/tractor/dry-field/2026082922322281054/index.html)、[潍柴产品站 M2004-5RP](https://product.weichai.com/group/product/cn/products/agricultural-equipment/tractor/dry-field/2026051208544727033) | 取潍柴动力 M2004-5RP 同一张表的 5.400 × 2.300 × 3.200 m 和轴距 2.740 m |
| B3 气吸播种机 | [约翰迪尔 1795 · 24Row20，PDF 第 1376 页](https://www.deere.com/assets/pdfs/region-4/industries/government-and-military-sales/contracts/price-pages/agricultural/Seeding_Jan_2022.pdf#page=1376) | 24 行。20 英寸行距折合 508 mm。首末行中心距为 23 个行距，合 11.684 m。折叠尺寸未知 |
| C1 久保田 PRO688Q | [产品页](https://a.nongjitong.com/product/38774.html)、[经销商参数](https://a.nongjitong.com/dealer/jitejx/378489.html)、[割幅表](https://www.nongjitong.com/dealer/2012/222102.html) | 履带，开放驾驶台，割幅按 2.020 m 示例，外廓 5.190 × 2.420 × 2.800 m |
| C2 约翰迪尔 S760 | [巴西版选配](https://www.deere.com.br/pt/colheitadeiras/s%C3%A9rie-s/)、[S 系列第 22 页](https://secure.viewer.zmags.com/static/production.zmags/YK0_pdf_60ad328010cdaf9debe5d938e65347a4#page=23) | 35 英尺名义割幅折合 10.668 m。喂入宽度 1.397 m，脱粒滚筒长 3.124 m、直径 762 mm。通行宽度需按实车核实 |
| C3 雷沃谷神 GE80 | [GE80-H 配置表](https://item.nongji360.com/d/65468) | 外廓参考 2.750 m 割幅配置的 6.800 × 3.080 × 3.440 m，其他变型不套用 |
| D1 植保无人机 T60 | [大疆农业规格](https://ag.dji.com/cn/mobile/t60/specs)、[T60 / T25P 手册 v1.0，PDF 第 69 页](https://dl.djicdn.com/downloads/t60_t25p/20240118/T60_T25P_%E7%94%A8%E6%88%B7%E6%89%8B%E5%86%8C_v1.0_%E4%B8%AD.pdf#page=69) | 4 个电机、每副桨 2 片叶片，最大对角轴距 2.270 m。展开喷洒外廓为规格表数据，静止时的机臂角和叶片方位只作示意 |
| D2 导航终端 | [FJDynamics AT2 规格](https://agriculture.fjdynamics.com/products/fjd-at2-auto-steer-system-specs) | 控制终端 275 × 180 × 40 mm，接收机 162 × 64.5 mm。均按各自外壳坐标测量，不含安装支架 |
| D3 田间小车 | [Clearpath Husky A300 Observer 尺寸表](https://docs.clearpathrobotics.com/docs_robots/solutions/husky_a300_observer/) | 外廓 990 × 698 × 1,074 mm。轴距 512 mm，轮距 566 mm，名义胎径 336 mm，底部离地 130 mm。传感器与支杆示意 |

### 同型号不同版本

A2 以序列号 100001 起的中文手册为依据。PDF 第 35 页（10-1）核对机架版本与轴距，第 155 页（80-10）核对 540/65R30 和 650/65R42 轮胎组合，第 310 页（500A-1）核对侧面、正面、长宽高与轴距。宽度 2.806 至 3.540 m 取下限，顶高取该后胎配置。轮胎几何按标称规格表达，SRI 不能直接当半径。[OMAL235255 H1](https://techinfo-omview.apps-prod-vpn.us.e06.c01.johndeerecloud.com/omview/omal235255) 第 123 页（145-1）为另一版本，轴距 2.685 m，长 5.450 m。两册的尺寸分开显示。

A3 的 P2404-7V 两张表轴距一致，潍柴动力表另列全长 5.620 m。P7000 发布资料只说明无级变速平台，不能据此确定全系列尺寸。B2 的潍柴产品站另列轴距 2.730 m，两站未指明差异原因。尺寸问答、资料入口和页面同时限定到对照机型，不能将 M2004-5RP 参数移用到 M2004-6W。这里的产品页是展机比例依据，未计入知识库归档数。

B1 过去标作“沃得 2BF-24”。同号机具存在不同制造商，展品改用有尺寸资料的新明示例。B1、B3、C2、D2 和 D3 的对照配置只约束表中列出的结构。展厅问答带上具体配置及其来源，原有机型资料和用户草稿保留原义，不把示例尺寸写回手册。两台播种机的行距标记取中间相邻两行的中心，点击后放大这一对，避免整幅 24 行时看不清刻度。

割刀的双尖刀片、固定护刃器和压板参考约翰迪尔的 [635FD 割台部件图](https://www.deere.com/assets/pdfs/common/qrg/rpg-635fd-cutting-platform.pdf)和[四英寸切割系统刀片表](https://jdparts.deere.com/partsmkt/unsecured/document/english/pmac/43668_QuickRefSheetForKnifeSections.htm)。35 英尺是这台展机的名义割幅。示意排列不代表某一序列号的供货组合。模型无法确定刀片齿数、实际配套割台或零件号。条播机和气吸播种机上的双圆盘、限深轮与镇压轮只按各自的展示配置布置。轮毂紧固件和轴承盖用于辨认部件关系。B1 独立停放时支脚放下，托板与地轮、镇压轮的最低点位于同一平面。

四台轮式拖拉机都先锁定两轴中心，让前后轮分别落地。带配重的三台通过调整前支架长度匹配全长，不对整车纵向拉伸。GLB 解码后逐台核对接地点、轴心位置和标尺。未核定的轮胎轮廓、外饰件、悬挂姿态及所有零件的加工尺寸仍为示意。

有来源的参考尺寸采用模型局部坐标标记，切换后将两个测点纳入相机计算。与 WebGL 同帧投影，正对标线端点、画外、部件聚焦和分解状态不显示测量线。标注反映展机选配，不是对用户实车的测量。没有可靠数值的设备不显示标尺。

## 材质和光照

- 车身采用曲面机罩、独立的通风格栅和灯罩。驾驶室的玻璃、密封条、座椅、后视镜、踏板与工作灯分别建模。轮胎分开处理胎侧、轮缘、胎块和螺栓。只有核实过规格的轮胎才按标称尺寸对照。
- `hall_studio.py` 使用 Cycles 的面光源和透明接影面。网页端用相同的构图方向、AgX 色调映射、反射光板和由零件顶点生成的接地阴影。每个顶点在装配状态下从外半球采样，用顶点色保存静态遮蔽。分解和隔离部件时降低遮蔽强度，露出原来在机罩内的表面。选中件用视线掠过的边缘提示，保留零件的漆色和金属反光。
- 浏览器在持续移动超出帧预算时切换到同一组顶点的简化索引，停稳后恢复完整几何。单机画布较小时，在停稳帧额外采样来减轻格栅、轮圈和车标的锯齿，移动时恢复正常分辨率。完整模型的索引可重排，打包时按三角形朝向和顶点映射检查解码结果。法线采用八面体编码，遮蔽以灰度保存。园区的合并网格另存每台来源文件的摘要、基准点和比例。选中展机后延迟加载一台精细整机，沿用原展台的基准点和拨禾轮相位。离开展台会取消请求或释放整机。节省流量模式和 2G 环境保留合并模型。
- 6M-2104 和鸿鹄 T70 的画布可切换轻量与精细。原有产品图查看器用于其他机型。缩放时以两指中点为中心，放大后支持拖动。
- 展厅示例、铭牌参考和维修依据三者分开。展机展示所用的颜色、灯光、模拟状态、天气和路线不进入 Agent 的已核验维修资料。

## 重新生成

在已有 Blender 4.3、项目锁定依赖和 Node.js 的环境中，从仓库根目录执行以下命令。部分重建时保留同一目录的其他原件。工坊的中文标记使用 Noto Sans CJK Bold，可用 `--cjk` 指定现有字体文件。

```sh
blender --background --factory-startup -t 3 --python-exit-code 1 -P tools/blender/build_hall.py -- --out tmp/hall --models a1 a2 a3 b1 b2 b3 c1 c2 c3 d1 d2 d3 --render --width 1920 --samples 320 --rays 56
node tools/blender/pack-hall.mjs tmp/hall

blender --background --factory-startup -t 2 --python-exit-code 1 -P tools/blender/build_workshop.py -- --out tmp/workshop --rays 56
blender --background --factory-startup -t 2 --python-exit-code 1 -P tools/blender/build_workshop.py -- --out tmp/workshop --poster-only --width 1920 --samples 320
blender --background --factory-startup -t 2 --python-exit-code 1 -P tools/blender/build_workshop.py -- --out tmp/workshop --poster-only --split --width 1920 --samples 320
node tools/blender/pack-workshop.mjs tmp/workshop

blender --background --factory-startup -t 2 --python-exit-code 1 -P tools/blender/render_t70.py -- --out tmp/t70 --width 1920 --samples 320
blender --background --factory-startup -t 2 --python-exit-code 1 -P tools/blender/render_t70.py -- --out tmp/t70 --width 1920 --samples 320 --split
node tools/blender/pack-t70.mjs tmp/t70
node tools/blender/pack-tour.mjs
node --import tsx --test tests/{hall-assets,hall-machines,campus-equipment,tour-assets,product-render,workshop-assets,studio-light,studio-rendering,integrated-engine,field-fleet,showroom-tractor,showroom-finish,showroom-physics,packaged-model}.test.ts
```

先打包展机与工坊的完整模型，再打包园区。展机和工坊都从同一渲染结果输出两个版本。加载时用预览图，打开产品图或分解图才读取高清图。长条总成的默认视角按中心区域取景。条播机排种单元和割刀可切换到单独查看，显示整排。开沟器和镇压轮从侧面开始，行距仍从后方读取。渲染前对照机罩曲面，从正前方和光轴方向检查反射碗和灯圈的可见性。园区中的 12 台展机和中央柴油拖拉机保留简化前的原点、缩放比例与转轴。换用完整模型时复用这些数据，确保轮胎接地，拨禾轮转动相位连续。浏览器按文件摘要区分版本，下载后还会检查 GLB 文件头和长度。在支持 Web Crypto 的环境里校验摘要。缓存失效时可重新获取，切换展品或退出时取消尚未完成的下载。

历史 T70 预览图脚本读取仓库中未压缩的分件源文件及对应的分解向量。精细版的复建见[整机与剖面](INSPECTION.md#复建和检查)。先校验源文件与部件名称，整机与分解图各自取景。渲染更新预览图和高清图，原有模型保持不变。田间视图与模型工坊复用同一套 14 个分件。前轮转向时轮圈与轮胎共同转动。参见[田间操作与取景](../../src/pages/ShowroomPage/SHOWROOM-NOTES.md)。

工坊的柴油机为教学样机，发动机联动用六组曲柄连杆展示活塞相位。联动视图不用于判断实车点火顺序或正时。用户打开联动或剖面后才切换到内部结构。七系统的定位和部件分解沿用同一套坐标。

展机在 Blender 中沿负 Y 前进、正 Z 朝上，导出后是正 Z 向前、正 Y 向上。工坊保留原有的正 X 向前约定。照片视角按最终顶点取景，不沿单轴拉伸成图。

调整反射光板之后，在本地 Vite 开发页控制台运行 `await (await import('/tools/blender/bake-reflections.ts')).saveStudio()`，将生成文件放回 `src/lib/studio-reflections.bin`。没有兼容解压能力或资源不可用时，浏览器可用相同的光板程序生成环境贴图。仅改变展机时无需重建光板。

## 实现与验收

- 展机及方向选择使用 [Three.js OrbitControls](https://github.com/mrdoob/three.js/blob/dev/examples/jsm/controls/OrbitControls.js)。交互参考 [Google model-viewer 控制器](https://github.com/google/model-viewer/blob/master/packages/model-viewer/src/features/controls.ts) 的手动接管、取景与交互提示。相机适配和部件说明在本项目实现。
- 基于实际顶点和深度计算透视视锥，支持竖屏、长横梁和分解位置。切换视角取方位角短弧，拖动或滚轮可立即接管。暂停环绕时消除残余角速度，页面隐藏或画布离开视口时停止绘制。选中机架、驾驶操纵区、地轮传动或脱粒滚筒时，根据机型和分解状态显示被遮挡的部件。外部件优先选能看清其装配位置的角度。
- 目录搜索支持全角、大小写、空格和连字符差异。进入问答时仅写入可编辑草稿，资料查询沿用原机型号。原有示例状态和管理人从园区查看。
- 自动测试按模型核对摘要、三角面、部件名称、中英文标签、地面、法线、参考尺寸、播种行数和投影边界。浏览器另测切换 12 台展机、断网重试、减少动态、选部件、暂停与问答跳转。验收范围见[产品渲染与交互验收](../../docs/research/2026-12-29-product-gallery.md)和[上一批检索与展机验证](../../docs/research/2026-12-29-agent-gallery-validation.md)。
