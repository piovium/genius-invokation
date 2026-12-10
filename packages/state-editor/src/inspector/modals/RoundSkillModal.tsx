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
import { matchesSearch } from "../../state/assets";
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
    createSignal(false);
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

  const currentCharacter = createMemo(() => {
    const id = selectedCharacterId();
    if (id === null) {
      return null;
    }
    return (
      deckCharacters().find((char) => char.id === id) ??
      catalog().characters.find((char) => char.id === id) ??
      null
    );
  });

  const characterSkills = createMemo(() => {
    const charId = selectedCharacterId();
    if (charId === null) {
      return [];
    }
    return catalog().initiativeSkillsByCharacterId.get(charId) ?? [];
  });

  const selectedOffCharacterSkills = createMemo(() => {
    const charSkillSet = new Set(characterSkills().map((skill) => skill.id));
    const selectedSet = new Set(selectedSkillIds());
    return catalog().allInitiativeSkills.filter(
      (skill) => !charSkillSet.has(skill.id) && selectedSet.has(skill.id),
    );
  });

  const otherSkillOptions = createMemo(() => {
    const currentSkillSet = new Set(characterSkills().map((skill) => skill.id));
    const selectedSet = new Set(selectedSkillIds());
    return catalog().allInitiativeSkills.filter(
      (skill) => !currentSkillSet.has(skill.id) && !selectedSet.has(skill.id),
    );
  });

  const filteredOtherSkills = createMemo(() =>
    otherSkillOptions().filter((skill) =>
      matchesSearch(skill, otherSkillQuery()),
    ),
  );

  const canSubmit = () =>
    selectedCharacterId() !== null && selectedSkillIds().length > 0;

  const toggleSkill = (skillId: number) => {
    setSelectedSkillIds((prev) =>
      prev.includes(skillId)
        ? prev.filter((id) => id !== skillId)
        : [...prev, skillId],
    );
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
            <For each={deckCharacters()}>
              {(character) => {
                const isSelected = () => selectedCharacterId() === character.id;
                const isDisabled = () =>
                  props.disabledCharacterIds.includes(character.id) &&
                  selectedCharacterId() !== character.id;

                return (
                  <button
                    type="button"
                    disabled={isDisabled()}
                    onClick={() => {
                      if (!isDisabled()) {
                        setSelectedCharacterId(character.id);
                        setSelectedSkillIds([]);
                        setShowOtherCharacterSelect(false);
                      }
                    }}
                    class={[
                      "px-3 py-1.5 rounded-[9px] border text-[13px] font-medium transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed",
                      isSelected()
                        ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                        : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text)] hover:border-[var(--gi-editor-border-strong)]",
                    ]}
                  >
                    {character.name}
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
                value={selectedCharacterId() ?? ""}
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

        <Show when={selectedCharacterId()}>
          <div class="space-y-2.5 pt-4 border-t border-[var(--gi-editor-separator)]">
            <div class="text-[12px] font-semibold text-[var(--gi-editor-text-secondary)]">
              {t("selectSkillLabel")}
            </div>

            <div class="flex flex-wrap gap-1.5">
              <For each={characterSkills()}>
                {(skill) => {
                  const isSelected = () =>
                    selectedSkillIds().includes(skill.id);
                  return (
                    <button
                      type="button"
                      onClick={() => toggleSkill(skill.id)}
                      class={[
                        "px-3 py-1.5 rounded-full border text-[12px] font-medium transition cursor-pointer gi-tabular",
                        isSelected()
                          ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)]"
                          : "border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface-subtle)] text-[var(--gi-editor-text)] hover:border-[var(--gi-editor-border-strong)]",
                      ]}
                    >
                      {skill.name} #{skill.id}
                    </button>
                  );
                }}
              </For>

              <For each={selectedOffCharacterSkills()}>
                {(skill) => (
                  <button
                    type="button"
                    onClick={() => toggleSkill(skill.id)}
                    class="px-3 py-1.5 rounded-full border border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-accent-text)] text-[12px] font-medium transition cursor-pointer gi-tabular"
                  >
                    {skill.name} #{skill.id}
                  </button>
                )}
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
                  <For each={filteredOtherSkills()}>
                    {(skill) => (
                      <button
                        type="button"
                        onClick={() => toggleSkill(skill.id)}
                        class="px-2.5 py-1 rounded-full border border-[var(--gi-editor-border)] bg-[var(--gi-editor-surface)] text-[11px] text-[var(--gi-editor-text-secondary)] hover:border-[var(--gi-editor-accent)] hover:text-[var(--gi-editor-text)] transition cursor-pointer gi-tabular"
                      >
                        {skill.name} #{skill.id}
                      </button>
                    )}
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
