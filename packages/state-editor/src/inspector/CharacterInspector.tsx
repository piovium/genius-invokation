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
import { useStateEditorContext } from "../context";
import { formatCharacterEnergyLabels } from "../i18n";
import { getDefinitionName, getImageUrl } from "../state/catalog";
import { AURA_META, AURA_OPTIONS, getAuraLabel } from "../state/constants";
import {
  CORE_CHARACTER_VARIABLE_KEYS,
  canDropDragItem,
  defeatCharacter,
  getCharacter,
  getCharacterEnergy,
  getCharacterTransformFormIds,
  getEntityList,
  getExtraCharacterVariables,
  moveEntity,
  removeCharacter,
  replaceCharacter,
  reviveCharacter,
  swapCharacters,
  transformCharacterDefinition,
} from "../state/ops";
import type { EditorSection, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  Badge,
  Button,
  DisclosureSection,
  DropdownMenu,
  FormRow,
  GroupedSection,
  InspectorHeader,
  NumberStepper,
} from "../ui/Controls";
import { ConfirmModal } from "../ui/Dialog";
import { applyDragImage, createZoneDropHandlers } from "../ui/dnd";
import { CatalogPickerModal } from "./CatalogPickerModal";
import { EntityListPanel, confirmEquipEntity } from "./EntityListPanel";

export function CharacterInspector(props: {
  who: PlayerIndex;
  characterIndex: number;
  onSelectSection: (section: EditorSection) => void;
}) {
  const {
    gameState,
    updateState,
    dragItem,
    setDragItem,
    openModal,
    locale,
    notify,
    t,
  } = useStateEditorContext();
  const player = () => gameState().players[props.who];
  const character = () => player().characters[props.characterIndex] ?? null;

  const openCharacterPicker = (mode: "replace" | "transform" = "replace") => {
    const who = props.who;
    const slot = props.characterIndex;
    const current = character();
    const allowedDefinitionIds =
      mode === "transform" && current
        ? getCharacterTransformFormIds(current.definition.id)
        : undefined;
    openModal(() => (
      <CatalogPickerModal
        kind="character"
        title={t(mode === "transform" ? "transformFormTitle" : "selectCharacter")}
        allowedDefinitionIds={allowedDefinitionIds}
        onSelect={(def) =>
          updateState((draft) => {
            if (mode === "transform") {
              transformCharacterDefinition(draft, who, slot, def);
            } else {
              replaceCharacter(draft, who, slot, def);
            }
          })
        }
      />
    ));
  };

  return (
    <div class="pt-[var(--gi-inspector-pad)] space-y-4">
      <div class="grid grid-cols-3 gap-1.5">
        <For each={[0, 1, 2]}>
          {(slot) => {
            const slotChar = () => player().characters[slot] ?? null;
            const selected = () => props.characterIndex === slot;
            const isActive = () =>
              Boolean(slotChar() && slotChar()?.id === player().activeCharacterId);
            const isDraggingSelf = () => {
              const active = dragItem();
              return Boolean(
                active &&
                  active.kind === "character" &&
                  active.who === props.who &&
                  active.index === slot,
              );
            };
            const slotDrop = createZoneDropHandlers({
              dragItem,
              setDragItem,
              canAccept: (item) =>
                canDropDragItem(gameState(), item, {
                  kind: "character",
                  who: props.who,
                  characterIndex: slot,
                }),
              onDrop: (item) => {
                const who = props.who;
                if (item.kind === "character") {
                  updateState((draft) => {
                    swapCharacters(draft, who, item.index, slot);
                  });
                  props.onSelectSection({
                    kind: "character",
                    who,
                    characterIndex: slot,
                  });
                  return;
                }
                if (item.kind !== "entity") {
                  return;
                }
                const targetCharacter = player().characters[slot];
                const dropped = getEntityList(gameState(), item.target)?.[item.index];
                if (!targetCharacter || !dropped) {
                  return;
                }
                if (dropped.definition.type === "equipment") {
                  confirmEquipEntity(
                    { gameState, updateState, openModal, locale, notify, t },
                    item.target,
                    item.index,
                    who,
                    slot,
                  );
                  return;
                }
                updateState((draft) => {
                  moveEntity(draft, item.target, item.index, {
                    kind: "characterEntities",
                    characterId: targetCharacter.id,
                  });
                });
              },
            });
            const selectSlot = () =>
              props.onSelectSection({
                kind: "character",
                who: props.who,
                characterIndex: slot,
              });
            const slotTitle = () => {
              const ch = slotChar();
              return ch
                ? getDefinitionName(ch.definition, locale())
                : t("characterSlotShort", { index: slot + 1 });
            };
            return (
              <div
                role="button"
                tabindex={0}
                aria-current={selected() ? "true" : undefined}
                title={slotTitle()}
                draggable={slotChar() ? "true" : "false"}
                onClick={selectSlot}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectSlot();
                  }
                }}
                onDragStart={(e) => {
                  const ch = slotChar();
                  if (!ch) {
                    e.preventDefault();
                    return;
                  }
                  if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", String(ch.id));
                  }
                  applyDragImage(e, e.currentTarget);
                  setDragItem({
                    kind: "character",
                    who: props.who,
                    index: slot,
                  });
                }}
                onDragEnd={() => setDragItem(null)}
                onDragEnter={slotDrop.onDragEnter}
                onDragOver={slotDrop.onDragOver}
                onDragLeave={slotDrop.onDragLeave}
                onDrop={slotDrop.onDrop}
                class={[
                  "px-2.5 py-2 rounded-[10px] border text-left transition flex items-center gap-2",
                  slotChar()
                    ? "cursor-grab active:cursor-grabbing"
                    : "cursor-pointer",
                  selected()
                    ? "border-[var(--gi-editor-accent)] ring-1 ring-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] shadow-[var(--gi-editor-control-shadow)]"
                    : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] hover:border-[var(--gi-editor-border-strong)]",
                  slotChar()?.variables.alive === 0 ? "opacity-55" : "",
                  isDraggingSelf() ? "gi-dragging" : "",
                  slotDrop.dropClass(),
                ]}
              >
                <Show
                  when={slotChar()}
                  fallback={
                    <span class="w-6 h-6 rounded-full border border-dashed border-[var(--gi-editor-border-strong)] flex items-center justify-center text-[11px] text-[var(--gi-editor-text-secondary)] shrink-0">
                      +
                    </span>
                  }
                >
                  {(ch) => (
                    <img
                      src={getImageUrl(ch().definition, "icon")}
                      alt=""
                      draggable="false"
                      class="w-6 h-6 rounded-full object-cover border border-[var(--gi-editor-border)] shrink-0"
                    />
                  )}
                </Show>
                <div class="min-w-0 flex-1">
                  <div class="text-[11px] font-semibold truncate">
                    {slotTitle()}
                  </div>
                  <Show when={slotChar()}>
                    {(ch) => (
                      <div class="flex items-center gap-1 text-[10px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                        <Show when={isActive()}>
                          <span class="w-1.5 h-1.5 rounded-full bg-[var(--gi-editor-success)] shrink-0" />
                        </Show>
                        <span>
                          {ch().variables.health}/{ch().variables.maxHealth}
                        </span>
                      </div>
                    )}
                  </Show>
                </div>
              </div>
            );
          }}
        </For>
      </div>

      <Show
        when={character()}
        fallback={
          <div class="space-y-4">
            <InspectorHeader
              flushTop={false}
              title={t("characterUnselectedTitle", {
                index: props.characterIndex + 1,
              })}
              subtitle={t("characterSideSubtitle", {
                who: props.who,
                side: t(props.who === 0 ? "selfSide" : "opponentSide"),
              })}
            />
            <GroupedSection>
              <AddRowButton
                label={t("selectCharacter")}
                onClick={() => openCharacterPicker("replace")}
              />
            </GroupedSection>
          </div>
        }
      >
        {(current) => {
          const defeated = () => current().variables.alive === 0;
          const isActive = () => player().activeCharacterId === current().id;
          const energyInfo = createMemo(() => {
            const info = getCharacterEnergy(current());
            return { ...info, ...formatCharacterEnergyLabels(info, t) };
          });
          const extraVariables = createMemo(() =>
            getExtraCharacterVariables(current()),
          );
          const extraVarConfigs = createMemo(() => {
            const specialVar = current().definition.specialEnergy?.variableName;
            return Object.fromEntries(
              Object.entries(current().definition.varConfigs).filter(
                ([key]) =>
                  !CORE_CHARACTER_VARIABLE_KEYS.has(key) && key !== specialVar,
              ),
            );
          });
          const missingExtraVars = createMemo(() => {
            const existing = new Set(extraVariables().map(([key]) => key));
            return Object.keys(extraVarConfigs()).filter(
              (key) => !existing.has(key),
            );
          });
          const characterName = () =>
            getDefinitionName(current().definition, locale());

          const setCharVar = (key: string, value: number) => {
            const targetId = current().id;
            updateState(
              (draft) => {
                const target = getCharacter(draft, targetId);
                if (!target || target.variables[key] === value) {
                  return false;
                }
                target.variables[key] = value;
              },
              { coalesceKey: `char:${targetId}:var:${key}` },
            );
          };

          const canTransform = createMemo(
            () => getCharacterTransformFormIds(current().definition.id).length > 0,
          );

          return (
            <div class="space-y-5">
              <InspectorHeader
                flushTop={false}
                title={t("characterTitle", {
                  index: props.characterIndex + 1,
                  name: characterName(),
                })}
                subtitle={`#${current().id} · Def ${current().definition.id}`}
                actions={
                  <div class="flex items-center gap-1">
                    <Show when={canTransform()}>
                      <Button
                        size="sm"
                        variant="accentSoft"
                        onClick={() => openCharacterPicker("transform")}
                      >
                        {t("transformForm")}
                      </Button>
                    </Show>
                    <DropdownMenu
                      items={[
                        {
                          label: t("changeCharacter"),
                          onClick: () => openCharacterPicker("replace"),
                        },
                        ...(props.characterIndex > 0
                          ? [
                              {
                                label: t("moveLeft"),
                                onClick: () => {
                                  const who = props.who;
                                  const from = props.characterIndex;
                                  updateState((draft) => {
                                    swapCharacters(draft, who, from, from - 1);
                                  });
                                  props.onSelectSection({
                                    kind: "character",
                                    who,
                                    characterIndex: from - 1,
                                  });
                                },
                              },
                            ]
                          : []),
                        ...(props.characterIndex < 2
                          ? [
                              {
                                label: t("moveRight"),
                                onClick: () => {
                                  const who = props.who;
                                  const from = props.characterIndex;
                                  updateState((draft) => {
                                    swapCharacters(draft, who, from, from + 1);
                                  });
                                  props.onSelectSection({
                                    kind: "character",
                                    who,
                                    characterIndex: from + 1,
                                  });
                                },
                              },
                            ]
                          : []),
                        {
                          label: t("removeCharacter"),
                          tone: "danger",
                          dividerBefore: true,
                          onClick: () => {
                            const who = props.who;
                            const slot = props.characterIndex;
                            updateState((draft) => {
                              removeCharacter(draft, who, slot);
                            });
                          },
                        },
                      ]}
                    />
                  </div>
                }
              />

              <GroupedSection title={t("characterStatusTitle")}>
                <FormRow label={t("activeCharacterLabel")}>
                  <div class="flex items-center gap-2">
                    <Show when={isActive()}>
                      <Badge tone="success">{t("board.activeCharacter")}</Badge>
                    </Show>
                    <Show when={!isActive() && !defeated()}>
                      <Button
                        size="sm"
                        variant="accentSoft"
                        onClick={() => {
                          const who = props.who;
                          const id = current().id;
                          updateState((draft) => {
                            draft.players[who].activeCharacterId = id;
                          });
                        }}
                      >
                        {t("setActiveCharacter")}
                      </Button>
                    </Show>
                    <Show
                      when={defeated()}
                      fallback={
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            const targetId = current().id;
                            const name = characterName();
                            openModal(() => (
                              <ConfirmModal
                                title={t("defeatConfirmTitle")}
                                message={t("defeatConfirmMessage", { name })}
                                confirmLabel={t("defeatConfirmButton")}
                                confirmTone="danger"
                                onConfirm={() =>
                                  updateState((draft) => {
                                    defeatCharacter(draft, targetId);
                                  })
                                }
                              />
                            ));
                          }}
                        >
                          {t("defeatAction")}
                        </Button>
                      }
                    >
                      <Show when={defeated()}>
                        <Badge tone="danger">{t("defeated")}</Badge>
                      </Show>
                      <Button
                        size="sm"
                        variant="accentSoft"
                        onClick={() => {
                          const targetId = current().id;
                          updateState((draft) => {
                            reviveCharacter(draft, targetId);
                          });
                        }}
                      >
                        {t("reviveAction")}
                      </Button>
                    </Show>
                  </div>
                </FormRow>

                <FormRow label={t("healthLabel")}>
                  <NumberStepper
                    ariaLabel={t("healthLabel")}
                    disabled={defeated()}
                    value={current().variables.health}
                    min={defeated() ? 0 : 1}
                    max={current().definition.varConfigs.health.upperBound}
                    onChange={(val) => setCharVar("health", val)}
                  />
                </FormRow>

                <FormRow label={t("maxHealthLabel")}>
                  <NumberStepper
                    ariaLabel={t("maxHealthLabel")}
                    value={current().variables.maxHealth}
                    min={current().definition.varConfigs.maxHealth.lowerBound}
                    max={current().definition.varConfigs.maxHealth.upperBound}
                    onChange={(val) => setCharVar("maxHealth", val)}
                  />
                </FormRow>

                <FormRow label={energyInfo().label}>
                  <NumberStepper
                    ariaLabel={energyInfo().label}
                    disabled={defeated()}
                    value={energyInfo().current}
                    min={0}
                    max={energyInfo().max}
                    onChange={(val) =>
                      setCharVar(energyInfo().variableName, val)
                    }
                  />
                </FormRow>

                <Show when={!energyInfo().isSpecial}>
                  <FormRow label={t("maxEnergyLabel")}>
                    <NumberStepper
                      ariaLabel={t("maxEnergyLabel")}
                      value={current().variables.maxEnergy}
                      min={current().definition.varConfigs.maxEnergy.lowerBound}
                      max={current().definition.varConfigs.maxEnergy.upperBound}
                      onChange={(val) => setCharVar("maxEnergy", val)}
                    />
                  </FormRow>
                </Show>

                <div class="px-3.5 py-2.5 space-y-2">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[13px] font-medium text-[var(--gi-editor-text)]">
                      {t("auraLabel")}
                    </span>
                    <span class="text-[11px] text-[var(--gi-editor-text-secondary)]">
                      {getAuraLabel(current().variables.aura, t)}
                    </span>
                  </div>
                  <div class="flex flex-wrap gap-1.5">
                    <For each={AURA_OPTIONS}>
                      {(aura) => {
                        const selected = () => current().variables.aura === aura;
                        const icons = AURA_META[aura].iconIds;
                        return (
                          <button
                            type="button"
                            aria-pressed={selected() ? "true" : "false"}
                            disabled={defeated()}
                            title={getAuraLabel(aura, t)}
                            onClick={() => setCharVar("aura", aura)}
                            class={[
                              "px-2.5 py-1 rounded-[8px] border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed transition disabled:opacity-45",
                              selected()
                                ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] shadow-[var(--gi-editor-control-shadow)]"
                                : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] hover:border-[var(--gi-editor-border-strong)]",
                            ]}
                          >
                            <For each={icons}>
                              {(iconId) => (
                                <img
                                  src={getImageUrl({ id: iconId }, "icon")}
                                  alt=""
                                  class="w-3.5 h-3.5 object-contain"
                                />
                              )}
                            </For>
                            <span>{getAuraLabel(aura, t)}</span>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>
              </GroupedSection>

              <Show when={extraVariables().length > 0 || missingExtraVars().length > 0}>
                <DisclosureSection title={t("extraVariablesTitle")}>
                  <For each={extraVariables()}>
                    {([key, value]) => {
                      const config = () => extraVarConfigs()[key];
                      return (
                        <FormRow
                          label={key}
                          description={(() => {
                            const cfg = config();
                            return cfg
                              ? `${cfg.lowerBound} .. ${cfg.upperBound}`
                              : undefined;
                          })()}
                        >
                          <NumberStepper
                            ariaLabel={key}
                            value={value}
                            min={config()?.lowerBound}
                            max={config()?.upperBound}
                            onChange={(val) => setCharVar(key, val)}
                          />
                        </FormRow>
                      );
                    }}
                  </For>
                  <Show when={missingExtraVars().length > 0}>
                    <div class="p-3 flex flex-wrap gap-1.5">
                      <For each={missingExtraVars()}>
                        {(key) => (
                          <Button
                            size="sm"
                            onClick={() =>
                              setCharVar(
                                key,
                                extraVarConfigs()[key]?.initialValue ?? 0,
                              )
                            }
                          >
                            + {key}
                          </Button>
                        )}
                      </For>
                    </div>
                  </Show>
                </DisclosureSection>
              </Show>

              <EntityListPanel
                target={{ kind: "characterEntities", characterId: current().id }}
                characterContext={current()}
                disabled={defeated()}
              />
            </div>
          );
        }}
      </Show>
    </div>
  );
}
