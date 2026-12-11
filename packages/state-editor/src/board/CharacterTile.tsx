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

import { For, Show, createMemo } from "solid-js";
import type { CharacterState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { getDefinitionName, getImageUrl } from "../state/catalog";
import {
  AURA_META,
  EDITABLE_AURA_SET,
  type EditableAura,
} from "../state/constants";
import { getCharacterEnergy, getEntityCounterValue } from "../state/ops";
import type { PlayerIndex } from "../state/types";
import { Badge, IssueBadge } from "../ui/Controls";

export function CharacterTile(props: {
  who: PlayerIndex;
  index: number;
  mirrored?: boolean;
  character: CharacterState | null;
  isActive: boolean;
  isSelected: boolean;
  issueCount?: number;
  onClick: () => void;
  onDoubleClick?: () => void;
}) {
  const { locale, t } = useStateEditorContext();

  const auraIcons = createMemo(() => {
    if (!props.character) {
      return [];
    }
    const aura = props.character.variables.aura;
    return EDITABLE_AURA_SET.has(aura)
      ? AURA_META[aura as EditableAura].iconIds
      : [];
  });

  const energyInfo = createMemo(() =>
    props.character ? getCharacterEnergy(props.character) : null,
  );
  const energyLevels = createMemo(() => {
    const max = energyInfo()?.max ?? 0;
    return Array.from({ length: max }, (_, idx) => idx + 1);
  });

  const isDefeated = () => props.character?.variables.alive === 0;
  const charName = () =>
    props.character
      ? getDefinitionName(props.character.definition, locale())
      : t("emptySlotTitle", { index: props.index + 1 });

  return (
    <Show
      when={props.character}
      fallback={
        <button
          type="button"
          onClick={() => props.onClick()}
          class={[
            "gi-char-tile gi-zone-empty-slot aspect-[7/12] rounded-[12px] flex flex-col items-center justify-center gap-1.5 p-2 cursor-pointer transition relative",
            {
              "ring-2 ring-[var(--gi-editor-accent)] !border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)]":
                props.isSelected,
              "hover:border-[var(--gi-editor-accent)]": !props.isSelected,
            },
          ]}
        >
          <Show when={(props.issueCount ?? 0) > 0}>
            <div class="absolute top-1.5 right-1.5">
              <IssueBadge count={props.issueCount ?? 0} />
            </div>
          </Show>
          <span class="w-6 h-6 rounded-full border border-dashed border-[var(--gi-editor-border-strong)] flex items-center justify-center text-[13px] text-[var(--gi-editor-text-tertiary)]">
            +
          </span>
          <span class="text-[11px] font-medium text-[var(--gi-editor-text-secondary)]">
            {t("characterSlotShort", { index: props.index + 1 })}
          </span>
        </button>
      }
    >
      {(char) => (
        <div
          role="button"
          tabindex={0}
          aria-pressed={props.isSelected ? "true" : "false"}
          aria-label={charName()}
          onClick={() => props.onClick()}
          onDblClick={() => props.onDoubleClick?.()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              props.onClick();
            }
          }}
          class={[
            "gi-char-tile relative flex flex-col cursor-pointer select-none rounded-[12px]",
            props.isActive
              ? props.mirrored
                ? "gi-char-active-opp"
                : "gi-char-active-self"
              : "",
          ]}
        >
          <Show when={auraIcons().length > 0}>
            <div class="absolute -top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--gi-editor-surface-elevated)]/92 backdrop-blur-md border border-[var(--gi-editor-border-strong)] shadow-sm pointer-events-none">
              <For each={auraIcons()}>
                {(iconId) => (
                  <img
                    src={getImageUrl({ id: iconId }, "icon")}
                    alt=""
                    draggable="false"
                    class="gi-aura-icon object-contain"
                  />
                )}
              </For>
            </div>
          </Show>

          <Show when={(props.issueCount ?? 0) > 0}>
            <div class="absolute -top-1.5 -right-1.5 z-20">
              <IssueBadge count={props.issueCount ?? 0} />
            </div>
          </Show>

          <div
            class={[
              "gi-board-card relative aspect-[7/12] rounded-[12px] overflow-hidden border transition-all bg-[var(--gi-editor-surface-elevated)]",
              { "opacity-60 grayscale-[0.65]": isDefeated() },
              props.isSelected
                ? "border-[var(--gi-editor-accent)] ring-2 ring-[var(--gi-editor-accent)] shadow-[var(--gi-editor-selected-card-shadow)]"
                : props.isActive
                  ? "border-[var(--gi-editor-success)] ring-2 ring-[var(--gi-editor-success)] shadow-[var(--gi-editor-active-card-shadow)]"
                  : "border-[var(--gi-editor-border-strong)] shadow-[var(--gi-editor-shadow)]",
            ]}
          >
            <img
              src={getImageUrl(char().definition, "card")}
              alt={charName()}
              draggable="false"
              class="w-full h-full object-cover"
            />
            <div
              aria-hidden="true"
              class="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/82 via-black/38 to-transparent pointer-events-none"
            />

            <Show when={isDefeated()}>
              <div class="absolute inset-0 flex items-center justify-center bg-black/35">
                <Badge tone="danger">{t("defeated")}</Badge>
              </div>
            </Show>

            <div class="absolute top-1.5 left-1.5 right-1.5 flex items-start justify-between gap-1 pointer-events-none">
              <span
                class={[
                  "px-1.5 py-0.5 rounded-full text-[11px] font-bold text-white gi-tabular border border-white/25 backdrop-blur-md",
                  isDefeated() ? "bg-black/65" : "bg-[#c42424]/88",
                ]}
              >
                {char().variables.health}
                <span class="gi-char-hp-max text-[9px] opacity-80">
                  /{char().variables.maxHealth}
                </span>
              </span>

              <Show when={(energyInfo()?.max ?? 0) > 0}>
                <div class="flex flex-col items-end gap-0.5 px-1 py-1 rounded-full bg-black/52 border border-white/18 backdrop-blur-md">
                  <For each={energyLevels()}>
                    {(level) => {
                      const filled = () => (energyInfo()?.current ?? 0) >= level;
                      const special = () => Boolean(energyInfo()?.isSpecial);
                      return (
                        <span
                          class={[
                            "gi-char-energy-pip",
                            filled()
                              ? special()
                                ? "gi-char-energy-pip-special"
                                : "gi-char-energy-pip-filled"
                              : "gi-char-energy-pip-empty",
                          ]}
                        />
                      );
                    }}
                  </For>
                </div>
              </Show>
            </div>

            <div class="absolute inset-x-1.5 bottom-1.5 flex flex-col gap-1 pointer-events-none">
              <Show when={char().entities.length > 0}>
                <div class="flex items-center gap-0.5 flex-wrap">
                  <For each={char().entities.slice(0, 4)}>
                    {(entity) => {
                      const counter = () => getEntityCounterValue(entity);
                      return (
                        <div class="relative gi-char-entity-icon rounded-[4px] bg-black/65 border border-white/25 overflow-hidden">
                          <img
                            src={getImageUrl(entity.definition, "icon")}
                            alt=""
                            draggable="false"
                            class="w-full h-full object-contain"
                          />
                          <Show when={typeof counter() === "number"}>
                            <span class="absolute right-0 bottom-0 px-0.5 bg-black/88 text-white text-[8px] font-bold leading-none rounded-tl-[3px] gi-tabular">
                              {counter()}
                            </span>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                  <Show when={char().entities.length > 4}>
                    <span class="px-1 rounded-full bg-black/75 text-white text-[9px] font-semibold gi-tabular">
                      +{char().entities.length - 4}
                    </span>
                  </Show>
                </div>
              </Show>
              <div class="gi-char-name text-[11px] font-medium text-white truncate drop-shadow-sm">
                {charName()}
              </div>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
}
