import { type ComponentProps } from "@solidjs/web"
import * as TogglePrimitive from "@ui-sdk/solid/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { omit } from "solid-js"

import { cn } from "#solid-ui/lib/utils"
const toggleVariants = cva(
  "group/toggle gap-1 rounded-md text-sm font-medium transition-[color,box-shadow] hover:text-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 aria-pressed:bg-muted dark:aria-invalid:ring-destructive/40 [&_svg:not([class*='size-'])]:size-4 inline-flex items-center justify-center whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-input bg-transparent shadow-xs hover:bg-muted"
      },
      size: {
        default: "h-9 min-w-9 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        sm: "h-8 min-w-8 px-2.5 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5",
        lg: "h-10 min-w-10 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
)
type ToggleProps = (Omit<
  ComponentProps<typeof TogglePrimitive.Toggle>,
  "class"
> & {
  class?: string
}) &
  VariantProps<typeof toggleVariants>
const Toggle = (props: ToggleProps) => {
  const others = omit(props, "variant", "size", "class")
  return (
    <TogglePrimitive.Toggle
      class={cn(
        toggleVariants({ variant: props.variant, size: props.size }),
        props.class
      )}

      {...others}
    />
  )
}
export { Toggle, toggleVariants, type ToggleProps }
