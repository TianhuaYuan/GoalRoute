export function taskDiscussionIntent(title: string): string {
  return `想讨论任务「${title}」的下一步，请先查看当前计划；如果有同名任务请先让我确认。`;
}
