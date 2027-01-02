import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

/* 焦点环全站只有一套：2px 主色外环 + 2px 间隙（outline-offset 让间隙露出所在表面）。
   按钮、输入框、链接共用这一套，只用 focus-visible，鼠标点击不出环。
   过渡只走颜色，80ms，按下不位移。 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--gr-r-md)] text-[13px] leading-5 font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,transform] duration-[var(--gr-duration-fast)] ease-[var(--gr-ease-breath)] active:translate-y-[0.5px] outline-none focus-visible:outline-2! focus-visible:outline-solid! focus-visible:outline-offset-2! focus-visible:outline-[var(--ring)]! disabled:pointer-events-none disabled:bg-disabled disabled:text-disabled-foreground disabled:border-disabled-border disabled:shadow-none aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-[var(--gr-shadow-control)] hover:bg-[var(--gr-cta-bg-hover)] active:opacity-90",
        destructive:
          "bg-destructive text-white shadow-[var(--gr-shadow-control)] hover:bg-destructive/90 active:opacity-90 dark:focus-visible:outline-[var(--gr-text)]!",
        outline:
          "border border-border bg-card text-foreground shadow-[var(--gr-shadow-card)] hover:bg-accent hover:text-accent-foreground active:bg-accent/70",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-hover active:bg-hover/80",
        ghost:
          "text-foreground hover:bg-accent hover:text-accent-foreground active:bg-accent/80",
      },
      size: {
        default: "h-9 px-3.5 py-1.5 has-[>svg]:px-3",
        xs: "h-7 gap-1 rounded-[var(--gr-r-sm)] px-2 py-1 text-[13px] has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-7 gap-1 rounded-[var(--gr-r-sm)] px-2.5 py-1 text-[13px] has-[>svg]:px-2",
        "icon-xs": "size-7 rounded-[var(--gr-r-sm)] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-8 rounded-[var(--gr-r-sm)]",
        "icon-lg": "size-10 rounded-[var(--gr-r-md)]",
        lg: "h-10 px-4 py-2 text-[14px] has-[>svg]:px-3.5",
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
