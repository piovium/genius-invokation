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

import { For, Show, createMemo, createSignal, untrack } from "solid-js";
import { useStateEditorContext } from "../context";
import { getDefinitionName, getImageUrl } from "../state/catalog";
import { getPlungingStatusOptions } from "../state/constants";
import { updateRoundSkillLog } from "../state/ops";
import type { PlayerBooleanFlag, PlayerIndex } from "../state/types";
import {
  AddRowButton,
  Badge,
  Button,
  DisclosureSection,
  EmptyState,
  FormRow,
  GroupedSection,
  InspectorHeader,
  SearchInput,
  SegmentedControl,
  SelectField,
  Switch,
} from "../ui/Controls";
import { Modal, useModalContext } from "../ui/Dialog";
import { TrashIcon } from "../ui/Icons";

function RoundSkillLogModal(props: {
  who: PlayerIndex;
  editingCharacterId?: number;
  editingSkillIds?: readonly number[];
  disabledCharacterIds: readonly number[];
  onSubmit: (characterId: number, skillIds: number[]) => void;
}) {
  const { gameState, catalog, locale, t } = useStateEditorContext();
  const { close } = useModalContext();
  const [selectedCharId, setSelectedCharId] = createSignal<number | null>(
    untrack(() => props.editingCharacterId ?? null),
  );
  const [skillIds, setSkillIds] = createSignal<number[]>(
    untrack(() => [...(props.editingSkillIds ?? [])]),
  );
  const [skillQuery, setSkillQuery] = createSignal("");

  const deckChars = createMemo(() =>
    gameState()
      .players[props.who].characters.filter((c) => Boolean(c))
      .map((c) => ({
        id: c.definition.id,
        name: getDefinitionName(c.definition, locale()),
      })),
  );

  const otherChars = createMemo(() => {
    const deckIds = new Set(deckChars().map((c) => c.id));
    return catalog().characters.filter(
      (c) => !deckIds.has(c.id) && !props.disabledCharacterIds.includes(c.id),
    );
  });

  const characterSkills = createMemo(() => {
    const id = selectedCharId();
    return id === null
      ? []
      : catalog().initiativeSkillsByCharacterId.get(id) ?? [];
  });

  const filteredAllSkills = createMemo(() => {
    const q = skillQuery().trim().toLowerCase();
    return catalog()
      .allInitiativeSkills.filter(
        (s) => !q || s.search.includes(q) || String(s.id).includes(q),
      )
      .slice(0, 40);
  });

  return (
    <Modal
      title={t(props.editingCharacterId ? "editSkillLog" : "addSkillLog")}
      size="md"
      footer={
        <>
          <Button onClick={close}>{t("cancel")}</Button>
          <Button
            variant="primary"
            disabled={selectedCharId() === null || skillIds().length === 0}
            onClick={() => {
              const id = selectedCharId();
              if (id !== null && skillIds().length > 0) {
                props.onSubmit(id, skillIds());
                close();
              }
            }}
          >
            {t("save")}
          </Button>
        </>
      }
    >
      <div class="space-y-4">
        <GroupedSection title={t("selectCharacter")}>
          <div class="p-3 space-y-2">
            <div class="flex flex-wrap gap-1.5">
              <For each={deckChars()}>
                {(ch) => (
                  <Button
                    size="sm"
                    variant={selectedCharId() === ch.id ? "accentSoft" : "default"}
                    aria-pressed={selectedCharId() === ch.id ? "true" : "false"}
                    disabled={
                      ch.id !== props.editingCharacterId &&
                      props.disabledCharacterIds.includes(ch.id)
                    }
                    onClick={() => setSelectedCharId(ch.id)}
                  >
                    {ch.name}
                  </Button>
                )}
              </For>
            </div>
            <SelectField
              aria-label={t("otherCharactersOption")}
              class="w-full"
              value={
                otherChars().some((c) => c.id === selectedCharId())
                  ? String(selectedCharId())
                  : ""
              }
              onChange={(e) => {
                const v = Number(e.currentTarget.value);
                if (Number.isFinite(v) && v > 0) {
                  setSelectedCharId(v);
                }
              }}
            >
              <option value="">{t("otherCharactersOption")}</option>
              <For each={otherChars()}>
                {(c) => (
                  <option value={c.id}>
                    {c.name} (#{c.id})
                  </option>
                )}
              </For>
            </SelectField>
          </div>
        </GroupedSection>

        <Show when={selectedCharId() !== null}>
          <GroupedSection title={t("characterSkillsTitle")}>
            <div class="p-3 space-y-2.5">
              <div class="flex flex-wrap gap-1.5">
                <For each={characterSkills()}>
                  {(skill) => (
                    <Button
                      size="sm"
                      onClick={() =>
                        setSkillIds((prev) => [...prev, skill.id])
                      }
                    >
                      + {skill.name}
                    </Button>
                  )}
                </For>
              </div>
              <SearchInput
                value={skillQuery()}
                onInput={setSkillQuery}
                placeholder={t("searchOtherSkillsPlaceholder")}
              />
              <Show when={skillQuery().trim().length > 0}>
                <Show
                  when={filteredAllSkills().length > 0}
                  fallback={<EmptyState title={t("noMatches")} />}
                >
                  <div class="flex flex-wrap gap-1 max-h-28 overflow-y-auto gi-editor-scroll">
                    <For each={filteredAllSkills()}>
                      {(skill) => (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setSkillIds((prev) => [...prev, skill.id])
                          }
                        >
                          + {skill.name} (#{skill.id})
                        </Button>
                      )}
                    </For>
                  </div>
                </Show>
              </Show>
            </div>
          </GroupedSection>

          <GroupedSection title={t("selectedSkillsTitle")}>
            <Show
              when={skillIds().length > 0}
              fallback={<EmptyState title={t("noSkillsSelected")} />}
            >
              <For each={skillIds()}>
                {(skillId, index) => (
                  <div class="px-3.5 py-2 flex items-center justify-between gap-2">
                    <span class="text-[13px]">
                      {catalog().allInitiativeSkills.find((s) => s.id === skillId)
                        ?.name ?? `#${skillId}`}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t("remove")}
                      title={t("remove")}
                      onClick={() =>
                        setSkillIds((prev) =>
                          prev.filter((_, idx) => idx !== index()),
                        )
                      }
                    >
                      <TrashIcon class="text-[var(--gi-editor-danger-text)]" />
                    </Button>
                  </div>
                )}
              </For>
            </Show>
          </GroupedSection>
        </Show>
      </div>
    </Modal>
  );
}

export function PlayerInfoInspector(props: { who: PlayerIndex }) {
  const {
    gameState,
    updateState,
    openModal,
    selectSection,
    catalog,
    locale,
    notify,
    t,
  } = useStateEditorContext();
  const player = () => gameState().players[props.who];

  const updateBoolFlag = (flag: PlayerBooleanFlag, value: boolean) => {
    const who = props.who;
    updateState((draft) => {
      draft.players[who][flag] = value;
    });
  };

  const plungingOptions = createMemo(() => getPlungingStatusOptions(t));
  const roundSkillRows = createMemo(() =>
    Array.from(player().roundSkillLog.entries()),
  );

  const diagnosticCount = () =>
    player().removedEntities.length +
    player().phaseDamageLog.length +
    player().phaseReactionLog.length;

  return (
    <div class="space-y-5">
      <InspectorHeader
        title={t("playerInfoTitle", { who: props.who })}
        actions={
          <Button
            size="sm"
            onClick={() =>
              selectSection({ kind: "deckImport", who: props.who })
            }
          >
            {t("deckImportButton")}
          </Button>
        }
      />

      <GroupedSection title={t("playerFlags")}>
        <FormRow label={t("declaredEndFlag")}>
          <Switch
            ariaLabel={t("declaredEndFlag")}
            checked={player().declaredEnd}
            onChange={(v) => updateBoolFlag("declaredEnd", v)}
          />
        </FormRow>
        <FormRow label={t("hasDefeatedFlag")}>
          <Switch
            ariaLabel={t("hasDefeatedFlag")}
            checked={player().hasDefeated}
            onChange={(v) => updateBoolFlag("hasDefeated", v)}
          />
        </FormRow>
        <FormRow label={t("canChargedFlag")}>
          <Switch
            ariaLabel={t("canChargedFlag")}
            checked={player().canCharged}
            onChange={(v) => updateBoolFlag("canCharged", v)}
          />
        </FormRow>
        <FormRow label={t("legendUsedFlag")}>
          <Switch
            ariaLabel={t("legendUsedFlag")}
            checked={player().legendUsed}
            onChange={(v) => updateBoolFlag("legendUsed", v)}
          />
        </FormRow>
        <FormRow label={t("skipNextTurnFlag")}>
          <Switch
            ariaLabel={t("skipNextTurnFlag")}
            checked={player().skipNextTurn}
            onChange={(v) => updateBoolFlag("skipNextTurn", v)}
          />
        </FormRow>
        <FormRow label={t("defeatedSwitching")}>
          <Switch
            ariaLabel={t("defeatedSwitching")}
            checked={player().defeatedSwitching}
            onChange={(v) => updateBoolFlag("defeatedSwitching", v)}
          />
        </FormRow>
        <FormRow stacked label={t("plungingStatus")}>
          <SegmentedControl
            size="sm"
            ariaLabel={t("plungingStatus")}
            value={player().plungingStatus}
            options={plungingOptions()}
            onChange={(value) => {
              const who = props.who;
              updateState((draft) => {
                draft.players[who].plungingStatus = value;
              });
            }}
          />
        </FormRow>
      </GroupedSection>

      <GroupedSection title={t("roundSkillLogTitle")}>
        <Show
          when={roundSkillRows().length > 0}
          fallback={<EmptyState title={t("noRoundSkillLog")} />}
        >
          <For each={roundSkillRows()}>
            {([charDefId, skillIds]) => {
              const charOpt = () =>
                catalog().characters.find((c) => c.id === charDefId);
              const skillBadges = () => {
                const counts = new Map<number, number>();
                skillIds.forEach((id) => counts.set(id, (counts.get(id) ?? 0) + 1));
                return Array.from(counts.entries()).map(([id, count]) => {
                  const name =
                    catalog().allInitiativeSkills.find((s) => s.id === id)?.name ??
                    `#${id}`;
                  return count > 1 ? `${name} ×${count}` : name;
                });
              };
              return (
                <div class="px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const who = props.who;
                      openModal(() => (
                        <RoundSkillLogModal
                          who={who}
                          editingCharacterId={charDefId}
                          editingSkillIds={skillIds}
                          disabledCharacterIds={Array.from(
                            gameState().players[who].roundSkillLog.keys(),
                          ).filter((id) => id !== charDefId)}
                          onSubmit={(nextCharId, nextSkillIds) =>
                            updateState((draft) => {
                              updateRoundSkillLog(draft.players[who], (next) => {
                                next.delete(charDefId);
                                next.set(nextCharId, [...nextSkillIds]);
                              });
                            })
                          }
                        />
                      ));
                    }}
                    class="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer hover:opacity-80"
                  >
                    <Show when={charOpt()}>
                      {(opt) => (
                        <img
                          src={getImageUrl(opt(), "icon")}
                          alt=""
                          class="w-8 h-8 rounded-full object-cover border border-[var(--gi-editor-border)] shrink-0"
                        />
                      )}
                    </Show>
                    <div class="min-w-0">
                      <div
                        title={
                          charOpt()?.name ??
                          t("characterFallback", { id: charDefId })
                        }
                        class="text-[13px] font-medium truncate"
                      >
                        {charOpt()?.name ??
                          t("characterFallback", { id: charDefId })}
                      </div>
                      <div class="flex flex-wrap gap-1 mt-0.5">
                        <For each={skillBadges()}>
                          {(label) => <Badge>{label}</Badge>}
                        </For>
                      </div>
                    </div>
                  </button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("delete")}
                    onClick={() => {
                      const who = props.who;
                      const name =
                        charOpt()?.name ??
                        t("characterFallback", { id: charDefId });
                      updateState((draft) => {
                        updateRoundSkillLog(draft.players[who], (next) => {
                          next.delete(charDefId);
                        });
                      });
                      notify(t("toast.removedEntity", { name }), {
                        undoable: true,
                      });
                    }}
                  >
                    <TrashIcon class="text-[var(--gi-editor-danger-text)]" />
                  </Button>
                </div>
              );
            }}
          </For>
        </Show>

        <AddRowButton
          label={t("addSkillLog")}
          onClick={() => {
            const who = props.who;
            openModal(() => (
              <RoundSkillLogModal
                who={who}
                disabledCharacterIds={Array.from(
                  gameState().players[who].roundSkillLog.keys(),
                )}
                onSubmit={(characterId, skillIds) =>
                  updateState((draft) => {
                    updateRoundSkillLog(draft.players[who], (next) => {
                      next.set(characterId, [...skillIds]);
                    });
                  })
                }
              />
            ));
          }}
        />
      </GroupedSection>

      <DisclosureSection
        title={`${t("removedEntities")} & ${t("phaseLogs")}`}
        badge={<Badge>{diagnosticCount()}</Badge>}
      >
        <FormRow
          label={t("removedEntities")}
          description={(() => {
            const list = player().removedEntities;
            if (list.length === 0) {
              return undefined;
            }
            const head = list
              .slice(0, 6)
              .map(
                (item) =>
                  `${getDefinitionName(item.definition, locale())}(#${item.id})`,
              )
              .join(", ");
            return list.length > 6 ? `${head}, … (+${list.length - 6})` : head;
          })()}
        >
          <div class="flex items-center gap-2">
            <Badge>{player().removedEntities.length}</Badge>
            <Button
              size="sm"
              variant="danger"
              disabled={player().removedEntities.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].removedEntities = [];
                });
                notify(t("toast.clearedList", { title: t("removedEntities") }), {
                  undoable: true,
                });
              }}
            >
              {t("clear")}
            </Button>
          </div>
        </FormRow>
        <FormRow label={t("phaseDamageLogLabel")}>
          <div class="flex items-center gap-2">
            <Badge>{player().phaseDamageLog.length}</Badge>
            <Button
              size="sm"
              variant="danger"
              disabled={player().phaseDamageLog.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].phaseDamageLog = [];
                });
              }}
            >
              {t("clear")}
            </Button>
          </div>
        </FormRow>
        <FormRow label={t("phaseReactionLogLabel")}>
          <div class="flex items-center gap-2">
            <Badge>{player().phaseReactionLog.length}</Badge>
            <Button
              size="sm"
              variant="danger"
              disabled={player().phaseReactionLog.length === 0}
              onClick={() => {
                const who = props.who;
                updateState((draft) => {
                  draft.players[who].phaseReactionLog = [];
                });
              }}
            >
              {t("clear")}
            </Button>
          </div>
        </FormRow>
      </DisclosureSection>
    </div>
  );
}
