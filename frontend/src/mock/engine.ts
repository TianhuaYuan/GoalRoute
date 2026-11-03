import type {
  ChangeCommand,
  DemoState,
  FieldChange,
  Goal,
  ProposalDiff,
  Snapshot,
  Stage,
  StageDraft,
  Task,
  TaskDraft,
  Violation,
} from '../types';

const TASK_PATHS = [
  'title',
  'stageRef',
  'parentTaskRef',
  'status',
  'dueDate',
  'priority',
  'plannedMinutes',
  'completionCriteria',
] as const;

const STAGE_PATHS = ['title', 'order'] as const;

export function createId(prefix: string): string {
  const rand = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${rand}`;
}

export function nowStamp(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function addDays(isoDate: string, days: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function bumpSourceVersion(current: string): string {
  const matched = current.match(/^(.*-)(\d+)$/);
  if (!matched) {
    return `${current}-2`;
  }
  return `${matched[1]}${Number(matched[2]) + 1}`;
}

export function isTaskDraft(value: Snapshot): value is TaskDraft {
  return 'plannedMinutes' in value;
}

export function taskToDraft(task: Task): TaskDraft {
  return {
    title: task.title,
    stageRef: task.stageId,
    parentTaskRef: task.parentTaskId,
    status: task.status,
    dueDate: task.dueDate,
    priority: task.priority,
    plannedMinutes: task.plannedMinutes,
    completionCriteria: task.completionCriteria,
  };
}

export function stageToDraft(stage: Stage): StageDraft {
  return { title: stage.title, order: stage.order };
}

export function cloneCommands(commands: ChangeCommand[]): ChangeCommand[] {
  return structuredClone(commands);
}

export function stagesForGoal(stages: Stage[], goalId: string): Stage[] {
  return stages
    .filter((stage) => stage.goalId === goalId)
    .sort((a, b) => a.order - b.order || a.stageId.localeCompare(b.stageId));
}

export function tasksForGoal(tasks: Task[], stages: Stage[], goalId: string): Task[] {
  const stageOrder = new Map(stagesForGoal(stages, goalId).map((stage, index) => [stage.stageId, index]));
  return tasks
    .filter((task) => task.goalId === goalId)
    .sort((a, b) => {
      const stageDelta = (stageOrder.get(a.stageId) ?? 0) - (stageOrder.get(b.stageId) ?? 0);
      if (stageDelta !== 0) return stageDelta;
      const dueA = a.dueDate ?? '9999-99-99';
      const dueB = b.dueDate ?? '9999-99-99';
      if (dueA !== dueB) return dueA.localeCompare(dueB);
      return a.title.localeCompare(b.title, 'zh');
    });
}

export function logsForGoal(state: DemoState, goalId: string) {
  return state.logs.filter((log) => log.goalId === goalId);
}

function fieldChanges(before: Snapshot, after: Snapshot): FieldChange[] {
  if (isTaskDraft(before) && isTaskDraft(after)) {
    return TASK_PATHS.filter((path) => before[path] !== after[path]).map((path) => ({
      path,
      before: before[path],
      after: after[path],
    }));
  }
  if (!isTaskDraft(before) && !isTaskDraft(after)) {
    return STAGE_PATHS.filter((path) => before[path] !== after[path]).map((path) => ({
      path,
      before: before[path],
      after: after[path],
    }));
  }
  return [{ path: 'entity', before, after }];
}

function push(violations: Violation[], code: string, message: string) {
  violations.push({ code, message });
}

/**
 * 本地替身：将来 `PUT /proposals/{proposalId}` 的重算。
 * 遗漏已有阶段或任务时返回结构错误，不补 KEEP，也不改已展示的差异。
 */
export function recalculateDiffs(
  commands: ChangeCommand[],
  stages: Stage[],
  tasks: Task[],
): { ok: true; diffs: ProposalDiff[] } | { ok: false; violations: Violation[] } {
  const violations: Violation[] = [];
  const createStageRefs = new Set<string>();
  const createTaskRefs = new Set<string>();

  commands.forEach((command) => {
    if (command.operation === 'DELETE') {
      push(violations, 'OPERATION_NOT_SUPPORTED', '原型期不提供删除。不会写入演示事实。');
    }
    if (command.operation === 'CREATE') {
      if (!command.localRef || command.targetId) {
        push(violations, 'INVALID_PROPOSAL', '新增项必须有 localRef，且不能带 targetId。');
      } else if (command.entityType === 'STAGE') {
        if (createStageRefs.has(command.localRef)) {
          push(violations, 'INVALID_PROPOSAL', `阶段 localRef「${command.localRef}」重复。`);
        }
        createStageRefs.add(command.localRef);
      } else {
        if (createTaskRefs.has(command.localRef)) {
          push(violations, 'INVALID_PROPOSAL', `任务 localRef「${command.localRef}」重复。`);
        }
        createTaskRefs.add(command.localRef);
      }
      if (!command.after) {
        push(violations, 'INVALID_PROPOSAL', '新增项缺少 after。');
      } else if (command.entityType === 'TASK' && !isTaskDraft(command.after)) {
        push(violations, 'INVALID_PROPOSAL', '新增任务的 after 不是任务草稿。');
      } else if (command.entityType === 'STAGE' && isTaskDraft(command.after)) {
        push(violations, 'INVALID_PROPOSAL', '新增阶段的 after 不是阶段草稿。');
      }
    }
  });

  stages.forEach((stage) => {
    const hits = commands.filter(
      (command) =>
        command.entityType === 'STAGE' &&
        (command.operation === 'KEEP' || command.operation === 'UPDATE') &&
        command.targetId === stage.stageId,
    );
    if (hits.length === 0) {
      push(violations, 'MISSING_EXISTING_ENTITY', `遗漏已有阶段「${stage.title}」。不会自动补保留。`);
    } else if (hits.length > 1) {
      push(violations, 'INVALID_PROPOSAL', `阶段「${stage.title}」出现了多次。`);
    }
  });

  tasks.forEach((task) => {
    const hits = commands.filter(
      (command) =>
        command.entityType === 'TASK' &&
        (command.operation === 'KEEP' || command.operation === 'UPDATE') &&
        command.targetId === task.taskId,
    );
    if (hits.length === 0) {
      push(violations, 'MISSING_EXISTING_ENTITY', `遗漏已有任务「${task.title}」。不会自动补保留。`);
    } else if (hits.length > 1) {
      push(violations, 'INVALID_PROPOSAL', `任务「${task.title}」出现了多次。`);
    } else if (task.status === 'COMPLETED' && hits[0]?.operation !== 'KEEP') {
      push(violations, 'COMPLETED_TASK_MUST_KEEP', `已完成任务「${task.title}」只能保留。`);
    }
  });

  commands.forEach((command) => {
    if (command.operation !== 'KEEP' && command.operation !== 'UPDATE') return;
    if (!command.targetId || command.localRef) {
      push(violations, 'INVALID_PROPOSAL', '保留或修改必须使用 targetId，且不能带 localRef。');
      return;
    }
    if (command.operation === 'KEEP' && command.after) {
      push(violations, 'INVALID_PROPOSAL', '保留项不能携带 after。');
    }
    if (command.entityType === 'STAGE') {
      const stage = stages.find((item) => item.stageId === command.targetId);
      if (!stage) {
        push(violations, 'INVALID_PROPOSAL', `找不到阶段 ${command.targetId}。`);
      } else if (command.operation === 'UPDATE') {
        if (!command.after || isTaskDraft(command.after)) {
          push(violations, 'INVALID_PROPOSAL', `阶段「${stage?.title ?? command.targetId}」的修改缺少阶段草稿。`);
        } else if (fieldChanges(stageToDraft(stage), command.after).length === 0) {
          push(violations, 'INVALID_PROPOSAL', `阶段「${stage.title}」的修改没有实际字段变化。`);
        }
      }
    } else {
      const task = tasks.find((item) => item.taskId === command.targetId);
      if (!task) {
        push(violations, 'INVALID_PROPOSAL', `找不到任务 ${command.targetId}。`);
      } else if (command.operation === 'UPDATE') {
        if (!command.after || !isTaskDraft(command.after)) {
          push(violations, 'INVALID_PROPOSAL', `任务「${task?.title ?? command.targetId}」的修改缺少任务草稿。`);
        } else if (fieldChanges(taskToDraft(task), command.after).length === 0) {
          push(violations, 'INVALID_PROPOSAL', `任务「${task.title}」的修改没有实际字段变化。`);
        }
      }
    }
  });

  commands.forEach((command) => {
    if (command.operation !== 'CREATE' || command.entityType !== 'TASK' || !command.after || !isTaskDraft(command.after)) {
      return;
    }
    const stageRef = command.after.stageRef;
    const stageKnown = stages.some((stage) => stage.stageId === stageRef) || createStageRefs.has(stageRef);
    if (!stageKnown) {
      push(violations, 'INVALID_PROPOSAL', `新任务「${command.after.title}」的所属阶段不在本目标内。`);
    }
    const parentRef = command.after.parentTaskRef;
    if (parentRef) {
      const parentKnown = tasks.some((task) => task.taskId === parentRef) || createTaskRefs.has(parentRef);
      if (!parentKnown) {
        push(violations, 'INVALID_PROPOSAL', `新任务「${command.after.title}」的父任务引用无效。`);
      }
    }
    if (!Number.isInteger(command.after.plannedMinutes) || command.after.plannedMinutes < 0) {
      push(violations, 'INVALID_PROPOSAL', `新任务「${command.after.title}」的预计分钟必须是非负整数。`);
    }
  });

  if (violations.length > 0) {
    return { ok: false, violations };
  }

  const diffs: ProposalDiff[] = commands.map((command) => {
    if (command.operation === 'KEEP' && command.entityType === 'STAGE') {
      const stage = stages.find((item) => item.stageId === command.targetId)!;
      const snapshot = stageToDraft(stage);
      return {
        operation: 'KEEP',
        entityType: 'STAGE',
        targetId: stage.stageId,
        localRef: null,
        before: snapshot,
        after: snapshot,
        fieldChanges: [],
        reason: command.reason ?? null,
      };
    }
    if (command.operation === 'KEEP' && command.entityType === 'TASK') {
      const task = tasks.find((item) => item.taskId === command.targetId)!;
      const snapshot = taskToDraft(task);
      return {
        operation: 'KEEP',
        entityType: 'TASK',
        targetId: task.taskId,
        localRef: null,
        before: snapshot,
        after: snapshot,
        fieldChanges: [],
        reason: command.reason ?? null,
      };
    }
    if (command.operation === 'UPDATE' && command.entityType === 'STAGE') {
      const stage = stages.find((item) => item.stageId === command.targetId)!;
      const before = stageToDraft(stage);
      const after = command.after as StageDraft;
      return {
        operation: 'UPDATE',
        entityType: 'STAGE',
        targetId: stage.stageId,
        localRef: null,
        before,
        after,
        fieldChanges: fieldChanges(before, after),
        reason: command.reason ?? null,
      };
    }
    if (command.operation === 'UPDATE' && command.entityType === 'TASK') {
      const task = tasks.find((item) => item.taskId === command.targetId)!;
      const before = taskToDraft(task);
      const after = command.after as TaskDraft;
      return {
        operation: 'UPDATE',
        entityType: 'TASK',
        targetId: task.taskId,
        localRef: null,
        before,
        after,
        fieldChanges: fieldChanges(before, after),
        reason: command.reason ?? null,
      };
    }
    return {
      operation: 'CREATE',
      entityType: command.entityType,
      targetId: null,
      localRef: command.localRef ?? null,
      before: null,
      after: command.after ?? null,
      fieldChanges: [],
      reason: command.reason ?? null,
    };
  });

  return { ok: true, diffs };
}

export function hasEffectiveChange(diffs: ProposalDiff[]): boolean {
  return diffs.some((diff) => diff.operation === 'CREATE' || diff.operation === 'UPDATE');
}

/**
 * 只合并已经展示出来的 diffs。不读取未重算草稿，不发确认请求。
 * 已完成任务若在当前演示事实里已完成、但差异不是 KEEP，整单拒绝，避免局部写入。
 */
export function mockApplyDiffs(
  goal: Goal,
  stages: Stage[],
  tasks: Task[],
  diffs: ProposalDiff[],
):
  | { ok: true; stages: Stage[]; tasks: Task[]; sourceVersion: string }
  | { ok: false; message: string } {
  if (diffs.some((diff) => diff.operation === 'DELETE')) {
    return { ok: false, message: '差异里含有删除。原型期不应用删除，演示事实未改变。' };
  }
  if (!hasEffectiveChange(diffs)) {
    return {
      ok: false,
      message: '这份差异没有可应用的变更。原型不会写入。正式环境会拒绝此类确认，这里没有请求后端。',
    };
  }

  for (const task of tasks.filter((item) => item.goalId === goal.goalId)) {
    const diff = diffs.find((item) => item.entityType === 'TASK' && item.targetId === task.taskId);
    if (!diff) {
      return { ok: false, message: `已展示的差异遗漏任务「${task.title}」。演示事实未改变。` };
    }
    if (task.status === 'COMPLETED' && diff.operation !== 'KEEP') {
      return {
        ok: false,
        message: `任务「${task.title}」在演示事实里已经完成，但这份差异不是保留。原型没有写入。正式环境会重新校验来源，这里没有请求后端。`,
      };
    }
  }

  for (const stage of stages.filter((item) => item.goalId === goal.goalId)) {
    const diff = diffs.find((item) => item.entityType === 'STAGE' && item.targetId === stage.stageId);
    if (!diff) {
      return { ok: false, message: `已展示的差异遗漏阶段「${stage.title}」。演示事实未改变。` };
    }
  }

  const nextStages = stages.map((stage) => ({ ...stage }));
  const nextTasks = tasks.map((task) => ({ ...task }));
  const stageIds = new Map<string, string>();
  const taskIds = new Map<string, string>();

  for (const diff of diffs) {
    if (diff.operation !== 'CREATE' || diff.entityType !== 'STAGE' || !diff.after || !diff.localRef) continue;
    if (isTaskDraft(diff.after)) {
      return { ok: false, message: '新增阶段的 after 无效。演示事实未改变。' };
    }
    const stageId = createId('stage');
    stageIds.set(diff.localRef, stageId);
    nextStages.push({
      stageId,
      goalId: goal.goalId,
      title: diff.after.title,
      order: diff.after.order,
    });
  }

  for (const diff of diffs) {
    if (diff.operation !== 'CREATE' || diff.entityType !== 'TASK' || !diff.after || !diff.localRef) continue;
    if (!isTaskDraft(diff.after)) {
      return { ok: false, message: '新增任务的 after 无效。演示事实未改变。' };
    }
    const stageId = stageIds.get(diff.after.stageRef) ?? diff.after.stageRef;
    if (!nextStages.some((stage) => stage.stageId === stageId && stage.goalId === goal.goalId)) {
      return { ok: false, message: `新任务「${diff.after.title}」找不到所属阶段。演示事实未改变。` };
    }
    const taskId = createId('task');
    taskIds.set(diff.localRef, taskId);
    const parentTaskId = diff.after.parentTaskRef
      ? (taskIds.get(diff.after.parentTaskRef) ?? diff.after.parentTaskRef)
      : null;
    nextTasks.push({
      taskId,
      goalId: goal.goalId,
      stageId,
      parentTaskId,
      title: diff.after.title,
      status: diff.after.status,
      dueDate: diff.after.dueDate,
      priority: diff.after.priority,
      plannedMinutes: diff.after.plannedMinutes,
      completionCriteria: diff.after.completionCriteria,
    });
  }

  for (const diff of diffs) {
    if (diff.operation !== 'UPDATE' || !diff.after || !diff.targetId) continue;
    if (diff.entityType === 'STAGE') {
      if (isTaskDraft(diff.after)) {
        return { ok: false, message: '修改阶段的 after 无效。演示事实未改变。' };
      }
      const index = nextStages.findIndex((stage) => stage.stageId === diff.targetId);
      if (index < 0) return { ok: false, message: '要修改的阶段不存在。演示事实未改变。' };
      nextStages[index] = {
        ...nextStages[index],
        title: diff.after.title,
        order: diff.after.order,
      };
    } else {
      if (!isTaskDraft(diff.after)) {
        return { ok: false, message: '修改任务的 after 无效。演示事实未改变。' };
      }
      const index = nextTasks.findIndex((task) => task.taskId === diff.targetId);
      if (index < 0) return { ok: false, message: '要修改的任务不存在。演示事实未改变。' };
      const stageId = stageIds.get(diff.after.stageRef) ?? diff.after.stageRef;
      nextTasks[index] = {
        ...nextTasks[index],
        title: diff.after.title,
        stageId,
        parentTaskId: diff.after.parentTaskRef,
        status: diff.after.status,
        dueDate: diff.after.dueDate,
        priority: diff.after.priority,
        plannedMinutes: diff.after.plannedMinutes,
        completionCriteria: diff.after.completionCriteria,
      };
    }
  }

  return {
    ok: true,
    stages: nextStages,
    tasks: nextTasks,
    sourceVersion: bumpSourceVersion(goal.sourceVersion),
  };
}

export function buildAdjustmentCommands(
  goal: Goal,
  stages: Stage[],
  tasks: Task[],
): { summary: string; commands: ChangeCommand[] } {
  const orderedStages = stagesForGoal(stages, goal.goalId);
  const orderedTasks = tasksForGoal(tasks, stages, goal.goalId);
  const firstOpen = orderedTasks.find((task) => task.status !== 'COMPLETED');
  const commands: ChangeCommand[] = [];

  orderedStages.forEach((stage) => {
    commands.push({
      operation: 'KEEP',
      entityType: 'STAGE',
      targetId: stage.stageId,
      reason: '保留阶段',
    });
  });

  orderedTasks.forEach((task) => {
    if (task.status === 'COMPLETED') {
      commands.push({
        operation: 'KEEP',
        entityType: 'TASK',
        targetId: task.taskId,
        reason: '已完成，保留',
      });
      return;
    }
    if (firstOpen && task.taskId === firstOpen.taskId) {
      commands.push({
        operation: 'UPDATE',
        entityType: 'TASK',
        targetId: task.taskId,
        after: {
          ...taskToDraft(task),
          dueDate: addDays(task.dueDate ?? goal.dueDate, 7),
        },
        reason: '每周可投入时间减少',
      });
      return;
    }
    commands.push({
      operation: 'KEEP',
      entityType: 'TASK',
      targetId: task.taskId,
      reason: '保留任务',
    });
  });

  const stageRef = firstOpen?.stageId ?? orderedStages[0]?.stageId;
  if (stageRef) {
    const reviewDue = firstOpen ? addDays(firstOpen.dueDate ?? goal.dueDate, 10) : goal.dueDate;
    commands.push({
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'new-task-review',
      after: {
        title: '复习错题',
        stageRef,
        parentTaskRef: null,
        status: 'TODO',
        dueDate: reviewDue,
        priority: '中',
        plannedMinutes: 60,
        completionCriteria: '记录并复盘错题',
      },
      reason: '补充复习',
    });
  }

  return {
    summary: '保留已完成任务和原有执行记录，延后一项未完成任务，并新增复习任务。',
    commands,
  };
}

export function buildGenericInitialCommands(goal: Goal): ChangeCommand[] {
  const early = addDays(goal.dueDate, -21);
  const middle = addDays(goal.dueDate, -10);
  const late = goal.dueDate;
  return [
    {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'local-stage-start',
      after: { title: '起步', order: 1 },
      reason: '先有一个可执行的阶段',
    },
    {
      operation: 'CREATE',
      entityType: 'STAGE',
      localRef: 'local-stage-close',
      after: { title: '收尾', order: 2 },
      reason: '留出对照完成标准的时间',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-scope',
      after: {
        title: '拆出第一步并对照完成标准',
        stageRef: 'local-stage-start',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: early,
        priority: '高',
        plannedMinutes: 90,
        completionCriteria: '写出第一步要交付的可见结果',
      },
      reason: '初始计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-practice',
      after: {
        title: '完成一次练习',
        stageRef: 'local-stage-start',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: middle,
        priority: '中',
        plannedMinutes: 120,
        completionCriteria: '留下可回顾的练习结果',
      },
      reason: '初始计划',
    },
    {
      operation: 'CREATE',
      entityType: 'TASK',
      localRef: 'local-task-review',
      after: {
        title: '对照完成标准复盘',
        stageRef: 'local-stage-close',
        parentTaskRef: null,
        status: 'TODO',
        dueDate: late,
        priority: '高',
        plannedMinutes: 60,
        completionCriteria: '用自己的话写下完成了什么、哪里卡住',
      },
      reason: '初始计划',
    },
  ];
}
