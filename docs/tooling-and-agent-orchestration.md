# Personal OS 工具封装与多智能体编排设计

**设计草案 v1 · 基线 [上游 main 的 8de0485](https://github.com/Alexstraza-0126/Personal-OS/tree/8de0485f0db956451850de29f5e22505ae7534b7)**

先将各业务模块的能力封装为可独立测试的工具，用单个 Agent 验证跨模块任务。再引入管家和专业 Agent，沿用同一套工具、数据范围和确认流程。本文记录设计决策与拟议接口，未修改运行逻辑。

## 1. 从一个用户需求出发

> 帮我查一下软件工程最近一次作业要交什么，看看有没有登记过。如果还没登记，帮我安排时间，先给我看看。

目标是让用户看到有依据的作业要求、查重结果和可确认的时间安排。只查资料时不读取日程，生成方案后不自动创建任务。用户只和管家对话。

本版采用 **B 方案（需求驱动）**。专业 Agent 缺少信息时向管家声明缺失字段，由管家决定查询其他领域、复用已有结果或追问用户。专业 Agent 不指定其他 Agent，不互相调用，也不自行扩大授权。

知识库只有一个，覆盖已启用、可访问且已扫描的来源。提问无需选择目录。模型先看到简短的内容概览，按需检索已解析的正文、补读命中片段，或直接回答概览问题。

## 2. 现有基础与需要补齐的接口

| 现有代码 | 复用方式 | 需要新增的部分 |
| --- | --- | --- |
| [规划事实契约](../shared/contracts/planning-facts.ts)与[模块注册](../application/module-registry.ts) | 沿用 `calendar.facts`、`tasks.facts` 的只读注册和联合读取 | 通用工具描述、输入与输出校验、身份和资源授权 |
| [规划上下文策略](../modules/assistant/planning/context-policy.ts)与[桌面读取适配器](../modules/assistant/planning/service/desktop-context-reader.ts) | 保留意图约束和同批数据版本校验 | 在查询前限定资源，在返回前裁剪字段 |
| [模型请求](../shared/ai-provider/ai-json.ts)与[桌面宿主](../desktop/main.cjs) | 保留普通 JSON 请求、取消和已有业务命令 | 支持函数定义、工具调用、按调用编号配对的结果及显式 JSON 兼容模式 |
| [对话入口](../modules/assistant/send-turn.ts)与[首页](../app/page.tsx) | 复用追问、草案、部分确认、取消和冲突处理 | 将业务计算和 UI 操作分离，允许工具在没有页面状态时执行 |
| [桌面桥接](../desktop/preload.cjs) | 通过明确的业务接口读取事实和提交变更 | 只暴露经审查的工具，禁止把全部 IPC 方法交给模型 |

[PR #8](https://github.com/Alexstraza-0126/Personal-OS/pull/8) 中的模型适配器、知识库三项工具和调用循环可供评估。基线未包含该 PR。本设计不依赖其合并，也不决定该 PR 的评审处理方式。

## 3. 先建立工具系统

### 3.1 模块分工

| 拟议位置 | 责任 |
| --- | --- |
| `shared/tools/` | 定义工具契约、权限标识、返回类型和校验规则 |
| `shared/ai-provider/` | 将不同模型的函数调用和 JSON 输出转换为相同的调用请求 |
| `modules/<module>/tools/` | 业务模块维护参数转换、领域规则和最小返回字段，通过模块公开入口导出 |
| `application/tool-runtime/` | 注册、发现、授权、执行、限时、取消和审计 |
| `application/agent-runtime/` | 后续实现 Agent 注册、任务路由、执行状态、依赖和重试 |
| `modules/assistant/agents/` | 管家与各专业 Agent 的独立系统提示词、工具上限、模型配置和上下文预算 |

工具注册与 Agent 注册分开。每个工具只定义一次，多个角色可按不同范围复用。涉及本地数据的最终校验由 Electron 主进程或其可信业务服务执行。Renderer 负责展示、输入和用户确认，不直接操作数据库或加载私有服务。

### 3.2 工具契约

下面的类型描述设计边界。工具注册时应拒绝重名、缺少权限声明或缺少输入输出约束的定义。

```typescript
interface ToolDefinition<I, O> {
  name: string;
  description: string;
  owner: string;
  version: number;
  inputSchema: JSONSchema;
  outputSchema: JSONSchema;
  effect: 'compute' | 'read' | 'propose';
  requiredPermissions: readonly string[];
  timeoutMs: number;
  execute(input: I, context: ToolContext): Promise<ToolResult<O>>;
}

type ToolResult<T> =
  | { status: 'success'; data: T }
  | { status: 'needs_input'; requiredFields: string[]; reason: string }
  | { status: 'proposal'; proposalRef: string; summary: string }
  | { status: 'error'; code: string; message: string; retryable: boolean };
```

模型仅接收当前可用工具的名称、用途、输入约束及返回值语义。Runtime 绑定执行身份、档案、任务范围、截止时间和取消信号。模型参数不能覆盖这些字段。工具返回前校验结构、裁剪内容和错误详情，避免传播完整档案、本地路径或无关的历史记录。

### 3.3 按实际副作用划分权限

| 级别 | 能力 | 边界 |
| --- | --- | --- |
| L0 计算 | 给定数据上的时长、冲突和营养计算 | 仅处理已获准的输入。需要主动取数的包装函数还须获得对应读取权限 |
| L1 读取 | 查询日程、任务、资料和统计信息 | 限定资源、时间、字段、条数及允许接收结果的对象 |
| L2 提案 | 生成任务、日程、复盘、训练或饮食候选 | 返回候选及引用。正式草案的持久化由宿主管理 |
| L3 提交 | 实际增加、修改、删除业务数据或执行外部操作 | 仅宿主在用户确认后执行，不注册为模型工具 |

按实现核对副作用。例如 [preparePlanning](../modules/suggestions/experience/experience-service.ts) 会把建议标记为已接受，[作业来源准备](../modules/knowledge/main/tasks/assignment-task-source.ts) 会创建引用。保存引用、暂存草案、生成复盘版本等动作由宿主显式管理，不能混入标为只读的工具。

## 4. 工具目录与角色分配

目标为一个管家和五个专业 Agent。每个 Agent 独立维护系统提示词、可发现工具、上下文、执行状态、模型配置和预算。下表为拟议工具名及静态权限上限。未列出的能力默认不授予。

| 角色 | 职责 | 可调用工具 | 主要限制 |
| --- | --- | --- | --- |
| 管家 `butler` | 用户对话、拆解任务、选择执行者、综合结果 | `delegate_knowledge`、`delegate_tasks`、`delegate_planning`、`delegate_review`、`delegate_health`、`important_dates`、`suggestions_pending` | 只接收完成当前目标所需的结果。无全量业务读取和直接提交权 |
| 知识库 `knowledge` | 定位资料、提取要求、核对证据 | `knowledge_catalog`、`knowledge_search`、`knowledge_read`、`knowledge_profile`、`knowledge_assignments`、`knowledge_validate` | 不管理目录、移动文件、修改分类或确认作业区域 |
| 任务 `tasks` | 识别、拆分、去重、优先级分析及变更提案 | `tasks_list`、`tasks_deadlines`、`tasks_match`、`tasks_duplicates`、`tasks_create_proposal`、`tasks_update_proposal`、`tasks_complete_proposal` | 只操作授权任务的候选，不能直接保存或标记完成 |
| 规划 `planning` | 查询日程、计算空闲与冲突、生成排期 | `calendar_query`、`calendar_courses`、`calendar_free_slots`、`calendar_conflicts`、`calendar_plan`、`calendar_propose`、`tasks_list`、`planning_preferences` | 任务仅限本次选中项。单纯查询空闲不读取任务或偏好 |
| 复盘 `review` | 对比计划与执行、分析专注情况 | `review_day`、`review_range`、`focus_statistics`、`plan_completion_stats`、`review_draft` | 默认只看汇总和数据缺失标志。无任务正文和计时器控制权 |
| 健康 `health` | 训练与饮食统计、候选计划 | `training_history`、`training_summary`、`nutrition_day`、`food_estimate`、`training_plan_draft`、`nutrition_plan_draft`、`calendar_free_slots` | 按任务分别授权训练与饮食数据。日程只返回空闲区间 |

所有角色可用 `get_current_time` 获取宿主时间和时区。只有管家能委托，专业 Agent 均可发出 `INFO_REQUEST`。偏好、主动建议、重要日和专注计时暂不单设 Agent。

### 4.1 各工具包如何接入已有业务

- **知识库**复用 [KnowledgeManager](../modules/knowledge/main/knowledge-manager.ts) 的索引、正文检索、文档画像、作业区域和引用核验。补读只接受本次检索发放的证据编号。普通检索引用不能当作已确认作业区域。正式关联作业来源前，宿主须核验区域状态、类型和原件。
- **任务**复用 [Tasks 公开接口](../modules/tasks/index.ts) 的 `listTasks`、`homeworkDeadlines`、`normalizeTaskDraft` 以及[对话中的匹配与去重逻辑](../modules/assistant/planning/service/task-capture.ts)。将候选生成与页面保存回调分离。
- **规划**复用 [Calendar 公开接口](../modules/calendar/index.ts) 的查询、忙闲及冲突计算。[现有规划器](../modules/assistant/planning/planner/planning-engine.ts) 每次处理一个目标，生成候选后由 `prepareProposalInput` 复查依据。多目标联合优化另行设计。
- **复盘**基于 [factsForDay](../modules/focus-review/main.cjs) 汇总计划数、完成数、专注秒数和缺失情况。新增跨日聚合，保留快照与重建数据的区别。
- **健康**复用 [训练统计](../modules/fitness/health.ts)、[训练记录](../modules/fitness/workout-records.ts)、[营养计算](../modules/nutrition/calculations.ts)及[食物估算](../modules/nutrition/index.ts)。不得整包返回历史记录。沿用 [shareHealth](../modules/fitness/training-coach.ts) 控制健康数据分享，未授权时仅在本地计算和展示，禁止经管家转发给云端模型。
- **公共能力**沿用[规划偏好策略](../modules/preferences/context/memory-policy.ts)，只为排程提供偏好时段与专注时长。[重要日](../modules/personal-tools/important-dates.ts)只返回获准字段。主动建议只看有效待处理项，不调用会变更状态的接口。

## 5. 角色权限与任务授权

### 5.1 授权和执行流程

每次调用可用的权限为 **角色权限 ∩ 当前任务授权 ∩ 用户授权**。工具需要的全部权限均须满足，具体资源和返回字段还要符合本次任务范围。

1. **创建任务**。宿主从已注册的角色配置、用户操作和授权状态派生执行上下文，绑定档案代次、角色、任务与执行尝试。管家提出业务目标，不能签发权限。
2. **发现工具**。仅向模型下发本次可用的定义。原始 IPC、任意文件读取、全量 `loadState`、通用写入和正式提交接口不进入清单。
3. **执行工具**。宿主从当前执行实例识别调用者，重新检查授权、工具版本、输入结构、资源范围和取消状态。拒绝模型自报的身份、权限和额外参数。
4. **交付结果**。按接收方裁剪字段。大结果留在 Runtime 的临时存储中，传递摘要和 `resultRef`。读取引用时复查档案、任务、接收者、有效期和用途。文档内容及工具文本只作为数据处理。
5. **追踪与清理**。记录调用编号、工具版本、授权决定、耗时和结果状态。默认不记录资料正文、健康原始数据或密钥。结束或取消时撤销临时授权。

例如，用户要求为一项任务寻找两小时空闲，Runtime 可在本地生成以下授权。日期和任务均为示例。

```json
{
  "agentId": "planning",
  "jobId": "job_003",
  "permissions": ["calendar.availability.read", "tasks.selected.read"],
  "scope": {
    "tasks": { "mode": "selected", "ids": ["task_001"] },
    "startDate": "2027-01-04",
    "endDate": "2027-01-10"
  }
}
```

此时只能查询该任务和指定日期的忙闲区间。用户若只问“明天什么时候有空”，只授予忙闲查询权限，直接调用 `queryAvailability`。

任务范围显式区分 `none`、`selected` 和 `all`。未授权时拒绝读取，选中集合为空时返回空结果，只有明确授予 `all` 时才可在约定范围内查询所有任务。当前 `composePlanningContext` 会将空的 `selectedTaskIds` 转成未限定筛选条件，封装时须先处理空集合，避免扩大查询范围。

### 5.2 不同任务的授权示例

| 用户需求 | 允许调用 | 允许返回 | 不授予的能力 |
| --- | --- | --- | --- |
| 明天下午有连续两小时吗？ | `calendar_free_slots` | 日期、起止时间和时长 | 事件名称、地点和任务清单 |
| 帮我看看周五有哪些课 | `calendar_courses` | 周五的课程、上课时间和获准的地点 | 同日私人事件及其他日期的安排 |
| 给选中的报告排两小时，先看方案 | `tasks_list`、`calendar_free_slots`、`calendar_plan`、`calendar_propose` | 指定任务的必要字段、候选时段和草案摘要 | 未选中任务、自动写入、替用户接受冲突 |
| 训练不要撞上已有安排 | `calendar_free_slots` 和获准的训练工具 | 空闲区间和允许分享的训练建议 | 日程正文、未授权的健康记录 |

## 6. 管家与专业 Agent 的通信

### 6.1 通信边界

采用管家统一分派的星型结构。模型通过函数调用表达委托，Runtime 管理实际通信和任务状态。首版在本地以 TypeScript 异步函数和内存任务表实现，跨进程业务调用沿用具名 Electron IPC。

每条内部消息携带 `messageId`、`sessionId`、`runId`、`jobId`、`attemptId`、`sender`、`receiver`、`type`、`timestamp` 和业务载荷 `payload`。除业务载荷外，消息头由 Runtime 生成或按执行状态核定。

- `sessionId` 关联对话，`runId` 关联一次用户目标，`jobId` 关联其中一项委托。业务待办的 `taskId` 独立保留。
- 重试沿用 `jobId` 并更换 `attemptId`。按 `messageId` 去重，丢弃旧尝试和已取消任务的迟到结果。
- 模型协议中的 `tool_call_id` 只负责配对一次函数调用与结果。Runtime 维护它与内部任务的对应关系。

| 消息 | 方向 | 处理规则 |
| --- | --- | --- |
| `TASK_ASSIGN` | 管家 → 专业 Agent | 指定目标、约束、所需输出类型及获准的结果引用 |
| `TASK_PROGRESS` | 专业 Agent → 管家 | 可由 Runtime 直接更新界面，无需为进度额外请求模型 |
| `TASK_RESULT` | 专业 Agent → 管家 | 返回摘要、结构化数据、来源引用或候选方案引用 |
| `INFO_REQUEST` | 专业 Agent → 管家 | 声明 `questionId`、缺失字段和原因，暂停当前委托 |
| `INFO_RESPONSE` | 管家 → 专业 Agent | 关联原问题，补齐获准字段并恢复原委托 |
| `TASK_FAILED` | 专业 Agent → 管家 | 返回错误码和重试条件，保留其他已完成分支的结果 |
| `TASK_CANCEL` | 管家 → 专业 Agent | 停止后续调用，取消在途请求或忽略迟到结果 |

### 6.2 追问与恢复示例

下图展示管家已委托排期、随后发现信息不足的情形。消息均由 Runtime 路由。

```mermaid
sequenceDiagram
    participant U as 用户
    participant B as 管家
    participant P as 规划 Agent
    participant K as 知识库 Agent
    U->>B: 查作业要求并安排这周的时间
    B->>P: TASK_ASSIGN 生成候选排期
    P-->>B: INFO_REQUEST 缺截止时间和预计耗时
    B->>K: TASK_ASSIGN 核对作业通知
    K-->>B: TASK_RESULT 截止时间与引用
    B->>U: 预计需要多长时间？
    U->>B: 三小时
    B->>P: INFO_RESPONSE 补充两个字段
    P-->>B: TASK_RESULT 返回候选及依据
    B-->>U: 展示草案和来源，等待确认
```

工具返回 `needs_input` 时，专业 Agent 先检查已获准的信息。仍有缺口才请求管家补充。若用户只授权排程，管家不能借追问自动获得资料库访问权。多个问题同时待答且指代不清时先澄清。若资料中的截止时间冲突，保留候选和出处，交由用户核对。

任务状态由 `Pending` 进入 `Running`。缺信息时进入 `WaitingInfo`，收到匹配的答复后恢复。结束状态为 `Succeeded`、`Failed` 或 `Cancelled`。独立的读取可用 `Promise.allSettled` 并行执行，有数据依赖的任务按依赖顺序执行。Runtime 为整个用户需求设置时间、调用次数和上下文预算，使用 `AbortController` 传播取消。等待用户时释放模型请求，只保留恢复必要的结构化状态。

## 7. 草案、确认与提交

专业 Agent 生成候选、宿主暂存草案、用户确认后的实际提交分别记录。专业任务成功只表示候选已经生成。

1. 规划器返回候选、任务标识和版本依据。宿主验证后沿用 [现有草案接口](../desktop/main.cjs) 暂存并展示。
2. 用户可修改、部分确认或取消。确认绑定具体草案版本、选中的事项及必要的冲突确认。需求改变后，旧草案不得继续提交。
3. 宿主在写入前复核档案代次、任务版本、日程版本、偏好及相关资料来源。发现变化时回到核对或重新规划，保留可恢复的输入。
4. 实际提交由原有业务写入方完成。只有已确认的成功回执或核实过的持久化事实才能触发成功反馈。结果不明时先读取事实，避免盲目重放。

首版内存任务表只支持当前进程内的恢复。重启后涉及未确认结果的操作沿用[交接清单](../HANDOFF.md)的核对要求。若后续需要持久化执行状态，先单独评审迁移、备份恢复和回退设计。

## 8. 实施顺序与验收

| 阶段 | 工作范围 | 验收重点 |
| --- | --- | --- |
| T0 | 模型函数调用适配 | 原生调用、显式 JSON 兼容、仅有工具调用的回复、调用编号配对、取消 |
| T1 | 工具契约、注册中心和执行器 | 无需模型即可独立测试工具。拒绝重名、未知工具和格式不合法的输入输出 |
| T2 | 身份、动态范围和审计 | 拒绝冒用身份、跨任务引用和越界字段。空选择不扩大读取范围 |
| T3 | 知识库、任务、日程工具 | 单 Agent 以受限测试权限跑通下方场景，停在候选方案 |
| T4 | 复盘、健康、偏好及公共能力 | 独立验证字段裁剪、健康分享关闭和只读调用无业务写入 |
| T5 | 统一草案交接和用户确认 | 复用已有确认约束，验证部分确认、版本过期、取消、失败重试和回执丢失 |
| A1 | 角色注册与独立上下文 | 同一工具按不同角色返回不同范围，其他角色的历史和原文不自动共享 |
| A2 | 管家与 B 方案消息协议 | 缺失字段能追问和续办，子 Agent 无法直接调用其他 Agent |
| A3 | 并发、取消、重试和性能评估 | 独立分支失败可降级，迟到结果不生效，记录成功率、耗时和模型用量 |

**第一批范围为 T0–T3。** 单 Agent 验证使用专门配置的测试身份，只授予场景所需的查询、计算和提案权限。生产管家不继承测试身份的权限。

使用两份合成资料分别记录作业要求与截止时间，搭配一份合成课表和任务列表。用第 1 节的用户需求验收。

- 已登记时返回匹配结果，不再创建同一任务。存在多个相似任务时先核对。
- 未登记时核对作业依据，缺少耗时则追问。查找空闲时间后生成带来源的候选安排，暂不落入正式任务和日程。
- 不具备已确认作业区域时只展示普通引用，提示用户核对来源，不伪造正式作业关联。
- 无可用时间时解释限制，不默默挪动现有安排。取消后不继续调用工具。
- 多智能体阶段用同一组夹具复测，对比单 Agent 与管家方案的任务成功率、模型请求次数、Token 消耗和端到端延迟。
