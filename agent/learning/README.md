# Agent 回答偏好、轨迹和离线评估

## 对话中的奖励与反馈

`answer-rewards.ts` 在检索、适用范围筛选、安全检查和追问规划完成后，比较原回答与去重版本。检查按内容、证据 ID、数值单位、肯否、选项及顺序进行。步骤只合并相邻且完全相同的重复项，避免漏掉复查。保留全部内容得 6 分，保留非空出处得 2 分，重复项每项扣 1 分，最多扣 4 分。缺漏、增添或改变顺序的候选直接淘汰。同分取原文。没有字数奖励。这道检查只能防止改写时丢失信息，事实仍需回到原件核对。

新旧界面共用本机偏好，按规格、维护、诊断、说明分别计分。一次有帮助给原表达方式加 2 分，需改进扣 2 分。有明确替代方式时给它加 1 分。例如反馈缺条件，会提高下次突出适用条件的优先级。分值按 30 天半衰期衰减，90 天后失效，单项限制在 ±6。同一条回答改选会覆盖旧票，可撤销或清空。浏览器只存最近 160 票。请求只传固定样式枚举，省略时按默认规则处理。详见[交互说明](../../docs/diagnosis-interaction.md)。

设计参考了 [TRL 偏好对](https://github.com/huggingface/trl/blob/971b6fb31417ed367832554b695618930e255ad0/docs/source/dpo_trainer.md#L39)、[组内相对打分与奖励权重](https://github.com/huggingface/trl/blob/971b6fb31417ed367832554b695618930e255ad0/docs/source/grpo_trainer.md#L79)、[OpenRLHF 的奖励与指标分离](https://github.com/OpenRLHF/OpenRLHF/blob/69686e5d108af8dfa7f8bcdbd9b5f741b1591a71/examples/python/reward_func.py#L4) 和 [verl 的按任务评估](https://github.com/verl-project/verl/blob/f46cf8c2efbc6109a33facfcd563931bbd0764c8/docs/preparation/reward_function.rst#L6)。这里借用同一输入比较候选与独立评分的做法。代码没有梯度更新、偏好模型训练或额外模型请求。用户投票不能改变来源核验、维修事实或安全要求。

## 离线轨迹与样例的边界

原有模块沿用 CMU 11-768 第 8、9、11、12 讲的轨迹、奖励和示例选择思路。记录器通过可选回调 `onTrajectory` 输出，默认构建但不保存、不上传。传入 `trajectoryRecording: false` 可关闭构建。记录器不调整诊断结果。

提交的 `data/sft-good-trajectories.jsonl` 使用 6 个 Planner 主题、逻辑链和证据 ID 合成。模拟机型、措辞和读数不能作为维修事实。另行派生训练或评测数据应采用[带来源与审核记录的快照](../../docs/knowledge-handoff.md)，遵守来源、机型和场景隔离规则。反馈、样例和派生记录均不计入正式归档。

## 模块

| 文件 | 作用 |
|---|---|
| `trajectory.ts` | 轨迹类型与构建器。token/成本没测到就记 null，不编；正文脱敏（密钥、Bearer、邮箱、手机号、长十六进制）。不写盘、不发网。 |
| `reward.ts` | 纯函数奖励器 + GRPO 式分组打分。规则与权重写死在文件头：Planner 对错、工具是否绕过、数值是否只引用工具返回、缺信息是否先问、证据冲突是否提示、分步信用分配。总分至少 6 且没有 `GOOD_TRAJECTORY_BLOCKING_FLAGS` 中的任何一项才算好轨迹。 |
| `sft.ts` | SFT 导出器。工具返回不进导出文件：工具回合只留工具名和证据 ID，`train: false`（mask，不计 loss）；只训模型自己的话。导出时校验该约定，违规直接抛错。 |
| `exemplars.ts` | 只读示例加载器（离线/脚本用）。按主题挑奖励分最高的 1–3 条，拼成标明“仅作格式参考、不作故障证据”的提示段。**没有接进线上诊断**，想用必须显式调用。 |
| `synthetic.ts` | 合成数据集构建器：6 主题 × 3 症状 × 3 工具方案 = 54 候选，每条过奖励器，达标才留。 |
| `fileSink.ts` | 可选的本地文件落盘（`createFileTrajectorySink(path)`，JSONL 追加）。只有显式传入时才用；本 PR 没有在生产路径启用它。 |
| `data/` | 提交的 SFT 数据集与说明。生成命令见 `data/README.md`。 |

## 用法

```ts
import { buildDiagnosticTrajectory, scoreTrajectory, trajectoryToSftExample } from './agent/learning';

// 1. 记录（诊断服务里已接好，见 server/diagnosis/service.ts 的 onTrajectory）
const trajectory = buildDiagnosticTrajectory({ question, plannerTopic, toolCalls, answer, ... });

// 2. 打分（离线，需要 ground truth 才有意义）
const breakdown = scoreTrajectory(trajectory, { expectedTopic: 'fuel', expectedTools: ['search_knowledge', 'fault_chain'], expectedCauseText: '...', infoMissing: true });

// 3. 导出（只导出好轨迹）
import { exportSftDataset } from './agent/learning';
const jsonl = exportSftDataset([trajectoryToSftExample(trajectory, breakdown.total)!]);

// 4. 示例（离线脚本用，不接线上）
import { loadSftDataset, selectExemplars, buildExemplarPromptSection } from './agent/learning';
const section = buildExemplarPromptSection(selectExemplars(loadSftDataset('agent/learning/data/sft-good-trajectories.jsonl'), { topic: 'fuel' }));
```

生成数据集：`node --import tsx scripts/generate-sft-dataset.ts`

测试：`tests/agent-learning.test.ts`（轨迹、奖励、分组、导出、示例、服务集成）。

## 现场追问与逐轮评测

`consultation.ts` 的 `rankQuestions` 在每轮按安全前提、已答、说不清和重复问法筛选专家给出的候选。优先问能区分两种情况的问题，分数相同时沿用原顺序。候选用完就收束，现场选择不读离线评分或用户投票。

离线的 `reviewConsultationTurn` 需要评测方逐轮给出期望证据、危险性、应记住或撤回的线索。逐项检查是否漏报危险、未核验引用、越范围判断、忽略改口、重复提问或一次追问多项。所有检查均通过才算合格。轨迹评测可另给 `expectedEvidenceIds` 和量值约束。工具失败、证据范围错、单位或范围不一致、多步返回无法定位都不能靠其他得分放行。测试见 `tests/agent-consultation.test.ts`。

GitHub Actions 的检查摘要从已有校验与 Node 测试事件生成，分别显示正式条数、距目标条数、通识条数，以及问诊、知识检索和其他测试结果。摘要只用汇总数字与固定文案，不写用户描述。原校验与退出状态仍生效。
