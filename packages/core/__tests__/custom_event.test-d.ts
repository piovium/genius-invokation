import { expectTypeOf, test } from "vitest";
import { customEvent, type CustomEvent } from "../src/data";
import type {
  ContextMetaBase,
  SkillContext,
} from "../src/runtime/skill_context";

declare const event: CustomEvent<number>;
declare const ctx: SkillContext<ContextMetaBase>;

test("custom event declarations determine dispatch mode and payload", () => {
  const queued = customEvent<number>("hit");
  const inline = customEvent<number>("hit", { inline: true });
  expectTypeOf(queued.inline).toEqualTypeOf<false>();
  expectTypeOf(inline.inline).toEqualTypeOf<true>();

  ctx.emitCustomEvent(queued, 1);
  ctx.handleCustomEventInline(inline, 1);
  // @ts-expect-error An inline event cannot be queued.
  ctx.emitCustomEvent(inline, 1);
  // @ts-expect-error A standalone event cannot inherit the current executor.
  ctx.handleCustomEventInline(queued, 1);
  // @ts-expect-error The payload is required.
  ctx.handleCustomEventInline(inline);
  // @ts-expect-error The payload must match the declaration.
  ctx.emitCustomEvent(queued, "one");

  ctx.emitCustomEvent(customEvent());
  ctx.handleCustomEventInline(customEvent(undefined, { inline: true }));
});

test("the declared mode narrows a custom event", () => {
  if (event.inline) {
    ctx.handleCustomEventInline(event, 1);
  } else {
    ctx.emitCustomEvent(event, 1);
  }
});
