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
import type { EntityDefinition, EntityState } from "@gi-tcg/core";
import { useStateEditorContext } from "../context";
import { formatCharacterEnergyLabels } from "../i18n";
import { getImageUrl } from "../state/assets";
import {
  getDefinitionName,
  getEntityVisibleVarBadges,
} from "../state/catalog";
import {
  AURA_META,
  AURA_OPTIONS,
  CHARACTER_ENTITY_FILTER_TAGS,
  EQUIPMENT_CATEGORY_KEYS,
  getAuraLabel,
} from "../state/constants";
import { createEntityState } from "../state/factory";
import {
  CORE_CHARACTER_VARIABLE_KEYS,
  getCharacter,
  getCharacterEnergy,
  getExtraCharacterVariables,
} from "../state/lookup";
import {
  addEntity,
  allocateNextId,
  cloneEntity,
  defeatCharacter,
  moveEntity,
  removeEntity,
  reviveCharacter,
  swapCharacters,
} from "../state/mutations";
import {
  computeReorderDelta,
  findDuplicateDefinitionIndex,
  findExistingCategoryConflict,
  getCharacterTransformFormIds,
  getEquipmentCategory,
  getEquipmentInvalidity,
  isConflictEquipmentCategory,
} from "../state/rules";
import type { EditorSection, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  Badge,
  Button,
  EmptyState,
  FormRow,
  NumberStepper,
} from "../ui/Controls";
import { EntityRow } from "../ui/EntityRow";
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, TrashIcon } from "../ui/Icons";
import { createZoneDropHandlers } from "../ui/dnd";
import { ConfirmModal } from "../ui/Modal";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { VariableGrid } from "./VariableGrid";
import { openCharacterPickerModal } from "./actions";
import { EntityDetailModal } from "./modals/EntityDetailModal";
import { EntityPickerModal } from "./modals/EntityPickerModal";

export function CharacterInspector(props: {
  who: PlayerIndex;
  characterIndex: number;
  onSelectSection: (section: EditorSection) => void;
}) {
  const { gameState, updateState, dragItem, setDragItem, openModal, locale, t } =
    useStateEditorContext();
  const player = () => gameState().players[props.who];
  const character = () => player().characters[props.characterIndex] ?? null;

  const openCharacterPicker = (mode: "replace" | "transform" = "replace") =>
    openCharacterPickerModal(
      { gameState, updateState, openModal },
      props.who,
      props.characterIndex,
      mode,
    );

  return (
    <div class="space-y-4">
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

      <Show
        when={character()}
        fallback={
          <div class="space-y-4">
            <InspectorHeader
              title={t("characterUnselectedTitle", {
                index: props.characterIndex + 1,
              })}
              subtitle={t("characterSideSubtitle", {
                who: props.who,
                side: t(props.who === 0 ? "selfSide" : "opponentSide"),
              })}
            />
            <AddRowButton
              label={t("selectCharacter")}
              onClick={() => openCharacterPicker("replace")}
            />
          </div>
        }
      >
        {(current) => {
          const defeated = () => current().variables.alive === 0;
          const isActive = () => player().activeCharacterId === current().id;
          const energyInfo = createMemo(() => {
            const info = getCharacterEnergy(current());
            return {
              ...info,
              ...formatCharacterEnergyLabels(info, t),
            };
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
          const hasMissingExtraVars = createMemo(() => {
            const existing = new Set(extraVariables().map(([key]) => key));
            return Object.keys(extraVarConfigs()).some(
              (key) => !existing.has(key),
            );
          });
          const characterName = () =>
            getDefinitionName(current().definition, locale());

          const setCharacterVar = (key: string, value: number) => {
            const targetId = current().id;
            updateState((draft) => {
              const target = getCharacter(draft, targetId);
              if (target) {
                target.variables[key] = value;
              }
            });
          };

          const openDefeatConfirm = () => {
            const targetId = current().id;
            const name = characterName();
            openModal(() => (
              <ConfirmModal
                title={t("defeatConfirmTitle")}
                message={t("defeatConfirmMessage", { name })}
                confirmText={t("defeatConfirmButton")}
                onConfirm={() => {
                  updateState((draft) => {
                    defeatCharacter(draft, targetId);
                  });
                }}
              />
            ));
          };

          const canTransform = createMemo(
            () => getCharacterTransformFormIds(current().definition.id).length > 0,
          );

          return (
            <div class="space-y-5">
              <InspectorHeader
                title={t("characterTitle", {
                  index: props.characterIndex + 1,
                  name: characterName(),
                })}
                subtitle={`${t("characterSideSubtitle", {
                  who: props.who,
                  side: t(props.who === 0 ? "selfSide" : "opponentSide"),
                })} · #${current().id} · Def ${current().definition.id}`}
                actions={
                  <Show when={canTransform()}>
                    <Button
                      size="sm"
                      onClick={() => openCharacterPicker("transform")}
                    >
                      {t("transformForm")}
                    </Button>
                  </Show>
                }
              />

              <div class="flex items-center gap-3 rounded-[10px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] p-3">
                <button
                  type="button"
                  title={t("changeCharacter")}
                  onClick={() => openCharacterPicker("replace")}
                  class="group relative w-[clamp(52px,10cqi,80px)] aspect-[7/12] shrink-0 rounded-[8px] overflow-hidden border border-[var(--gi-editor-border)] bg-[var(--gi-editor-zone-bg)] cursor-pointer"
                >
                  <img
                    src={getImageUrl(current().definition, "card")}
                    alt={characterName()}
                    class={[
                      "w-full h-full object-cover object-center block transition-transform duration-150 group-hover:scale-105",
                      defeated() ? "grayscale opacity-55" : "",
                    ]}
                  />
                  <span class="pointer-events-none absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-center text-[10px] font-medium text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                    {t("changeCharacterShort")}
                  </span>
                </button>

                <div class="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-1.5">
                    <Show when={isActive()}>
                      <Badge tone="success">{t("activeCharacter")}</Badge>
                    </Show>
                    <Show when={defeated()}>
                      <Badge tone="danger">{t("defeatedFull")}</Badge>
                    </Show>
                    <Show when={!isActive() && !defeated()}>
                      <Button
                        size="sm"
                        variant="accentSoft"
                        onClick={() => {
                          const who = props.who;
                          const targetId = current().id;
                          updateState((draft) => {
                            draft.players[who].activeCharacterId = targetId;
                          });
                        }}
                      >
                        {t("setActive")}
                      </Button>
                    </Show>
                  </div>

                  <Show
                    when={defeated()}
                    fallback={
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={openDefeatConfirm}
                      >
                        {t("markDefeated")}
                      </Button>
                    }
                  >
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
                      {t("reviveCharacter")}
                    </Button>
                  </Show>
                </div>
              </div>

              <GroupedSection title={t("baseAttributes")}>
                <FormRow label={t("health")}>
                  <div class="flex items-center gap-1.5">
                    <Show
                      when={
                        !defeated() &&
                        current().variables.health <
                          current().variables.maxHealth
                      }
                    >
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() =>
                          setCharacterVar("health", current().variables.maxHealth)
                        }
                      >
                        {t("fullHealth")}
                      </Button>
                    </Show>
                    <NumberStepper
                      ariaLabel={t("health")}
                      value={current().variables.health}
                      min={0}
                      disabled={defeated()}
                      onChange={(value) => setCharacterVar("health", value)}
                    />
                  </div>
                </FormRow>
                <FormRow label={t("maxHealth")}>
                  <NumberStepper
                    ariaLabel={t("maxHealth")}
                    value={current().variables.maxHealth}
                    min={1}
                    disabled={defeated()}
                    onChange={(value) => setCharacterVar("maxHealth", value)}
                  />
                </FormRow>
                <FormRow
                  label={energyInfo().label}
                  hint={
                    energyInfo().isSpecial
                      ? t("maxHint", { max: energyInfo().max })
                      : t("currentMaxHint", {
                          max: current().variables.maxEnergy,
                        })
                  }
                >
                  <div class="flex flex-wrap items-center justify-end gap-2">
                    <Show
                      when={energyInfo().max >= 1 && energyInfo().max <= 5}
                      fallback={
                        <Show when={energyInfo().max > 5}>
                          <Button
                            size="sm"
                            variant="subtle"
                            disabled={
                              defeated() ||
                              energyInfo().current >= energyInfo().max
                            }
                            onClick={() =>
                              setCharacterVar(
                                energyInfo().variableName,
                                energyInfo().max,
                              )
                            }
                          >
                            {t("fullEnergy")}
                          </Button>
                        </Show>
                      }
                    >
                      <div
                        class="flex items-center gap-1"
                        role="group"
                        aria-label={energyInfo().label}
                      >
                        <For
                          each={Array.from(
                            { length: energyInfo().max },
                            (_, idx) => idx + 1,
                          )}
                          keyed={(level) => level}
                        >
                          {(level) => {
                            const filled = () =>
                              energyInfo().current >= level();
                            const nextValue = () =>
                              energyInfo().current === level()
                                ? level() - 1
                                : level();
                            return (
                              <button
                                type="button"
                                disabled={defeated()}
                                aria-label={t("energyPipAria", {
                                  value: nextValue(),
                                  label: energyInfo().label,
                                })}
                                title={t("energyPipAria", {
                                  value: nextValue(),
                                  label: energyInfo().label,
                                })}
                                onClick={() =>
                                  setCharacterVar(
                                    energyInfo().variableName,
                                    nextValue(),
                                  )
                                }
                                class={[
                                  "w-4 h-4 rounded-full border transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                                  filled()
                                    ? energyInfo().isSpecial
                                      ? "border-[var(--gi-editor-special-text)] bg-[var(--gi-editor-special-text)]"
                                      : "border-[var(--gi-editor-energy-text)] bg-[var(--gi-editor-energy-text)]"
                                    : "border-[var(--gi-editor-border-strong)] bg-transparent hover:border-[var(--gi-editor-text-secondary)]",
                                ]}
                              />
                            );
                          }}
                        </For>
                      </div>
                    </Show>
                    <NumberStepper
                      ariaLabel={energyInfo().label}
                      hideSteppers={
                        energyInfo().max >= 1 && energyInfo().max <= 5
                      }
                      widthClass={
                        energyInfo().max >= 1 && energyInfo().max <= 5
                          ? "w-10"
                          : undefined
                      }
                      value={energyInfo().current}
                      min={0}
                      disabled={defeated()}
                      onChange={(value) =>
                        setCharacterVar(energyInfo().variableName, value)
                      }
                    />
                  </div>
                </FormRow>
                <Show when={!energyInfo().isSpecial}>
                  <FormRow label={t("maxEnergy")}>
                    <NumberStepper
                      ariaLabel={t("maxEnergy")}
                      value={current().variables.maxEnergy}
                      min={0}
                      disabled={defeated()}
                      onChange={(value) => setCharacterVar("maxEnergy", value)}
                    />
                  </FormRow>
                </Show>
                <FormRow label={t("elementAura")} stacked>
                  <div class="flex flex-wrap gap-1.5">
                    <For each={AURA_OPTIONS} keyed={(aura) => aura}>
                      {(aura) => {
                        const selected = () =>
                          current().variables.aura === aura();
                        const icons = () => AURA_META[aura()].iconIds;
                        return (
                          <button
                            type="button"
                            disabled={defeated()}
                            onClick={() => setCharacterVar("aura", aura())}
                            class={[
                              "inline-flex items-center gap-1 rounded-[8px] border px-2 py-1 text-[12px] font-medium transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                              selected()
                                ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                                : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                            ]}
                          >
                            <For each={icons()} keyed={(id) => id}>
                              {(id) => (
                                <img
                                  src={getImageUrl({ id: id() }, "icon")}
                                  alt=""
                                  class="w-3.5 h-3.5 rounded-full object-cover block"
                                />
                              )}
                            </For>
                            <span>{getAuraLabel(aura(), t)}</span>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </FormRow>
              </GroupedSection>

              <Show when={extraVariables().length > 0 || hasMissingExtraVars()}>
                <DisclosureSection
                  title={t("extraVariables")}
                  summary={t("countItems", { count: extraVariables().length })}
                  defaultOpen
                >
                  <VariableGrid
                    entries={extraVariables()}
                    varConfigs={extraVarConfigs()}
                    disabled={defeated()}
                    onChange={setCharacterVar}
                    onRestoreDefaults={(defaults) => {
                      const targetId = current().id;
                      updateState((draft) => {
                        const target = getCharacter(draft, targetId);
                        if (!target) {
                          return false;
                        }
                        Object.entries(defaults).forEach(([key, value]) => {
                          target.variables[key] = value;
                        });
                      });
                    }}
                  />
                </DisclosureSection>
              </Show>

              <CharacterEntitiesSection
                who={props.who}
                character={current()}
                defeated={defeated()}
              />
            </div>
          );
        }}
      </Show>
    </div>
  );
}

function CharacterEntitiesSection(props: {
  who: PlayerIndex;
  character: {
    readonly id: number;
    readonly entities: readonly EntityState[];
    readonly definition: {
      readonly id: number;
      readonly tags: readonly string[];
    };
  };
  defeated: boolean;
}) {
  const { updateState, openModal, locale, t } = useStateEditorContext();

  const handleSelectDefinition = (
    definition: EntityDefinition,
    closePicker: () => void,
  ) => {
    const chId = props.character.id;
    const currentLocale = locale();
    const invalidity = getEquipmentInvalidity(
      definition,
      props.character.definition,
    );
    if (invalidity) {
      const entityName = getDefinitionName(definition, currentLocale);
      const message =
        invalidity === "weapon"
          ? t("invalidWeaponMessage", { name: entityName })
          : t("invalidTalentMessage", { name: entityName });
      openModal(() => (
        <ConfirmModal
          title={t("invalidEntityTitle")}
          message={message}
          confirmText={t("gotIt")}
          tone="primary"
          showCancel={false}
        />
      ));
      return;
    }

    const duplicateIndex = findDuplicateDefinitionIndex(
      props.character.entities,
      definition.id,
    );
    if (duplicateIndex !== -1) {
      openModal(() => (
        <ConfirmModal
          title={t("duplicateEntityTitle")}
          message={t("duplicateCharacterEntityMessage", {
            name: getDefinitionName(definition, currentLocale),
          })}
          confirmText={t("confirmOverride")}
          onConfirm={() => {
            updateState((draft) => {
              const targetChar = getCharacter(draft, chId);
              if (!targetChar) {
                return;
              }
              const liveIndex = findDuplicateDefinitionIndex(
                targetChar.entities,
                definition.id,
              );
              if (liveIndex !== -1) {
                targetChar.entities.splice(
                  liveIndex,
                  1,
                  createEntityState(definition, allocateNextId(draft)),
                );
              } else {
                addEntity(
                  draft,
                  { kind: "characterEntities", characterId: chId },
                  definition,
                );
              }
            });
            closePicker();
          }}
        />
      ));
      return;
    }

    const conflict = findExistingCategoryConflict(
      props.character.entities,
      definition,
    );
    if (conflict) {
      const existingEntity = props.character.entities[conflict.index];
      const categoryLabel = t(EQUIPMENT_CATEGORY_KEYS[conflict.category]);
      openModal(() => (
        <ConfirmModal
          title={t("existingCategoryTitle", { category: categoryLabel })}
          message={t("replaceCategoryMessage", {
            category: categoryLabel,
            existing: existingEntity
              ? getDefinitionName(existingEntity.definition, currentLocale)
              : "",
            incoming: getDefinitionName(definition, currentLocale),
          })}
          confirmText={t("confirmReplace")}
          onConfirm={() => {
            updateState((draft) => {
              const targetChar = getCharacter(draft, chId);
              if (!targetChar) {
                return;
              }
              const liveConflict = findExistingCategoryConflict(
                targetChar.entities,
                definition,
              );
              if (liveConflict) {
                targetChar.entities.splice(
                  liveConflict.index,
                  1,
                  createEntityState(definition, allocateNextId(draft)),
                );
              } else {
                addEntity(
                  draft,
                  { kind: "characterEntities", characterId: chId },
                  definition,
                );
              }
            });
            closePicker();
          }}
        />
      ));
      return;
    }

    updateState((draft) => {
      addEntity(
        draft,
        { kind: "characterEntities", characterId: chId },
        definition,
      );
    });
    closePicker();
  };

  const openAddEntityModal = () => {
    openModal(() => {
      let dialogRef!: HTMLDialogElement;
      return (
        <EntityPickerModal
          ref={(el) => {
            dialogRef = el;
          }}
          type="characterEntities"
          showTypeFilter
          showTagFilter
          availableTags={CHARACTER_ENTITY_FILTER_TAGS}
          maxResults={60}
          onSelect={(definition) =>
            handleSelectDefinition(definition, () => dialogRef.close())
          }
        />
      );
    });
  };

  return (
    <GroupedSection title={t("characterEntitiesTitle")}>
      <Show
        when={props.character.entities.length > 0}
        fallback={<EmptyState title={t("noCharacterEntities")} />}
      >
        <div>
          <For each={props.character.entities} keyed={(entity) => entity.id}>
            {(entity, index) => {
              const mode = () =>
                entity().definition.type === "status" ? "icon" : "card";
              const target = () =>
                ({
                  kind: "characterEntities",
                  characterId: props.character.id,
                }) as const;
              return (
                <EntityRow
                  imageSrc={getImageUrl(entity().definition, mode())}
                  imageMode={mode()}
                  title={getDefinitionName(entity().definition, locale())}
                  runtimeId={entity().id}
                  definition={entity().definition}
                  tags={getEntityVisibleVarBadges(entity())}
                  onInspect={() => {
                    const entityId = entity().id;
                    openModal(() => (
                      <EntityDetailModal
                        area="characterEntities"
                        entityId={entityId}
                      />
                    ));
                  }}
                  dragItem={
                    props.defeated
                      ? undefined
                      : {
                          kind: "entity",
                          target: target(),
                          index: index(),
                          entityId: entity().id,
                        }
                  }
                  canAcceptReorder={(item) =>
                    !props.defeated &&
                    item.kind === "entity" &&
                    item.target.kind === "characterEntities" &&
                    item.target.characterId === props.character.id &&
                    item.index !== index()
                  }
                  onReorderDrop={(item, position) => {
                    if (item.kind !== "entity") {
                      return;
                    }
                    const delta = computeReorderDelta(
                      item.index,
                      index(),
                      position,
                    );
                    if (delta !== 0) {
                      const listTarget = target();
                      const toIndex = item.index + delta;
                      updateState((draft) => {
                        moveEntity(draft, listTarget, item.index, listTarget, toIndex);
                      });
                    }
                  }}
                  actions={[
                    {
                      label: t("remove"),
                      icon: <TrashIcon class="w-3.5 h-3.5" />,
                      tone: "danger",
                      disabled: props.defeated,
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          removeEntity(draft, listTarget, fromIndex);
                        });
                      },
                    },
                  ]}
                  menuActions={[
                    {
                      label: t("detail"),
                      tone: "accent",
                      onClick: () => {
                        const entityId = entity().id;
                        openModal(() => (
                          <EntityDetailModal
                            area="characterEntities"
                            entityId={entityId}
                          />
                        ));
                      },
                    },
                    {
                      label: t("duplicateWithState"),
                      icon: <CopyIcon class="w-3.5 h-3.5" />,
                      disabled:
                        props.defeated ||
                        isConflictEquipmentCategory(
                          getEquipmentCategory(entity().definition),
                        ),
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          const targetChar = getCharacter(
                            draft,
                            listTarget.characterId,
                          );
                          const currentEntity = targetChar?.entities[fromIndex];
                          if (
                            !currentEntity ||
                            isConflictEquipmentCategory(
                              getEquipmentCategory(currentEntity.definition),
                            )
                          ) {
                            return false;
                          }
                          cloneEntity(draft, listTarget, fromIndex);
                        });
                      },
                    },
                    {
                      label: t("moveUpTitle"),
                      icon: <ArrowUpIcon class="w-3.5 h-3.5" />,
                      disabled: props.defeated || index() === 0,
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          moveEntity(
                            draft,
                            listTarget,
                            fromIndex,
                            listTarget,
                            fromIndex - 1,
                          );
                        });
                      },
                    },
                    {
                      label: t("moveDownTitle"),
                      icon: <ArrowDownIcon class="w-3.5 h-3.5" />,
                      disabled:
                        props.defeated ||
                        index() >= props.character.entities.length - 1,
                      onClick: () => {
                        const listTarget = target();
                        const fromIndex = index();
                        updateState((draft) => {
                          moveEntity(
                            draft,
                            listTarget,
                            fromIndex,
                            listTarget,
                            fromIndex + 1,
                          );
                        });
                      },
                    },
                  ]}
                />
              );
            }}
          </For>
        </div>
      </Show>

      <AddRowButton
        variant="row"
        label={t("appendEntity")}
        disabled={props.defeated}
        onClick={openAddEntityModal}
      />
    </GroupedSection>
  );
}
