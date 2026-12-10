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

import { For, Show, createEffect, createMemo, createSignal } from "solid-js";
import { DiceType } from "@gi-tcg/typings";
import { useStateEditorContext } from "../../context";
import { getDefinitionName } from "../../state/catalog";
import { buildTeamPresetDice } from "../../state/constants";
import { getPlayer } from "../../state/lookup";
import type { PlayerIndex } from "../../state/types";
import { EmptyState, SearchInput } from "../../ui/Controls";
import { Modal } from "../../ui/Modal";
import { ShortcutsModal } from "./ShortcutsModal";

type PaletteGroup = "navigate" | "quickActions" | "workspace";

interface PaletteItem {
  readonly id: string;
  readonly group: PaletteGroup;
  readonly title: string;
  readonly subtitle?: string;
  readonly shortcut?: string;
  readonly keywords: string;
  readonly run: () => void;
}

const GROUP_ORDER: readonly PaletteGroup[] = [
  "quickActions",
  "navigate",
  "workspace",
];

export function CommandPaletteModal(props: {
  hasFixedLocale: boolean;
  undoActionLabel?: string;
  redoActionLabel?: string;
  repairableIssueCount: number;
  onFixAllIssues: () => void;
}) {
  const {
    gameState,
    dispatch,
    dispatchBatch,
    setSelectedSection,
    openModal,
    setTheme,
    locale,
    setLocale,
    t,
    canUndo,
    canRedo,
    undo,
    redo,
    isDirty,
    notify,
    resetToInitial,
    openSnapshotModal,
  } = useStateEditorContext();

  let dialogRef!: HTMLDialogElement;
  let listRef!: HTMLDivElement;
  const [query, setQuery] = createSignal("");
  const [highlightedIndex, setHighlightedIndex] = createSignal(0);

  const allItems = createMemo<readonly PaletteItem[]>(() => {
    const state = gameState();
    const currentLocale = locale();
    const items: PaletteItem[] = [];

    // ── Quick Actions ────────────────────────────────────────────────────────
    items.push({
      id: "action:swap-players",
      group: "quickActions",
      title: t("cmd.swapPlayers"),
      keywords: "swap mirror flip player p0 p1 交换 镜像 对调 玩家",
      run: () => {
        dispatch({ type: "swapPlayers" });
        notify(t("toast.swappedPlayers"), { undoable: true });
      },
    });

    items.push({
      id: "action:next-round",
      group: "quickActions",
      title: t("cmd.prepareNewRound"),
      keywords: "next round phase reset flag skill 下一回合 回合 推进 清空 行动阶段",
      run: () => {
        dispatch({ type: "prepareNewRound" });
        notify(t("toast.newRound"), { undoable: true });
      },
    });

    items.push({
      id: "action:heal-all-both",
      group: "quickActions",
      title: t("cmd.healAllBoth"),
      keywords: "heal full hp health 满血 恢复 生命 治疗",
      run: () => {
        dispatch({ type: "healAllCharacters" });
        notify(t("toast.healedAll"), { undoable: true });
      },
    });

    items.push({
      id: "action:fill-energy-both",
      group: "quickActions",
      title: t("cmd.fillEnergyBoth"),
      keywords: "energy full charge 充满 能量 充能",
      run: () => {
        dispatch({ type: "fillAllEnergy" });
        notify(t("toast.filledEnergy"), { undoable: true });
      },
    });

    items.push({
      id: "action:omni-dice-both",
      group: "quickActions",
      title: t("cmd.omniDiceBoth"),
      keywords: "dice omni 8 骰子 万能 双方",
      run: () => {
        const count = Math.min(8, Math.max(0, state.config.maxDiceCount));
        const dice = Array.from({ length: count }, () => DiceType.Omni);
        dispatchBatch([
          { type: "setDice", who: 0, dice },
          { type: "setDice", who: 1, dice },
        ]);
      },
    });

    for (const who of [0, 1] as const satisfies readonly PlayerIndex[]) {
      const player = getPlayer(state, who);
      const maxDice = state.config.maxDiceCount;
      const canDraw =
        player.pile.length > 0 &&
        player.hands.length < state.config.maxHandsCount;

      items.push(
        {
          id: `action:omni-dice-${who}`,
          group: "quickActions",
          title: t("cmd.omniDicePlayer", { who }),
          keywords: `dice omni p${who} 骰子 万能 玩家${who}`,
          run: () =>
            dispatch({
              type: "setDice",
              who,
              dice: Array.from(
                { length: Math.min(8, Math.max(0, maxDice)) },
                () => DiceType.Omni,
              ),
            }),
        },
        {
          id: `action:team-dice-${who}`,
          group: "quickActions",
          title: t("cmd.teamDicePlayer", { who }),
          keywords: `dice team element p${who} 骰子 配队 元素 玩家${who}`,
          run: () =>
            dispatch({
              type: "setDice",
              who,
              dice: buildTeamPresetDice(player, maxDice, 8),
            }),
        },
        {
          id: `action:random-dice-${who}`,
          group: "quickActions",
          title: t("cmd.randomDicePlayer", { who }),
          keywords: `dice random roll p${who} 随机 骰子 重掷 玩家${who}`,
          run: () =>
            dispatch({
              type: "rollRandomDice",
              who,
              count: 8,
              seed: Math.floor(Math.random() * 0x100000000),
            }),
        },
      );

      if (canDraw) {
        items.push({
          id: `action:draw-${who}`,
          group: "quickActions",
          title: t("cmd.drawTopCardPlayer", { who }),
          keywords: `draw card pile hand p${who} 抽牌 牌库 手牌 玩家${who}`,
          run: () => {
            dispatch({ type: "drawTopCard", who, count: 1 });
            notify(t("toast.drewCard", { who }), { undoable: true });
          },
        });
      }

      items.push(
        {
          id: `action:heal-${who}`,
          group: "quickActions",
          title: t("cmd.healAllPlayer", { who }),
          keywords: `heal hp p${who} 满血 生命 玩家${who}`,
          run: () => {
            dispatch({ type: "healAllCharacters", who });
            notify(t("toast.healedAll"), { undoable: true });
          },
        },
        {
          id: `action:energy-${who}`,
          group: "quickActions",
          title: t("cmd.fillEnergyPlayer", { who }),
          keywords: `energy fill p${who} 充满 能量 充能 玩家${who}`,
          run: () => {
            dispatch({ type: "fillAllEnergy", who });
            notify(t("toast.filledEnergy"), { undoable: true });
          },
        },
      );
    }

    if (props.repairableIssueCount > 0) {
      items.push({
        id: "action:fix-all",
        group: "quickActions",
        title: t("cmd.fixAllIssues", { count: props.repairableIssueCount }),
        keywords: "fix repair validation issue 修复 校验 问题",
        run: props.onFixAllIssues,
      });
    }

    // ── Navigation ───────────────────────────────────────────────────────────
    items.push({
      id: "nav:global",
      group: "navigate",
      title: t("cmd.openGlobal"),
      shortcut: "G",
      keywords: "global round phase seed extension 全局 回合 阶段 种子 扩展",
      run: () => setSelectedSection({ kind: "global" }),
    });

    for (const who of [0, 1] as const satisfies readonly PlayerIndex[]) {
      const player = getPlayer(state, who);
      for (let slot = 0; slot < 3; slot += 1) {
        const character = player.characters[slot] ?? null;
        const keyHint = String(who * 3 + slot + 1);
        const charName = character
          ? getDefinitionName(character.definition, currentLocale)
          : t("unselected");
        items.push({
          id: `nav:char-${who}-${slot}`,
          group: "navigate",
          title: character
            ? t("characterTitle", { index: slot + 1, name: charName })
            : t("characterUnselectedTitle", { index: slot + 1 }),
          subtitle: character
            ? t("cmd.charSubtitle", {
                who,
                slot: slot + 1,
                hp: character.variables.health,
                maxHp: character.variables.maxHealth,
              })
            : t("characterSideSubtitle", {
                who,
                side: t(who === 0 ? "selfSide" : "opponentSide"),
              }),
          shortcut: keyHint,
          keywords: `character slot ${slot + 1} p${who} ${charName} ${character?.definition.id ?? ""} 角色 玩家${who}`,
          run: () =>
            setSelectedSection({
              kind: "character",
              who,
              characterIndex: slot,
            }),
        });
      }

      items.push(
        {
          id: `nav:hands-${who}`,
          group: "navigate",
          title: t("cmd.openHands", { who, count: player.hands.length }),
          keywords: `hands cards p${who} 手牌 玩家${who}`,
          run: () => setSelectedSection({ kind: "hands", who }),
        },
        {
          id: `nav:pile-${who}`,
          group: "navigate",
          title: t("cmd.openPile", { who, count: player.pile.length }),
          keywords: `pile deck cards p${who} 牌库 玩家${who}`,
          run: () => setSelectedSection({ kind: "pile", who }),
        },
        {
          id: `nav:dice-${who}`,
          group: "navigate",
          title: t("cmd.openDice", { who, count: player.dice.length }),
          keywords: `dice p${who} 骰子 玩家${who}`,
          run: () => setSelectedSection({ kind: "dice", who }),
        },
        {
          id: `nav:supports-${who}`,
          group: "navigate",
          title: t("cmd.openSupports", { who, count: player.supports.length }),
          keywords: `supports p${who} 支援区 玩家${who}`,
          run: () => setSelectedSection({ kind: "supports", who }),
        },
        {
          id: `nav:summons-${who}`,
          group: "navigate",
          title: t("cmd.openSummons", { who, count: player.summons.length }),
          keywords: `summons p${who} 召唤区 玩家${who}`,
          run: () => setSelectedSection({ kind: "summons", who }),
        },
        {
          id: `nav:combat-${who}`,
          group: "navigate",
          title: t("cmd.openCombatStatuses", {
            who,
            count: player.combatStatuses.length,
          }),
          keywords: `combat statuses p${who} 出战状态 玩家${who}`,
          run: () => setSelectedSection({ kind: "combatStatuses", who }),
        },
        {
          id: `nav:info-${who}`,
          group: "navigate",
          title: t("cmd.openPlayerInfo", { who }),
          keywords: `player info flags skill log p${who} 信息 标记 技能 玩家${who}`,
          run: () => setSelectedSection({ kind: "playerInfo", who }),
        },
        {
          id: `nav:deck-${who}`,
          group: "navigate",
          title: t("cmd.openDeckImport", { who }),
          keywords: `deck import export share code p${who} 牌组 导入 导出 分享码 玩家${who}`,
          run: () => setSelectedSection({ kind: "deckImport", who }),
        },
      );
    }

    // ── Workspace ────────────────────────────────────────────────────────────
    items.push(
      {
        id: "work:snapshot-export",
        group: "workspace",
        title: t("cmd.openSnapshotExport"),
        keywords: "export json snapshot copy download 导出 快照 json",
        run: () => openSnapshotModal("export"),
      },
      {
        id: "work:snapshot-import",
        group: "workspace",
        title: t("cmd.openSnapshotImport"),
        keywords: "import json snapshot paste load 导入 快照 json",
        run: () => openSnapshotModal("import"),
      },
    );

    if (isDirty()) {
      items.push({
        id: "work:reset-initial",
        group: "workspace",
        title: t("cmd.resetInitial"),
        keywords: "reset initial restore revert 重置 恢复 初始",
        run: resetToInitial,
      });
    }

    if (canUndo()) {
      items.push({
        id: "work:undo",
        group: "workspace",
        title: t("cmd.undo", { action: props.undoActionLabel ?? t("undo") }),
        shortcut: "⌘Z",
        keywords: "undo revert 撤销",
        run: undo,
      });
    }

    if (canRedo()) {
      items.push({
        id: "work:redo",
        group: "workspace",
        title: t("cmd.redo", { action: props.redoActionLabel ?? t("redo") }),
        shortcut: "⌘⇧Z",
        keywords: "redo 重做",
        run: redo,
      });
    }

    items.push(
      {
        id: "work:theme-auto",
        group: "workspace",
        title: t("cmd.themeAuto"),
        keywords: "theme auto system 主题 自动 系统",
        run: () => setTheme("system"),
      },
      {
        id: "work:theme-light",
        group: "workspace",
        title: t("cmd.themeLight"),
        keywords: "theme light 主题 浅色 亮色",
        run: () => setTheme("light"),
      },
      {
        id: "work:theme-dark",
        group: "workspace",
        title: t("cmd.themeDark"),
        keywords: "theme dark 主题 深色 暗色",
        run: () => setTheme("dark"),
      },
    );

    if (!props.hasFixedLocale) {
      items.push({
        id: "work:locale",
        group: "workspace",
        title: t("cmd.switchLocale"),
        keywords: "locale language chinese english 语言 中文 英文",
        run: () => setLocale(currentLocale === "zh-CN" ? "en" : "zh-CN"),
      });
    }

    items.push({
      id: "work:shortcuts",
      group: "workspace",
      title: t("cmd.openShortcuts"),
      shortcut: "?",
      keywords: "shortcuts keyboard help 快捷键 帮助 指南",
      run: () => openModal(() => <ShortcutsModal />),
    });

    return items;
  });

  const filteredItems = createMemo(() => {
    const tokens = query()
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => token.length > 0);
    if (tokens.length === 0) {
      return allItems();
    }
    return allItems().filter((item) => {
      const haystack =
        `${item.title} ${item.subtitle ?? ""} ${item.keywords}`.toLowerCase();
      return tokens.every((token) => haystack.includes(token));
    });
  });

  const groupedSections = createMemo(() => {
    const items = filteredItems();
    const indexMap = new Map<string, number>();
    items.forEach((item, idx) => indexMap.set(item.id, idx));

    const groupTitles: Record<PaletteGroup, string> = {
      quickActions: t("cmd.groupQuickActions"),
      navigate: t("cmd.groupNavigate"),
      workspace: t("cmd.groupWorkspace"),
    };

    return GROUP_ORDER.map((group) => ({
      group,
      title: groupTitles[group],
      entries: items
        .filter((item) => item.group === group)
        .map((item) => ({ item, flatIndex: indexMap.get(item.id) ?? 0 })),
    })).filter((section) => section.entries.length > 0);
  });

  createEffect(
    () => query(),
    () => {
      setHighlightedIndex(0);
    },
  );

  createEffect(
    () => filteredItems().length,
    (len) => {
      if (len === 0) {
        setHighlightedIndex(0);
      } else if (highlightedIndex() >= len) {
        setHighlightedIndex(len - 1);
      }
    },
  );

  createEffect(
    () => highlightedIndex(),
    (idx) => {
      const el = listRef?.querySelector(`[data-palette-index="${idx}"]`);
      if (el instanceof HTMLElement) {
        el.scrollIntoView({ block: "nearest" });
      }
    },
  );

  const runItem = (item: PaletteItem) => {
    dialogRef.close();
    item.run();
  };

  const handleSearchKeyDown = (event: KeyboardEvent) => {
    const items = filteredItems();
    if (items.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = items[highlightedIndex()] ?? items[0];
      if (target) {
        runItem(target);
      }
    }
  };

  return (
    <Modal
      ref={(el) => {
        dialogRef = el;
      }}
      size="md"
      title={t("cmd.title")}
      footer={
        <div class="flex items-center justify-between text-[11px] text-[var(--gi-editor-text-tertiary)]">
          <span>{t("pickerKeyboardHint")}</span>
          <span class="gi-tabular">{filteredItems().length}</span>
        </div>
      }
    >
      <div class="space-y-3">
        <SearchInput
          autofocus
          value={query()}
          onInput={setQuery}
          onKeyDown={handleSearchKeyDown}
          placeholder={t("cmd.placeholder")}
        />

        <div
          ref={listRef}
          role="listbox"
          class="max-h-[min(420px,56dvh)] overflow-y-auto pr-1 space-y-3 gi-editor-scroll"
        >
          <Show
            when={filteredItems().length > 0}
            fallback={<EmptyState title={t("cmd.empty")} />}
          >
            <For each={groupedSections()}>
              {(section) => (
                <div class="space-y-1">
                  <div class="px-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--gi-editor-text-tertiary)]">
                    {section.title}
                  </div>
                  <div class="space-y-0.5">
                    <For each={section.entries}>
                      {(entry) => {
                        const isActive = () =>
                          highlightedIndex() === entry.flatIndex;
                        return (
                          <button
                            type="button"
                            role="option"
                            aria-selected={isActive() ? "true" : "false"}
                            data-palette-index={entry.flatIndex}
                            onMouseEnter={() =>
                              setHighlightedIndex(entry.flatIndex)
                            }
                            onClick={() => runItem(entry.item)}
                            class={[
                              "w-full flex items-center justify-between gap-3 rounded-[9px] px-2.5 py-2 text-left transition cursor-pointer border",
                              isActive()
                                ? "border-[var(--gi-editor-accent)] bg-[var(--gi-editor-accent-soft)] text-[var(--gi-editor-text)]"
                                : "border-transparent hover:bg-[var(--gi-editor-zone-bg)] text-[var(--gi-editor-text)]",
                            ]}
                          >
                            <div class="min-w-0">
                              <div class="text-[13px] font-medium truncate">
                                {entry.item.title}
                              </div>
                              <Show when={entry.item.subtitle}>
                                <div class="mt-0.5 text-[11px] text-[var(--gi-editor-text-secondary)] truncate gi-tabular">
                                  {entry.item.subtitle}
                                </div>
                              </Show>
                            </div>
                            <Show when={entry.item.shortcut}>
                              <kbd class="gi-kbd shrink-0">
                                {entry.item.shortcut}
                              </kbd>
                            </Show>
                          </button>
                        );
                      }}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>
    </Modal>
  );
}
