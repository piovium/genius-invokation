## Writing Components

- Prefer UI components from `#solid-ui`. If a component is missing, generate it with `pnpm solidui-cli add <component>` from `packages/web-client`. Never import `@ui-sdk/solid` directly in application code outside `src/solid-ui`.
- Prefer UnoCSS atomic classes over external CSS. External CSS is appropriate for styles reused in multiple places, complex or custom media queries, or complex relational selectors.
