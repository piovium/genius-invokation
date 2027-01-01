type TooltipProps = ComponentProps<typeof TooltipPrimitive.Tooltip>
import { type ComponentProps } from "@solidjs/web"
import * as TooltipPrimitive from "@ui-sdk/solid/tooltip"
import { omit } from "solid-js"

import { cn } from "#solid-ui/lib/utils"
const Tooltip = (props: TooltipProps) => <TooltipPrimitive.Tooltip {...props} />
type TooltipTriggerProps = Omit<
  ComponentProps<typeof TooltipPrimitive.TooltipTrigger>,
  "class"
> & {
  class?: string
}
const TooltipTrigger = (props: TooltipTriggerProps) => (
  <TooltipPrimitive.TooltipTrigger {...props} />
)
type TooltipContentProps = Omit<
  ComponentProps<typeof TooltipPrimitive.TooltipContent>,
  "class"
> & {
  class?: string
  variant?: "default" | "popover"
}
const TooltipContent = (props: TooltipContentProps) => {
  const others = omit(props, "class", "children", "variant")
  return (
    <>
      <TooltipPrimitive.TooltipContent
        class={cn(
          "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs has-data-[slot=kbd]:pr-1.5 data-ending-style:animate-out data-ending-style:fade-out-0 data-ending-style:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 [&_*]:data-[slot=kbd]:relative [&_*]:data-[slot=kbd]:isolate [&_*]:data-[slot=kbd]:z-50 [&_*]:data-[slot=kbd]:rounded-sm z-50 w-fit max-w-xs origin-(--transform-origin)",
          props.variant === "popover"
            ? "bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10"
            : "bg-foreground text-background",
          props.class
        )}
        {...others}
      >
        {props.children}
        <TooltipPrimitive.TooltipArrow class="size-2.5 rotate-45 rounded-[2px] z-50 bg-inherit data-[side=top]:-bottom-1 data-[side=bottom]:-top-1 data-[side=left]:-right-1 data-[side=right]:-left-1" />
      </TooltipPrimitive.TooltipContent>
    </>
  )
}
export { Tooltip, TooltipContent, TooltipTrigger }
