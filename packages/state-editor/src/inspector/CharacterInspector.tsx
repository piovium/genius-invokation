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
import { getImageUrl } from "../state/assets";
import { getDefinitionName } from "../state/catalog";
import { AURA_META, AURA_OPTIONS, getAuraLabel } from "../state/constants";
import {
  CORE_CHARACTER_VARIABLE_KEYS,
  getCharacter,
  getCharacterEnergy,
  getExtraCharacterVariables,
} from "../state/lookup";
import {
  defeatCharacter,
  removeCharacter,
  reviveCharacter,
} from "../state/mutations";
import { getCharacterTransformFormIds } from "../state/rules";
import type { EditorSection, PlayerIndex } from "../state/types";
import {
  ActionMenu,
  AddRowButton,
  Badge,
  Button,
  FormRow,
  NumberStepper,
} from "../ui/Controls";
import { TrashIcon } from "../ui/Icons";
import { ConfirmModal } from "../ui/Modal";
import {
  DisclosureSection,
  GroupedSection,
  InspectorHeader,
} from "../ui/Surface";
import { CharacterEntitiesSection } from "./CharacterEntitiesSection";
import { CharacterSlotTabs } from "./CharacterSlotTabs";
import { VariableGrid } from "./VariableGrid";
import { openCharacterPickerModal } from "./actions";

export function CharacterInspector(props: {
  who: PlayerIndex;
  characterIndex: number;
  onSelectSection: (section: EditorSection) => void;
}) {
  const { gameState, updateState, openModal, locale, t } =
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
      <CharacterSlotTabs
        who={props.who}
        characterIndex={props.characterIndex}
        onSelectSection={props.onSelectSection}
      />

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
            updateState(
              (draft) => {
                const target = getCharacter(draft, targetId);
                if (!target) {
                  return false;
                }
                if (target.variables[key] === value) {
                  return false;
                }
                target.variables[key] = value;
              },
              { coalesceKey: `char:${targetId}:var:${key}` },
            );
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
                flushTop={false}
                title={t("characterTitle", {
                  index: props.characterIndex + 1,
                  name: characterName(),
                })}
                subtitle={`${t("characterSideSubtitle", {
                  who: props.who,
                  side: t(props.who === 0 ? "selfSide" : "opponentSide"),
                })} · #${current().id} · Def ${current().definition.id}`}
                actions={
                  <div class="flex items-center gap-1">
                    <Show when={canTransform()}>
                      <Button
                        size="sm"
                        onClick={() => openCharacterPicker("transform")}
                      >
                        {t("transformForm")}
                      </Button>
                    </Show>
                    <ActionMenu
                      items={[
                        {
                          label: t("changeCharacter"),
                          onClick: () => openCharacterPicker("replace"),
                        },
                        {
                          label: t("removeCharacter"),
                          icon: <TrashIcon class="w-3.5 h-3.5" />,
                          tone: "danger",
                          dividerBefore: true,
                          onClick: () => {
                            const who = props.who;
                            const slotIndex = props.characterIndex;
                            updateState((draft) =>
                              removeCharacter(draft, who, slotIndex),
                            );
                          },
                        },
                      ]}
                    />
                  </div>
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
                      min={defeated() ? 0 : 1}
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
