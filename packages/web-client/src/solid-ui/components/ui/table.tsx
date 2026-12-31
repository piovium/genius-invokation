import { type ComponentProps } from "@solidjs/web"

import { cn } from "#solid-ui/lib/utils"

type TableProps = ComponentProps<"table">

const Table = (props: TableProps) => (
  <div class="relative w-full overflow-x-auto" data-slot="table-container">
    <table data-slot="table" {...props} class={cn("w-full caption-bottom text-sm", props.class)} />
  </div>
)

const TableHeader = (props: ComponentProps<"thead">) => (
  <thead
    data-slot="table-header"
    {...props}
    class={cn("[&_tr]:border-b", props.class)}
  />
)

const TableBody = (props: ComponentProps<"tbody">) => (
  <tbody
    data-slot="table-body"
    {...props}
    class={cn("[&_tr:last-child]:border-0", props.class)}
  />
)

const TableFooter = (props: ComponentProps<"tfoot">) => (
  <tfoot
    data-slot="table-footer"
    {...props}
    class={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", props.class)}
  />
)

const TableRow = (props: ComponentProps<"tr">) => (
  <tr
    data-slot="table-row"
    {...props}
    class={cn("border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-primary/10 data-[state=selected]:hover:bg-primary/15", props.class)}
  />
)

const TableHead = (props: ComponentProps<"th">) => (
  <th
    data-slot="table-head"
    {...props}
    class={cn("h-10 px-2 text-start align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pe-0", props.class)}
  />
)

const TableCell = (props: ComponentProps<"td">) => (
  <td
    data-slot="table-cell"
    {...props}
    class={cn("p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pe-0", props.class)}
  />
)

const TableCaption = (props: ComponentProps<"caption">) => (
  <caption
    data-slot="table-caption"
    {...props}
    class={cn("mt-4 text-sm text-muted-foreground", props.class)}
  />
)

export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  type TableProps
}
