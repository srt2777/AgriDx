# 司稼 · 农机工作台

首页和功能页共用一套导航、字体、表单及交互状态。首页的手册、知识图谱、部件拆解分别采用带拖拉机标识的手册、齿轮点阵和分解轮毂。农田绿表示主操作，金色提示需要关注的信息，风险和错误另有文字与图标。材料图、天气及模型保留各自的数据含义。

![农机工作台](screenshots/home.webp)

## 从目录查到原表

依次选品牌、机型、系统、部件。候选型号按每页 12 项浏览，输入部分型号可过滤。精确型号排在系列之前。选定后按当前范围显示资料，症状查询、系统覆盖和缺口清单按需展开。

![知识库](screenshots/knowledge.webp)

## 从资料到对话

从知识条点「围绕这条资料提问」，确认机型后再发送。对话正文保留参数、单位、条件和处置风险，点击书本图标查看引用。输入框允许换行，Enter 发送，Shift 加 Enter 换行。遇到信息不足的现场描述，优先问当下最能缩小范围的问题。

![连续对话](screenshots/conversation.webp)

| 按机型查阅已核验的表格 | 农机对象与操作入口 |
| --- | --- |
| ![手机查阅](screenshots/entry.webp) | ![手机台账](screenshots/fleet.webp) |

## 修改入口

- [字体与数字](../src/typography.css)和[画布字体](../src/lib/canvas-font.ts)使用现有系统字形，短编号、单位和故障码保持可读。
- [颜色、边框和表面](../src/styles/surface.css)与[控件状态](../src/styles/platform.css)覆盖焦点、禁用、选中、深色和触摸。图表区分数据系列与警示语义。
- [首页插图](../src/pages/ExhibitionPage/FieldArt.tsx)、[页面导航](../docs/modern-navigation.md)、[智能诊断](../src/pages/ChatPage/ChatPage.tsx)、[验证记录](VALIDATION.md)。
