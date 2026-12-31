import type { ComponentProps } from "@solidjs/web"
import * as RadioPrimitive from "@ui-sdk/solid/radio"

import { cn } from "#solid-ui/lib/utils"
type RadioGroupProps = Omit<
  ComponentProps<typeof RadioPrimitive.RadioGroup>,
  "class"
> & {
  class?: string
}
const RadioGroup = (props: RadioGroupProps) => (
  <RadioPrimitive.RadioGroup
    {...props}
    class={cn("grid gap-3 w-full", props.class)}
  />
)
type RadioGroupItemProps = Omit<
  ComponentProps<typeof RadioPrimitive.Radio>,
  "class"
> & {
  class?: string
}
const RadioGroupItem = (props: RadioGroupItemProps) => (
  <RadioPrimitive.Radio
    {...props}
    class={cn(
      "flex size-4 rounded-full border-input group-has-[:focus-visible]/field-label:ring-0 group-has-[:focus-visible]/field-label:not-data-checked:border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary dark:data-checked:bg-primary peer relative aspect-square shrink-0 border outline-none data-disabled:opacity-50",
      props.class
    )}
  >
    <RadioPrimitive.RadioIndicator class="flex size-4 items-center justify-center">
      <span class="absolute top-1/2 left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary-foreground" />
    </RadioPrimitive.RadioIndicator>
  </RadioPrimitive.Radio>
)
export {
  RadioGroup,
  RadioGroupItem,
  type RadioGroupItemProps,
  type RadioGroupProps
}
