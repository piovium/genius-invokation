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
import { Modal } from "../../ui/Modal";
import { GroupedSection } from "../../ui/Surface";

function ShortcutRow(props: {
  label: string;
  keys: readonly string[];
}) {
  return (
    <div class="py-2 flex items-center justify-between gap-3">
      <span class="text-[13px] text-[var(--gi-editor-text)]">{props.label}</span>
      <div class="flex items-center gap-1 shrink-0">
        <For each={props.keys}>
          {(key) => <kbd class="gi-kbd">{key}</kbd>}
        </For>
      </div>
    </div>
  );
}

export function ShortcutsModal() {
  const { t } = useStateEditorContext();

  return (
    <Modal size="md" title={t("shortcuts.title")}>
      <div class="space-y-4">
        <GroupedSection title={t("shortcuts.sectionGlobal")}>
          <ShortcutRow label={t("shortcuts.palette")} keys={["⌘ / Ctrl", "K"]} />
          <ShortcutRow label={t("shortcuts.undo")} keys={["⌘ / Ctrl", "Z"]} />
          <ShortcutRow
            label={t("shortcuts.redo")}
            keys={["⌘ / Ctrl", "⇧", "Z"]}
          />
          <ShortcutRow label={t("shortcuts.submit")} keys={["⌘ / Ctrl", "S"]} />
          <ShortcutRow label={t("shortcuts.help")} keys={["?"]} />
        </GroupedSection>

        <GroupedSection title={t("shortcuts.sectionNavigate")}>
          <ShortcutRow label={t("shortcuts.jumpGlobal")} keys={["G"]} />
          <ShortcutRow
            label={t("shortcuts.jumpP0Chars")}
            keys={["1", "2", "3"]}
          />
          <ShortcutRow
            label={t("shortcuts.jumpP1Chars")}
            keys={["4", "5", "6"]}
          />
        </GroupedSection>

        <GroupedSection title={t("shortcuts.sectionGestures")}>
          <div class="py-2 text-[12px] text-[var(--gi-editor-text-secondary)]">
            {t("shortcuts.dblClickTile")}
          </div>
          <div class="py-2 text-[12px] text-[var(--gi-editor-text-secondary)]">
            {t("shortcuts.hoverStats")}
          </div>
          <div class="py-2 text-[12px] text-[var(--gi-editor-text-secondary)]">
            {t("shortcuts.dragDrop")}
          </div>
          <div class="py-2 text-[12px] text-[var(--gi-editor-text-secondary)]">
            {t("shortcuts.pickerKeys")}
          </div>
        </GroupedSection>
      </div>
    </Modal>
  );
}
