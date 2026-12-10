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
import { useStateEditorContext } from "../../context";
import { getSafeName, matchesSearch } from "../../state/assets";
import { getDefinitionName } from "../../state/catalog";
import type { PlayerIndex } from "../../state/types";
import { Button, SearchInput, SelectField } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";

export function RoundSkillModal(props: {
  who: PlayerIndex;
  editingCharacterId?: number;
  editingSkillIds?: readonly number[];
  disabledCharacterIds: readonly number[];
  onSubmit: (characterId: number, skillIds: number[]) => void;
}) {
  const { gameState, catalog, locale, t } = useStateEditorContext();
  const isEditing = () => typeof props.editingCharacterId === "number";

  const [selectedCharacterId, setSelectedCharacterId] = createSignal<
    number | null
  >(untrack(() => props.editingCharacterId ?? null));
  const [showOtherCharacterSelect, setShowOtherCharacterSelect] =
    createSignal(
      untrack(
        () =>
          typeof props.editingCharacterId === "number" &&
          !gameState().players[props.who].characters.some(
            (char) => char?.definition.id === props.editingCharacterId,
          ),
      ),
    );
  const [selectedSkillIds, setSelectedSkillIds] = createSignal<number[]>(
    untrack(() => [...(props.editingSkillIds ?? [])]),
  );
  const [showOtherSkillSelect, setShowOtherSkillSelect] = createSignal(false);
  const [otherSkillQuery, setOtherSkillQuery] = createSignal("");

  const player = () => gameState().players[props.who];

  const deckCharacters = createMemo(() => {
    const currentLocale = locale();
    return player()
      .characters.filter((char) => Boolean(char))
      .map((char) => ({
        id: char.definition.id,
        name: getDefinitionName(char.definition, currentLocale),
      }));
  });

  const otherCharacterOptions = createMemo(() => {
    const deckIds = new Set(deckCharacters().map((char) => char.id));
    return catalog().characters.filter(
      (char) =>
        !deckIds.has(char.id) &&
        !props.disabledCharacterIds.includes(char.id),
    );
  });

  const otherCharacterSelectValue = createMemo(() => {
    const id = selectedCharacterId();
    return id !== null && otherCharacterOptions().some((char) => char.id === id)
      ? id
      : "";
  });

  const currentCharacter = createMemo(() => {
    const id = selectedCharacterId();
    if (id === null) {
      return null;
    }
    return (
      deckCharacters().find((char) => char.id === id) ??
      catalog().characters.find((char) => char.id === id) ?? {
        id,
        name: getSafeName(id, locale()),
      }
    );
  });

  const characterSkills = createMemo(() => {
    const charId = selectedCharacterId();
    if (charId === null) {
      return [];
    }
    return catalog().initiativeSkillsByCharacterId.get(charId) ?? [];
  });

  const skillCounts = createMemo(() => {
    const counts = new Map<number, number>();
    selectedSkillIds().forEach((id) => {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    });
    return counts;
  });

  const selectedOffCharacterSkills = createMemo(() => {
    const charSkillSet = new Set(characterSkills().map((skill) => skill.id));
    const counts = skillCounts();
    return catalog().allInitiativeSkills.filter(
      (skill) => !charSkillSet.has(skill.id) && counts.has(skill.id),
    );
  });

  const unknownSelectedSkillEntries = createMemo(() => {
    const knownSet = new Set(
      catalog().allInitiativeSkills.map((skill) => skill.id),
    );
    return Array.from(skillCounts().entries()).filter(
      ([id]) => !knownSet.has(id),
    );
  });

  const otherSkillOptions = createMemo(() => {
    const currentSkillSet = new Set(characterSkills().map((skill) => skill.id));
    return catalog().allInitiativeSkills.filter(
      (skill) => !currentSkillSet.has(skill.id),
    );
  });

  const filteredOtherSkills = createMemo(() =>
    otherSkillOptions().filter((skill) =>
      matchesSearch(skill, otherSkillQuery()),
    ),
  );

  const canSubmit = () =>
    selectedCharacterId() !== null && selectedSkillIds().length > 0;

  const addSkill = (skillId: number) => {
    setSelectedSkillIds((prev) => [...prev, skillId]);
  };

  const removeOneSkill = (skillId: number) => {
    setSelectedSkillIds((prev) => {
      const lastIndex = prev.lastIndexOf(skillId);
      return lastIndex === -1 ? prev : prev.toSpliced(lastIndex, 1);
    });
  };

  const removeAllSkill = (skillId: number) => {
    setSelectedSkillIds((prev) => prev.filter((id) => id !== skillId));
  };

  const handleSubmit = () => {
    const charId = selectedCharacterId();
    const skillIds = selectedSkillIds();
    if (charId !== null && skillIds.length > 0) {
      props.onSubmit(charId, skillIds);
    }
  };

  return (
    <Modal
      size="md"
      title={isEditing() ? t("roundSkillEditTitle") : t("roundSkillAddTitle")}
      footer={
        <div class="flex justify-end gap-2">
          <Button data-close-dialog>{t("cancel")}</Button>
          <Button
            variant="primary"
            data-close-dialog
            disabled={!canSubmit()}
            onClick={handleSubmit}
          >
            {isEditing() ? t("save") : t("submit")}
          </Button>
        </div>
      }
    >
      <div class="space-y-5">
        <div class="space-y-2.5">
          <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
            {t("selectCharacterLabel")}
          </div>

          <div class="flex flex-wrap gap-2">
            <For each={deckCharacters()} keyed={(char) => char.id}>
              {(character) => {
                const isSelected = () =>
                  selectedCharacterId() === character().id;
                const isDisabled = () =>
                  props.disabledCharacterIds.includes(character().id) &&
                  selectedCharacterId() !== character().id;

                return (
                  <button
                    type="button"
                    disabled={isDisabled()}
                    onClick={() => {
                      if (isDisabled() || isSelected()) {
                        return;
                      }
                      setSelectedCharacterId(character().id);
                      setSelectedSkillIds([]);
                      setShowOtherCharacterSelect(false);
                    }}
                    class={[
                      "px-3 py-1.5 rounded-[9px] border text-[13px] font-medium transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                      isSelected()
                        ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                        : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text)] hover:border-[var(--gi-editor-border-strong)]",
                    ]}
                  >
                    {character().name}
                  </button>
                );
              }}
            </For>

            <button
              type="button"
              onClick={() => setShowOtherCharacterSelect((prev) => !prev)}
              class={[
                "px-3 py-1.5 rounded-[9px] border text-[13px] font-medium transition cursor-pointer",
                showOtherCharacterSelect()
                  ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                  : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
              ]}
            >
              {t("otherCharacterBtn")}
            </button>
          </div>

          <Show when={showOtherCharacterSelect()}>
            <div class="rounded-[10px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] p-3 space-y-2">
              <div class="text-[12px] text-[var(--gi-editor-text-secondary)]">
                {t("selectOtherCharacter")}
              </div>
              <SelectField
                class="w-full"
                ariaLabel={t("selectOtherCharacter")}
                value={otherCharacterSelectValue()}
                options={[
                  { value: "", label: t("selectCharacterPlaceholder") },
                  ...otherCharacterOptions().map((char) => ({
                    value: char.id,
                    label: `${char.name} #${char.id}`,
                  })),
                ]}
                onChange={(value) => {
                  if (value === "") {
                    setSelectedCharacterId(null);
                    setSelectedSkillIds([]);
                  } else if (typeof value === "number" && value !== 0) {
                    setSelectedCharacterId(value);
                    setSelectedSkillIds([]);
                  }
                }}
              />
            </div>
          </Show>

          <Show when={currentCharacter()}>
            {(char) => (
              <div class="text-[12px] text-[var(--gi-editor-text-secondary)]">
                {t("selectedPrefix")}
                <span class="font-semibold text-[var(--gi-editor-text)]">
                  {char().name}
                </span>
              </div>
            )}
          </Show>
        </div>

        <Show when={selectedCharacterId() !== null}>
          <div class="space-y-2.5 pt-4 border-t border-[var(--gi-editor-separator)]">
            <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
              {t("selectSkillLabel")}
            </div>

            <div class="flex flex-wrap gap-1.5">
              <For each={characterSkills()} keyed={(skill) => skill.id}>
                {(skill) => {
                  const count = () => skillCounts().get(skill().id) ?? 0;
                  return (
                    <div
                      class={[
                        "inline-flex items-center rounded-full border text-[12px] font-medium transition gi-tabular overflow-hidden",
                        count() > 0
                          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                          : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text)] hover:border-[var(--gi-editor-border-strong)]",
                      ]}
                    >
                      <button
                        type="button"
                        onClick={() => addSkill(skill().id)}
                        class="px-3 py-1.5 cursor-pointer flex items-center gap-1.5"
                      >
                        <span>
                          {skill().name} #{skill().id}
                        </span>
                        <Show when={count() > 0}>
                          <span class="font-semibold">×{count()}</span>
                        </Show>
                      </button>
                      <Show when={count() > 0}>
                        <button
                          type="button"
                          aria-label={t("decrease")}
                          onClick={() => removeOneSkill(skill().id)}
                          class="px-2 py-1.5 border-l border-[var(--gi-editor-accent)]/30 hover:bg-[var(--gi-editor-danger-soft)] hover:text-[var(--gi-editor-danger-text)] transition cursor-pointer"
                        >
                          −
                        </button>
                      </Show>
                    </div>
                  );
                }}
              </For>

              <For each={selectedOffCharacterSkills()} keyed={(skill) => skill.id}>
                {(skill) => {
                  const count = () => skillCounts().get(skill().id) ?? 0;
                  return (
                    <div class="inline-flex items-center rounded-full border border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] text-[12px] font-medium transition gi-tabular overflow-hidden">
                      <button
                        type="button"
                        onClick={() => addSkill(skill().id)}
                        class="px-3 py-1.5 cursor-pointer flex items-center gap-1.5"
                      >
                        <span>
                          {skill().name} #{skill().id}
                        </span>
                        <span class="font-semibold">×{count()}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t("decrease")}
                        onClick={() => removeOneSkill(skill().id)}
                        class="px-2 py-1.5 border-l border-[var(--gi-editor-accent)]/30 hover:bg-[var(--gi-editor-danger-soft)] hover:text-[var(--gi-editor-danger-text)] transition cursor-pointer"
                      >
                        −
                      </button>
                    </div>
                  );
                }}
              </For>

              <For each={unknownSelectedSkillEntries()} keyed={([id]) => id}>
                {(entry) => {
                  const skillId = () => entry()[0];
                  const count = () => entry()[1];
                  return (
                    <div class="inline-flex items-center rounded-full border border-[var(--gi-editor-warning-text)]/40 bg-[var(--gi-editor-warning-soft)] text-[var(--gi-editor-warning-text)] text-[12px] font-medium gi-tabular overflow-hidden">
                      <button
                        type="button"
                        onClick={() => addSkill(skillId())}
                        class="px-3 py-1.5 cursor-pointer flex items-center gap-1.5"
                      >
                        <span>#{skillId()}</span>
                        <span class="font-semibold">×{count()}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t("remove")}
                        onClick={() => removeAllSkill(skillId())}
                        class="px-2 py-1.5 border-l border-[var(--gi-editor-warning-text)]/25 hover:bg-[var(--gi-editor-danger-soft)] hover:text-[var(--gi-editor-danger-text)] transition cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  );
                }}
              </For>

              <button
                type="button"
                onClick={() => setShowOtherSkillSelect((prev) => !prev)}
                class={[
                  "px-3 py-1.5 rounded-full border text-[12px] font-medium transition cursor-pointer",
                  showOtherSkillSelect()
                    ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                    : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text-secondary)] hover:text-[var(--gi-editor-text)]",
                ]}
              >
                {t("otherSkillBtn")}
              </button>
            </div>

            <Show when={showOtherSkillSelect()}>
              <div class="rounded-[10px] border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] p-3 space-y-2.5">
                <SearchInput
                  value={otherSkillQuery()}
                  onInput={setOtherSkillQuery}
                  placeholder={t("skillSearchPlaceholder")}
                />
                <div class="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto gi-editor-scroll">
                  <For each={filteredOtherSkills()} keyed={(skill) => skill.id}>
                    {(skill) => {
                      const count = () => skillCounts().get(skill().id) ?? 0;
                      return (
                        <button
                          type="button"
                          onClick={() => addSkill(skill().id)}
                          class="px-2.5 py-1 rounded-full border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[11px] text-[var(--gi-editor-text-secondary)] hover:border-[var(--gi-editor-accent)] hover:text-[var(--gi-editor-text)] transition cursor-pointer gi-tabular"
                        >
                          {skill().name} #{skill().id}
                          {count() > 0 ? ` ×${count()}` : ""}
                        </button>
                      );
                    }}
                  </For>
                  <Show when={filteredOtherSkills().length === 0}>
                    <span class="text-[12px] text-[var(--gi-editor-text-tertiary)]">
                      {t("noMatchingSkills")}
                    </span>
                  </Show>
                </div>
              </div>
            </Show>

            <Show when={selectedSkillIds().length > 0}>
              <div class="text-[12px] text-[var(--gi-editor-text-secondary)] gi-tabular">
                {t("selectedSkillsCount", {
                  count: selectedSkillIds().length,
                })}
              </div>
            </Show>
          </div>
        </Show>
      </div>
    </Modal>
  );
}
