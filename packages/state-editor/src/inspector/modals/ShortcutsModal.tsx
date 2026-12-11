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

import { For } from "solid-js";
import { useStateEditorContext } from "../../context";
import type { I18nKey } from "../../i18n";
import { Button } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";

const SHORTCUT_ITEMS: readonly (readonly [string, I18nKey])[] = [
  ["⌘S / Ctrl+S", "shortcutSubmit"],
  ["⌘Z / Ctrl+Z", "shortcutUndo"],
  ["⌘⇧Z / Ctrl+Y", "shortcutRedo"],
  ["G", "shortcutGlobal"],
  ["1 – 6", "shortcutCharacters"],
  ["D", "shortcutDice"],
  ["H", "shortcutHands"],
  ["P", "shortcutPile"],
  ["?", "shortcutHelp"],
];

export function ShortcutsModal() {
  const { t } = useStateEditorContext();

  return (
    <Modal
      size="sm"
      title={t("shortcutsTitle")}
      footer={
        <div class="flex justify-end">
          <Button variant="primary" data-close-dialog>
            {t("gotIt")}
          </Button>
        </div>
      }
    >
      <div class="divide-y divide-[var(--gi-editor-separator)]">
        <For each={SHORTCUT_ITEMS}>
          {([combo, labelKey]) => (
            <div class="flex items-center justify-between gap-4 py-2">
              <span class="text-[13px] text-[var(--gi-editor-text)]">
                {t(labelKey)}
              </span>
              <kbd class="px-2 py-0.5 rounded-[6px] border border-[var(--gi-editor-border-strong)] bg-[var(--gi-editor-zone-bg)] text-[11px] font-mono font-semibold text-[var(--gi-editor-text-secondary)]">
                {combo}
              </kbd>
            </div>
          )}
        </For>
      </div>
    </Modal>
  );
}
