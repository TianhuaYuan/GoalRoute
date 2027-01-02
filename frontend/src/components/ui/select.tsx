// 来源：shadcn/ui（MIT，https://github.com/shadcn-ui/ui）
// 原路径：apps/v4/registry/new-york-v4/ui/select.tsx
// 改动：保留 Radix Select 的键盘与读屏行为；把 shadcn 的 SelectTrigger/SelectItem
// 组合成页面直接可用的受控组件（value / options / onChange），避免每页重写触发器。

import { Check, ChevronDown } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** 只作用于右侧 chevron（行内静默时用它在静止态隐藏箭头）。 */
  iconClassName?: string;
  size?: 'sm' | 'md';
  id?: string;
  invalid?: boolean;
  describedBy?: string;
}

const EMPTY_SENTINEL = '__GR_EMPTY__';

export function Select({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = '请选择',
  disabled,
  className,
  iconClassName,
  size = 'md',
  id,
  invalid = false,
  describedBy,
}: SelectProps) {
  const mappedValue = value === '' ? EMPTY_SENTINEL : value;
  const handleValueChange = (next: string) => onChange(next === EMPTY_SENTINEL ? '' : next);

  return (
    <SelectPrimitive.Root value={mappedValue} onValueChange={handleValueChange} disabled={disabled}>
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cn(
          'flex w-full items-center justify-between gap-2 border border-input bg-card text-foreground',
          'transition-colors outline-none focus-visible:outline-2! focus-visible:outline-solid! focus-visible:outline-offset-2! focus-visible:outline-[var(--ring)]!',
          'aria-invalid:border-destructive',
          'disabled:cursor-not-allowed disabled:bg-disabled disabled:text-disabled-foreground disabled:border-disabled-border',
          size === 'sm' ? 'h-8 rounded-[var(--gr-r-sm)] px-2.5 text-[13px] leading-5' : 'h-9 rounded-[var(--gr-r-md)] px-3 text-[13.5px] leading-5',
          className,
        )}
      >
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon asChild>
          <ChevronDown className={cn('size-4 shrink-0 opacity-60', iconClassName)} />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className={cn(
            'z-50 max-h-[280px] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-border',
            'bg-popover text-popover-foreground shadow-[var(--shadow-popover)]',
          )}
        >
          <SelectPrimitive.Viewport className="p-1">
            {options.map((option) => (
              <SelectPrimitive.Item
                key={option.value || EMPTY_SENTINEL}
                value={option.value === '' ? EMPTY_SENTINEL : option.value}
                disabled={option.disabled}
                className={cn(
                  'relative flex cursor-pointer select-none items-center rounded-sm py-1.5 pr-8 pl-2 text-sm outline-none',
                  'data-[highlighted]:bg-accent data-[highlighted]:text-foreground',
                  'data-[state=checked]:font-medium',
                )}
              >
                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator className="absolute right-2">
                  <Check className="size-3.5" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
