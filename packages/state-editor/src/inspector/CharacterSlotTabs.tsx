// Copyright (C) 2026 Piovium Labs
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU Affero General Public License as
// published by the Free Software Foundation, either version 3 of the
// License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the GNU Affero General Public License
// along with this program.  If not, see <http://www.gnu.org/licenses/>.

import { For, Show } from "solid-js";
import { useStateEditorContext } from "../context";
import { getDefinitionName } from "../state/catalog";
import { swapCharacters } from "../state/mutations";
import type { EditorSection, PlayerIndex } from "../state/types";
import { createZoneDropHandlers } from "../ui/dnd";

export function CharacterSlotTabs(props: {
  who: PlayerIndex;
  characterIndex: number;
  onSelectSection: (section: EditorSection) => void;
}) {
  const { gameState, updateState, dragItem, setDragItem, locale, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];

  return (
    <div
      role="tablist"
      aria-label={t("charSlotSwitcherAria", { who: props.who })}
      class="grid grid-cols-3 gap-1.5"
    >
      <For each={[0, 1, 2]} keyed={(slot) => slot}>
        {(slotIndex) => {
          const slotChar = () => player().characters[slotIndex()] ?? null;
          const slotName = () => {
            const ch = slotChar();
            return ch
              ? getDefinitionName(ch.definition, locale())
              : t("unselected");
          };
          const isSelectedSlot = () => props.characterIndex === slotIndex();
          const isActiveSlot = () => {
            const ch = slotChar();
            return Boolean(ch && player().activeCharacterId === ch.id);
          };
          const isDefeatedSlot = () => {
            const ch = slotChar();
            return Boolean(ch && ch.variables.alive === 0);
          };
          const drop = createZoneDropHandlers({
            dragItem,
            setDragItem,
            canAccept: (item) =>
              item.kind === "character" &&
              item.who === props.who &&
              item.index !== slotIndex(),
            onDrop: (item) => {
              if (item.kind !== "character") {
                return;
              }
              const who = props.who;
              const toIndex = slotIndex();
              updateState((draft) =>
                swapCharacters(draft, who, item.index, toIndex),
              );
              props.onSelectSection({
                kind: "character",
                who,
                characterIndex: toIndex,
              });
            },
          });
          return (
            <button
              type="button"
              role="tab"
              aria-selected={isSelectedSlot() ? "true" : "false"}
              title={slotName()}
              draggable={slotChar() ? "true" : "false"}
              onDragStart={(event) => {
                const ch = slotChar();
                if (!ch) {
                  event.preventDefault();
                  return;
                }
                if (event.dataTransfer) {
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(ch.id));
                }
                setDragItem({
                  kind: "character",
                  who: props.who,
                  index: slotIndex(),
                });
              }}
              onDragEnd={() => setDragItem(null)}
              onDragEnter={drop.onDragEnter}
              onDragOver={drop.onDragOver}
              onDragLeave={drop.onDragLeave}
              onDrop={drop.onDrop}
              onClick={() =>
                props.onSelectSection({
                  kind: "character",
                  who: props.who,
                  characterIndex: slotIndex(),
                })
              }
              class={[
                "flex items-center justify-center gap-1.5 rounded-[8px] border px-2 py-1.5 text-[12px] font-medium transition cursor-pointer min-w-0",
                isSelectedSlot()
                  ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                  : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)] hover:border-[var(--gi-editor-border-strong)]",
                drop.dropClass(),
              ]}
            >
              <span class="shrink-0 gi-tabular">{slotIndex() + 1}</span>
              <span class="truncate text-[11px]">{slotName()}</span>
              <Show when={isDefeatedSlot()}>
                <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-danger)] shrink-0" />
              </Show>
              <Show when={!isDefeatedSlot() && isActiveSlot()}>
                <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-success)] shrink-0" />
              </Show>
            </button>
          );
        }}
      </For>
    </div>
  );
}
