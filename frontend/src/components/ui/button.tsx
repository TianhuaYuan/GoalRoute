import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

/* 焦点环全站只有一套：2px 主色外环 + 2px 间隙（outline-offset 让间隙露出所在表面）。
   按钮、输入框、链接共用这一套，只用 focus-visible，鼠标点击不出环。
   过渡只走颜色，80ms，按下不位移。 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-control text-[14px] leading-5 font-medium whitespace-nowrap transition-colors duration-[80ms] ease-[cubic-bezier(0.65,0,0.35,1)] outline-none focus-visible:outline-2! focus-visible:outline-solid! focus-visible:outline-offset-2! focus-visible:outline-[var(--ring)]! disabled:pointer-events-none disabled:bg-disabled disabled:text-disabled-foreground disabled:border-disabled-border disabled:shadow-none aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/80",
        destructive:
          // 深色下 destructive 底色是 60% 红压在近黑画布上（#94462e 一档），
          // 蓝色外环对它只有 2.88:1，不到 3:1；改为前景色外环（对按钮 7.10:1、对页面 17.66:1）。
          "bg-destructive text-white hover:bg-destructive/90 active:bg-destructive/80 dark:bg-destructive/60 dark:focus-visible:outline-[var(--gr-ink)]!",
        outline:
          "border border-border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground active:bg-accent/70 dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 active:bg-secondary/70",
        ghost:
          "hover:bg-accent hover:text-accent-foreground active:bg-accent/80 dark:hover:bg-accent/50",
      },
      size: {
        // 控件高度只有三档：40（lg）/ 32（default）/ 28（sm、xs、icon-sm）。
        // xs 与 sm 同高，只靠内边距区分密度；表格内联控件不低 28。
        default: "h-8 px-3 py-1.5 has-[>svg]:px-2.5",
        xs: "h-7 gap-1 px-2 py-1 has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-7 gap-1 px-3 py-1 has-[>svg]:px-2.5",
        "icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
        lg: "h-10 px-4 py-2 has-[>svg]:px-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
