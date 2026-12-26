# AgriDx 架构与维护

> 本文说明当前 `main` 的模块职责和数据流。按任务找文件见[仓库地图](README.md)，启动和提交见[贡献指南](../CONTRIBUTING.md)。新增模块或改变数据流时同步更新本文和仓库地图。

当前 V4 主线延续 React、Vite 和 Express。浏览器经 API 进入服务端；诊断服务组织会话、来源检索、规则决策和外部模型或本地答复。

静态开发预览通过 `scripts/build-dev-preview.mjs` 把已验证快照编译为按摘要寻址的目录、点云和检索分片。构建插件只为开发预览接入浏览器工作线程及分片读取器，常规服务端照常加载完整快照。两条路径共用诊断服务、机型适用性检查、评分与证据引用逻辑。参见[开发预览](deployment/dev-preview.md)。

## 模块职责

Agent 的设计口径见[共同指南](agent-development.md)。LLM 供应商在 `server/llm/`，诊断记忆在 `server/memory/`，规划内核在 `agent/planner/`。有设备会话的 Node 聊天请求可经 `server/diagnosis/plannerIntegration.ts` 恢复检查点并处理用户观察。工具注册与执行位于 `agent/`；主答复走普通生成或本地证据路径，`AGENT_LOOP=shadow` 才会在答复后运行可选的只读影子循环。默认不运行工具循环，`AGENT_LOOP=main` 也不会接管主答复。

| 位置 | 职责 |
| --- | --- |
| `src/pages/` | 路由页面、布局、文案与交互呈现 |
| `src/features/chat/` | 会话状态、请求生命周期、历史存储、健康状态 |
| `src/features/telemetry/`、`src/hooks/useTelemetry.ts` | 仿真协议校验、共享SSE连接、有界历史缓存和降采样；页面仅消费hook，详见[遥测协议](telemetry.md) |
| `src/features/knowledge/catalog-api.ts` | 知识目录请求与响应解析 |
| `src/lib/api-client.ts` | HTTP/JSON 边界、错误与 AbortSignal |
| `shared/chat.ts`、`shared/knowledge-catalog.ts` | 前后端协议纯类型，不导入服务端实现或密钥 |
| `server/app.ts` | 注入运行依赖，装配 Express 与 API；每个实例独立限流状态 |
| `server/routes/` | HTTP 路由、请求参数与响应状态，不承担模型回退算法 |
| `server/diagnosis/` | 对话输入校验，协调上下文、知识检索、提示词与模型/本地答复 |
| `server/knowledge/` | 原有索引、适用范围过滤、多轮上下文、目录和证据回复 |
| `agent/planner/`、`server/diagnosis/plannerIntegration.ts` | 规则规划、观察反馈与设备会话接入，见[Planner](planner.md) |
| `agent/` | 工具定义、注册、执行与可选影子循环，见[工具执行](../agent/README.md) |
| `server/llm/` | 供应商协议、配置、超时和双模型顺序回退 |
| `server/memory/` | 诊断记忆的上下文、存储与路由（见[诊断记忆](diagnostic-memory.md)） |
| `src/features/updates/` | 客户端版本检查与自动更新提示（见[自动更新](deployment/automatic-client-update.md)） |
| `src/pages/ShowroomPage/`、`ExhibitionPage/`、`HomePage/`、`ModelPage/` | 农田展场、园区、经典首页与模型工坊；路由及按需加载入口见 [src/app.tsx](../src/app.tsx) |
| `server/config/`、`server/runtime.ts` | 读取环境、初始化知识索引与运行依赖 |
| `server/http/` | 安全头、限流、JSON 错误、前端托管及监听/退出 |
| `scripts/` | 跨平台检查、构建、测试和已提交工作分支同步 |

## 请求链路

```mermaid
flowchart LR
  Page[诊断页面] --> Session[会话与 API 客户端]
  Session --> Route[HTTP 路由与输入校验]
  Route --> Diagnosis[诊断用例]
  Diagnosis --> Knowledge[上下文与适用范围检索]
  Knowledge --> Provider[LLM 路由或本地证据答复]
  Provider --> Protocol[含来源的统一响应]
  Protocol --> Session
```

页面只调用前端客户端，不直接引用 `server/`。协议类型放在 `shared/`；浏览器接收的数据仍需运行时校验，TypeScript 类型不能替代输入验证。会话恢复沿用原存储键，跳过未完成的 loading/error 消息；发送保留最多 20 条历史，用户问题上限 2,000 字。取消等待与清空会话使旧请求失效，不让迟到的响应污染新对话。

HTTP 路由只做传输边界；诊断用例保留来源编号、定位、手册版本与适用范围，不将模型通用分析或品牌匹配当作确诊。知识原件和索引不随架构整理改写；修改知识时继续遵守其目录规范。

仿真监测独立经过后端生成器 → SSE/history → 前端校验存储 → useTelemetry → PartsStudio懒加载部件指标/趋势面板。连接在最后观察者离开后释放，原生重连有游标，历史请求有取消与超时，重启清除旧run。静态开发预览以独立`unsupported`能力状态明示服务不可用，保留仿真标记但不提供无效重试或永久等待控件，不生成替代数据。仿真不进入检索、诊断记忆、覆盖或质量统计，也不是供诊断Agent使用的工具；LLM、Memory与Planner行为不变。

场景GET/POST是独立仿真控制边界：同站检查、1KiB JSON及既有限流，runId/revision保护并发，成功后新建同种子的仿真会话并向原SSE订阅发布，不进入设备写入或Agent工具循环。控制范围为当前服务的共用场景；PartsStudio部件面板通过同一hook提供人工选择、循环及回到基线，显示共享范围和清旧曲线说明。控件仅依照采样确认场景，迟到/冲突/未确认请求不会自动重写；仿真告警联动及旧工作台迁移仍需分别验收。

客户端场景方法在遥测store集中校验元数据、串行写请求和12秒取消；HTTP成功/冲突元数据不覆盖SSE测量。换run广播可能先于POST回执，需保留这条控制；连接显式重试或最后订阅离开则取消。生产选择器只消费hook，不新增Agent工具或自动重试循环。同一面板的仿真告警列表也消费已校验的流，不重算阈值；目录范围不匹配时停止展示，过期样本明示，空列表不推断实车状态。人工点击仅传已核对的结构标识和样本时间，PartsStudio关闭旧示例层、选择/聚焦结构并复用既有知识详情；新增静态仿真材质与旧faultPartId分离，保留手机描边设置和二维降级。导出副本添加结构限制及仿真水印，不发送读数到检索、诊断或记忆。

3.6.0 的 `server/diagnosis/router.ts` 在一次已完成的检索结果上执行无副作用决策；`service.ts` 复用结果生成本地或 AI 答复。覆盖标签与检索文本在知识导入时计算，短期缓存只保存公开静态片段；来源、限制和正文按完整块计入上下文预算。安全降级、必要追问、可靠来源和原始分数的边界及性能验收见[诊断路由说明](diagnosis-router.md)。

## 系统上下文

### Agent执行边界

当前服务围绕一次主要检索复用结果，按规则选择本地、追问、安全或AI路径；`answerGuard.ts`检查AI输出，结构化答复见[诊断交互](diagnosis-interaction.md)。它是代码规则门，不是独立评估Agent。前端展示、HTTP边界、规划决策、工具执行及持久化继续分层；共享协议放`shared/`，不由页面直接调用服务端实现。

后续新增工具注册或多步执行时，先在诊断用例层明确行动与观察、预算、停止及降级，不把决策塞进HTTP路由。新增持久任务时，将检查点和等待事件与对话文本分开，通过既有归属/事务边界恢复；详细设计及验收要求见[Agent指南](agent-development.md)。这些是后续扩展要求，当前尚未提供通用任务调度或MCP工具服务。

```mermaid
flowchart LR
  Browser[浏览器：农机工作台与三维分包] --> Express[Express API]
  Express --> Snapshot[知识快照：归档 + 通识 + 层级]
  Express --> LLM[双模型回退 / 本地证据答复]
  Express --> Memory[诊断记忆]
  GitHub[main CI 通过] --> Dev[Development preview 开发站]
  GitHub --> Tencent[Tencent production 正式站控制器]
```

前端三维依赖由 `vite.config.ts` 拆为 `three`、`r3f` 与 `postfx` 分包；辉光仅宽屏且未开启减少动态时加载。

## 知识数据链路

```mermaid
flowchart LR
  Raw[原始说明书] --> Md[整理后 Markdown]
  Md --> Index[entries.jsonl / sources.json / hierarchy.json]
  TK[docs/tractor-knowledge 通识索引] --> Snapshot
  Index --> Checks[校验索引.py / knowledge_quality.py / 语义去重.py]
  Index --> KbVer[kb-version.json 内容哈希]
  Checks --> Snapshot[服务端快照]
  Snapshot --> Retrieval[检索与目录]
```

`kb-version.json` 记录知识库独立版本（`YYYY.MM.N`）与内容哈希，`npm run verify` 校验；`/api/knowledge/catalog` 返回 `kbVersion`。语义去重（`语义去重.py`）只出候选报告，`语义预审.py` 做模板折叠、分级与可选离线 AI 预审，人工决定写入 `dedup-review.jsonl`，工具不删除、不改写条目。详见[统一知识目录](knowledge-library.md)、[知识质量](knowledge-quality.md)、[语义候选](knowledge-semantic.md)。

### 用同一视角绘制分组、粒子和拾取区域

知识库使用一个图谱视图。分组锚点、GPU 粒子、二维画布回退与点击坐标共用视角和局部放大投影。点位由知识编号和分组生成，实时动效不添加占位粒子。拖动暂停自动运镜，按需重绘少量标注。绘制循环只改标注的位移与可见性，不测量布局。视口外停绘，手控仍受摄像头开关与页面可见性约束。惯性由最后的有效位移和时间决定，暂停或新的控制会清除余量。

构建服务端检索索引时，同一快照内相同的适用范围字符串只保留一份，手册编号按版次解析一次。来源编号的解析结果按来源对象弱引用缓存，核对版次后才复用。原件、适用机型、证据页和审核状态按主记录或分册分别核验。

## 版本与发布链路

`npm run version:update` 同步项目版本、批次与 CHANGELOG 骨架；`check:version` 校验一致性、现行版本上限（见版本规则）及最新日志节的批次 ID、更新类型与验证。知识内容变化另运行 `node scripts/kb-version.mjs --bump`。PR 合入 main 且 CI 通过后，开发站与腾讯正式站按[开发预览](deployment/dev-preview.md)与[腾讯主干同步](deployment/tencent-production-sync.md)更新；部署结果单独验收。规则见[版本规则](version-policy.md)。

## 初始化与入口

### 共享知识快照

`server/knowledge/snapshot.ts` 是生产知识初始化的统一入口。它一次读取通用 Markdown、归档条目、通识学习资料、来源记录和层级索引，完成全部校验后发布只读快照。`retriever.ts` 的检索和统计、`catalog.ts` 的目录均使用该快照；先调用任一加载入口，后续初始化调用都复用已验证数据，不再重复读取正文和索引。`catalog-data.ts` 只负责从已加载数据构造目录，不执行文件读取。3.5.4起，6000条学习资料与4853条归档共同在知识页搜索和分页浏览。3.10.0起（用户2026-10-22决定），问题未指定品牌／型号时归档与通识统一检索，通识以“通识（无手册页码）”作为证据；指定品牌／型号时只检索匹配归档、不用通识，详见[统一知识目录](knowledge-library.md#通识tk作为证据的检索范围用户2026-10-22决定)；累计和分类口径见[统一知识目录](knowledge-library.md)。

```mermaid
flowchart LR
  Original[知识原件与既有索引] --> Snapshot[统一读取、校验、冻结]
  Snapshot --> Retrieval[检索与来源引用]
  Snapshot --> Catalog[品牌、型号、组件目录]
  Snapshot --> Stats[健康接口知识统计]
```

`loadKnowledgeBase()`、`loadKnowledgeCatalog()`、`getKnowledgeCatalog()`、`retrieve()` 和 `stats()` 保留原有调用入口。目录的 `totals.entries` 现在统计归档与学习合计，并增加两类分项；健康统计保留原归档/检索计数，新增学习数与合计。型号、配置、排放范围、来源编号、章节定位和手册版本继续使用原数据与原筛选规则。快照和返回的目录数据被冻结，防止调用者修改缓存证据。

启动时核对全部来源、层级映射和通识定义，问答可以先用检索索引。首次访问目录时才组装导航树，同一快照内复用。图谱的版本请求直接取已发布快照的知识版本、摘要、正式和学习条数，无需构造完整目录。注入旧接口的调用方仍可通过目录读到相同字段。快照切换时，图谱、问答和目录使用同一次发布的数据。

需要进程内重新读取时，显式调用 `reloadKnowledgeSnapshot()`。只有全部读取和校验成功后，才一起切换检索、目录、统计与型号识别；失败会抛出异常并保留上一份可用快照。首次读取失败则阻止初始化，避免提供部分知识。通用 Markdown 的读取错误也按此规则处理，不再跳过损坏文件。独立 `loadArchive()` 默认仍配置型号以保留兼容性；生产消费者应使用快照，隔离测试可传入 `{ configureModels: false }`。

`tests/knowledge-snapshot.test.ts` 验证重复入口的读取次数、证据和目录只读保护、配置隔离、重载成功整体切换及失败时的数据与型号识别回退。浏览器开发预览继续使用既有文件系统替代实现，无新增生产接口。

`server.ts` 是 `npm run dev` / `npm start` 共用入口，依次创建运行依赖、装配 API、挂载开发 Vite 或生产静态前端，再监听端口。初始化读取既有进程环境、根 `.env`、`server/.env`，配置代理后再构造模型实例。健康状态只表明配置是否存在，不表示上游鉴权或连接通过。

`server/app.ts` 的工厂可用于注入本地测试依赖；导入它不读取环境文件、不加载知识库、不监听端口。`server/index.ts` 保留默认 API app 兼容现有调用；直接执行 index/dev 仍提供 API 服务。未知 `/api` 返回 JSON 404，其他页面路径仍使用原有前端兜底。

服务从仓库根目录运行，继续通过 `tsx server.ts` 启动。`build:server` 的 `dist-server/` 是 TypeScript 编译验证产物，未切换到编译 JS 的生产入口。线上部署仍按已有资料另行验收；本轮仅本地检查和 GitHub 工作分支保存。

#### 重复字段与版次

构建检索索引时，同一快照内逐条校验后，共享内容完全相同的机型列表、路径、审核状态和适用条件。共享列表已冻结。不同快照、独立读档和错版重试互不借用数据。整机号范围允许主条目把来源的上界收窄。分册证据独立解析来源和机型，不继承其他手册的整机号区间。

对照两个印次的长表时，分册可用 `同主表检索键#` 加主表完整查值条件的 SHA-256。只有唯一主表查值行、机型子集、手册号、原件页数及摘要都核实后才可展开，且只复用检索条件。分册的答案、适用范围和页码仍从该册取。查值条件增删一档也须重新复核。

#### 前后轮距与不同印次

图表查值按轮胎标记、车桥、轮辋、位置、机型和版次匹配。检索索引把同一读数的分册证据绑定到原条目，只有展开的一份证据参与回答。按机型限制物理页和印刷页时，返回副本，避免改动共享快照。浏览器分片检索和服务端使用同一套查表与状态判定。

从目录查阅已核验机型资料时，前端只携带原编号、所选来源与已选配置。服务端用当前索引重新读取正文，核验编号与来源、机型、配置、状态、页码及适用范围。引用仅供查阅。任意追加的现场问题均回到诊断分流。

## 开发与检查

推荐 Node 24（`.node-version`），最低 Node 22.19.0，npm 10 及以上。Windows PowerShell 用 `npm.cmd`。

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd run verify
```

`verify` 依次检查 package/lockfile/README/最新日志版本、知识库版本哈希、前后端与 Vite 配置类型、全部回归测试、Lint 和完整前后端构建；任一步失败即停止。`build` 同时构建前端与后端；保留 `build:client`、`build:server`、`test`、`typecheck` 和 `lint` 单独入口。构建与测试明确调用本地 Node CLI，无需 Bash 或 PATH 中的 vite/tsx。

锁文件补齐各平台可选依赖，现有依赖版本保持。如果本机镜像元数据不全，使用 `npm.cmd ci --registry=https://registry.npmjs.org` 完成本次安装；不修改用户全局 npm 设置。

CI 在 Ubuntu 与 Windows 分别运行相同 `verify`，`ci-verify` 汇总两边结果。它仅持有源码读取权限，不合并 PR、不创建标签或 Release、不部署，也不修改已有仓库规则。

## 协作与同步

从最新 main 建 `codex/` 工作分支；修改后检查 diff，只提交任务文件，版本与日志按最终范围同步。完成提交且工作区干净后运行：

```powershell
npm.cmd run sync
```

同步拒绝 main/master/远端默认分支和 detached HEAD，明确禁用附带标签；不会自动暂存、提交、拉取覆盖或部署。旧 `bash scripts/build.sh` 与 `bash scripts/sync.sh` 转发到同一 Node 实现。暂停的 `cloud-pull.sh` 明确退出，历史服务器准备脚本仅保留作资料，不安排执行。合入前按[贡献指南](../CONTRIBUTING.md)审阅 PR。


### 知识库版次与快照原子发布（3.11.1）

目录的kbVersion在快照初始化时读取一次并随数据代际冻结，HTTP路由不再独立读文件或永久缓存；开发预览携带同一可选公开版本记录。重载失败保留旧数据与旧版本，元数据不可用仍返回null。详见[问题、边界与回归](architecture-snapshot-version.md)。

## 发动机过热认知孪生原型

`/#/cognitive-twin` 复用站点布局，从诊断页进入。`shared/cognitive-twin.ts` 为有界纯函数状态分析，`src/features/cognitive-twin/store.ts` 用独立 IndexedDB 事务保存带 revision 的设备案例事件；页面提供观测、检查、候选依据、人工确认声明和回放。原型不会修改现有诊断服务或公共知识快照。来源、范围和验收见 [原型说明](cognitive-twin-overheat.md)。
