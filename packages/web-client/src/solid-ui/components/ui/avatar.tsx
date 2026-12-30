import { type ComponentProps } from "@solidjs/web"
import * as AvatarPrimitive from "@ui-sdk/solid/avatar"
import { merge, omit } from "solid-js"

import { cn } from "#solid-ui/lib/utils"
type AvatarProps = (Omit<
  ComponentProps<typeof AvatarPrimitive.Avatar>,
  "class"
> & {
  class?: string
}) & {
  size?: "sm" | "default" | "lg"
}
const Avatar = (props: AvatarProps) => {
  const local = merge({ size: "default" } as const, props) as AvatarProps
  const others = omit(props, "class", "size")
  return (
    <AvatarPrimitive.Avatar
      class={cn(
        "size-8 rounded-full after:rounded-full data-[size=lg]:size-10 data-[size=sm]:size-6 group/avatar relative flex shrink-0 select-none after:absolute after:inset-0 after:border after:border-border after:mix-blend-darken dark:after:mix-blend-lighten",
        local.class
      )}
      data-size={local.size}

      {...others}
    />
  )
}
type AvatarImageProps = Omit<
  ComponentProps<typeof AvatarPrimitive.AvatarImage>,
  "class"
> & {
  class?: string
}
const AvatarImage = (props: AvatarImageProps) => (
  <AvatarPrimitive.AvatarImage
    {...props}
    class={cn(
      "rounded-full aspect-square size-full object-cover",
      props.class
    )}
  />
)
type AvatarFallbackProps = Omit<
  ComponentProps<typeof AvatarPrimitive.AvatarFallback>,
  "class"
> & {
  class?: string
}
const AvatarFallback = (props: AvatarFallbackProps) => (
  <AvatarPrimitive.AvatarFallback
    {...props}
    class={cn(
      "rounded-full bg-muted text-muted-foreground flex size-full items-center justify-center text-sm group-data-[size=sm]/avatar:text-xs",
      props.class
    )}
  />
)
type AvatarBadgeProps = ComponentProps<"span">
const AvatarBadge = (props: AvatarBadgeProps) => (
  <span
    data-slot="avatar-badge"
    {...props}
    class={cn(
      "bg-primary text-primary-foreground ring-background absolute right-0 bottom-0 z-10 inline-flex items-center justify-center rounded-full bg-blend-color ring-2 select-none",
      "group-data-[size=sm]/avatar:size-2 group-data-[size=sm]/avatar:[&>svg]:hidden",
      "group-data-[size=default]/avatar:size-2.5 group-data-[size=default]/avatar:[&>svg]:size-2",
      "group-data-[size=lg]/avatar:size-3 group-data-[size=lg]/avatar:[&>svg]:size-2",
      props.class
    )}
  />
)
type AvatarGroupProps = ComponentProps<"div">
const AvatarGroup = (props: AvatarGroupProps) => (
  <div
    data-slot="avatar-group"
    {...props}
    class={cn(
      "group/avatar-group flex -space-x-2 *:data-[slot=avatar]:ring-2 *:data-[slot=avatar]:ring-background",
      props.class
    )}
  />
)
type AvatarGroupCountProps = ComponentProps<"div">
const AvatarGroupCount = (props: AvatarGroupCountProps) => (
  <div
    data-slot="avatar-group-count"
    {...props}
    class={cn(
      "size-8 rounded-full bg-muted text-sm text-muted-foreground group-has-data-[size=lg]/avatar-group:size-10 group-has-data-[size=sm]/avatar-group:size-6 [&>svg]:size-4 group-has-data-[size=lg]/avatar-group:[&>svg]:size-5 group-has-data-[size=sm]/avatar-group:[&>svg]:size-3 relative flex shrink-0 items-center justify-center ring-2 ring-background",
      props.class
    )}
  />
)
export {
  Avatar,
  AvatarBadge,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarImage
}
