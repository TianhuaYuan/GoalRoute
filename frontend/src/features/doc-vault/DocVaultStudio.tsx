import { cn } from '../../lib/utils';
import { AutomationBlueprintsCard } from './AutomationBlueprintsCard';
import { ChinaHolidayStrip } from './ChinaHolidayStrip';
import { DocDropImporter } from './DocDropImporter';
import { ObsidianExportCard } from './ObsidianExportCard';
import type { DocVaultStudioProps } from './types';

export function DocVaultStudio({ goalId, theme, className }: DocVaultStudioProps) {
  return (
    <div
      data-testid="doc-vault-studio"
      data-theme={theme}
      className={cn(
        'w-full min-w-0 space-y-5 text-[var(--gr-ink-1)]',
        theme && 'bg-[var(--bg-canvas)]',
        className,
      )}
    >
      {/* 刊物级工作室页头（与全站三域 28px 纯字头保持同源统一） */}
      <header className="space-y-1.5">
        <h1 className="text-[28px] font-semibold leading-[36px] tracking-[-0.025em] text-[var(--gr-ink-1)]">
          本地文档知识库与节假日工作台
        </h1>
        <p className="text-[14.5px] leading-[1.65] text-[var(--gr-ink-2)]">
          把开题报告与讲义直接拆解为阶段计划和记忆卡，一键同步至 Obsidian、思源笔记与 Flomo，顺手避开节假日调休高峰。
        </p>
      </header>

      {/* 顶部：中国法定节假日与调休避坑轻横条 */}
      <ChinaHolidayStrip />

      {/* Bento 第一行：文档拖拽解析与 PageIndex 树 */}
      <DocDropImporter goalId={goalId} />

      {/* Bento 第二行：左 Obsidian/Mermaid/Flomo（7列） + 右 自动化蓝图（5列） */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <div className="min-w-0 xl:col-span-7">
          <ObsidianExportCard goalId={goalId} />
        </div>
        <div className="min-w-0 xl:col-span-5">
          <AutomationBlueprintsCard />
        </div>
      </div>
    </div>
  );
}
