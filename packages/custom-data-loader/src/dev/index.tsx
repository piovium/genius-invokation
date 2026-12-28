// Copyright (C) 2025 Guyutongxue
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

import {
  Show,
  createEffect,
  createSignal,
  onSettled,
  createMemo,
  type Component,
} from "solid-js";
import { CustomDataLoader } from "../..";
import wasmURL from "esbuild-wasm/esbuild.wasm?url";
import { render, dynamic } from "@solidjs/web";

import { AssetsManager, isDeckValidByCount } from "@gi-tcg/assets-manager";
import { DeckBuilder } from "@gi-tcg/deck-builder";
import { Game } from "@gi-tcg/core";
import { type Deck } from "@gi-tcg/typings";
import { createClient } from "@gi-tcg/web-ui-core";

import "@gi-tcg/deck-builder/style.css";
import "@gi-tcg/web-ui-core/style.css";

const root = document.querySelector("#root")!;

interface MonacoEditorProps {
  code?: string;
  onCodeChange?: (code: string) => void;
}

const MonacoEditor = (props: MonacoEditorProps) => {
  let container!: HTMLDivElement;
  onSettled(() => {
    const editor = import("./editor").then(({ setupEditor }) =>
      setupEditor(container, props.code ?? ""),
    );
    void editor.then((instance) => {
      const handleChange = () => props.onCodeChange?.(instance.getValue());
      instance.onDidChangeModelContent(handleChange);
    });
    return () => {
      void editor.then((instance) => instance.dispose());
    };
  });
  return <div class="editor" ref={container} />;
};

const App = () => {
  // 状态管理
  const [activeTab, setActiveTab] = createSignal(0);
  const [step1Complete, setStep1Complete] = createSignal(false);
  const [step2Complete, setStep2Complete] = createSignal(false);

  // 步骤1：Mod代码编辑器
  const [code, setCode] =
    createSignal(`// 在这里编写你的 GTS 模组。定义会自动获得 ID。
import { $, DamageType, DiceType } from "#custom-data-loader";

define attachment {
  name "费用护盾" as CostShield;
  description "附着于手牌或牌堆中的牌，使其费用增加 1 点。";
  image "https://example.com/cost-shield.png";
  addCost 1;
}

define skill {
  name "普通攻击" as NormalSkill;
  description "造成 1 点物理伤害。";
  skillType normal;
  cost DiceType.Cryo, 1;
  cost DiceType.Void, 2;
  :damage(DamageType.Physical, 1);
}

define skill {
  name "元素战技" as ElementalSkill;
  description "造成 2 点冰元素伤害。";
  skillType elemental;
  cost DiceType.Cryo, 3;
  :damage(DamageType.Cryo, 2);
}

define character {
  name "银狼" as SilverWolf;
  description "自定义角色示例。";
  image "https://b0.bdstatic.com/f93f5ab0e2d0848b09255837758ea2ee.jpg@h_1280";
  tags cryo, catalyst;
  health 10;
  energy 2;
  skills NormalSkill, ElementalSkill;
}

define eventCard {
  name "掀翻牌桌" as TableFlip;
  description "对敌方所有角色造成 10 点穿透伤害。";
  cost DiceType.Omni, 1;
  :damage(DamageType.Piercing, 10, $.opp.character);
}

define combatStatus {
  name "双重赐福" as DoubleBlessingStatus;
  description "入场时，先选择治疗或充能，再选择生成万能元素或抓牌；两次增益结算后弃置此状态。";
  on selfEnter {
    :selectOption("双重赐福：选择第一种增益", [
      { key: "heal", text: "复苏：治疗我方出战角色 2 点" },
      { key: "energy", text: "振奋：我方出战角色获得 1 点充能" },
    ]);
    :selectOption("双重赐福：选择第二种增益", [
      { key: "dice", text: "汇流：生成 2 个万能元素" },
      { key: "draw", text: "启迪：抓 2 张牌" },
    ]);
  }
  on selectOption {
    listenTo myself;
    if (:e.selectedKey === "heal") {
      :heal(2, $.my.active);
    } else if (:e.selectedKey === "energy") {
      :gainEnergy(1, $.my.active);
    } else if (:e.selectedKey === "dice") {
      :generateDice(DiceType.Omni, 2);
      :dispose();
    } else if (:e.selectedKey === "draw") {
      :drawCards(2);
      :dispose();
    }
  }
}

define eventCard {
  name "双重赐福" as DoubleBlessing;
  description "生成出战状态「双重赐福」：依次选择两种增益，结算后弃置该状态。";
  cost DiceType.Omni, 1;
  :combatStatus(DoubleBlessingStatus);
}`);

  // 步骤2：卡组构建器
  const [deck0, setDeck0] = createSignal<Deck>({
    cards: [],
    characters: new Array(3),
  });
  const [deck1, setDeck1] = createSignal<Deck>({
    cards: [],
    characters: new Array(3),
  });
  const [showDeckBuilder0, setShowDeckBuilder0] = createSignal(false);
  const [showDeckBuilder1, setShowDeckBuilder1] = createSignal(false);
  const [chessboard0, setChessboard0] = createSignal<Component>();
  const [chessboard1, setChessboard1] = createSignal<Component>();

  // 游戏数据
  const [gameData, setGameData] = createSignal<any>(null);
  const [assetsManager, setAssetsManager] = createSignal<AssetsManager>();

  // 尝试加载mod代码
  const loadMod = async () => {
    try {
      const loader = new CustomDataLoader({
        backend: "esbuild-wasm",
        backendOptions: { wasmURL },
      });
      await loader.loadMod(code());
      const [gameData, amOptions] = loader.done();
      setGameData(gameData);

      const am = new AssetsManager(amOptions);
      setAssetsManager(am);
      am.prepareForSync();

      setStep1Complete(true);
      setActiveTab(1);
    } catch (error) {
      alert(
        `加载mod时出错：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  };

  const canStep2Continue = createMemo(
    () => isDeckValidByCount(deck0()) && isDeckValidByCount(deck1()),
  );

  const loadFromCode = () => {
    const code = prompt("请输入官方牌组码：");
    return assetsManager()!.decode(code ?? "");
  };

  // 检查所有卡组是否有效并进入下一步
  const checkDecksAndContinue = () => {
    if (canStep2Continue()) {
      setStep2Complete(true);
      startGame();
      setActiveTab(2);
    } else {
      alert("请确保两副卡组都有3个角色和30张卡牌！");
    }
  };

  // 开始游戏
  const startGame = () => {
    if (!gameData()) return;

    const initState = Game.createInitialState({
      data: gameData(),
      decks: [deck0(), deck1()],
    });

    const gameInstance = new Game(initState);

    const [io0, Chessboard0] = createClient(0, {
      assetsManager: () => assetsManager()!,
    });
    const [io1, Chessboard1] = createClient(1, {
      assetsManager: () => assetsManager()!,
    });
    setChessboard0(() => Chessboard0);
    setChessboard1(() => Chessboard1);
    gameInstance.players[0].io = io0;
    gameInstance.players[1].io = io1;

    gameInstance.start();
  };

  createEffect(code, () => {
    setStep1Complete(false);
  });

  createEffect(
    () => [deck0(), deck1()] as const,
    () => {
      setStep2Complete(false);
    },
  );

  const Chessboard0 = dynamic(chessboard0);
  const Chessboard1 = dynamic(chessboard1);
  return (
    <div class="app">
      {/* 选项卡导航 */}
      <div class="tabs">
        <div
          class={["tab", { active: activeTab() === 0 }]}
          onClick={() => setActiveTab(0)}
        >
          编辑模组代码
        </div>
        <div
          class={[
            "tab",
            { active: activeTab() === 1, disabled: !step1Complete() },
          ]}
          onClick={() => step1Complete() && setActiveTab(1)}
        >
          构建你的卡组
        </div>
        <div
          class={[
            "tab",
            { active: activeTab() === 2, disabled: !step2Complete() },
          ]}
          onClick={() => step2Complete() && setActiveTab(2)}
        >
          开始游戏！
        </div>
      </div>

      {/* 选项卡内容 */}
      <div class="content">
        {/* 步骤1：Mod代码编辑器 */}
        <div class={["tab-content", { active: activeTab() === 0 }]}>
          <MonacoEditor code={code()} onCodeChange={setCode} />
          <div class="button-container">
            <button onClick={loadMod}>继续</button>
          </div>
        </div>

        {/* 步骤2：卡组构建器 */}
        <div class={["tab-content", { active: activeTab() === 1 }]}>
          {" "}
          <div class="deck-buttons">
            <button onClick={() => setDeck1(deck0())}>复制：先手→后手</button>
            <button onClick={() => setDeck0(deck1())}>复制：后手→先手</button>
          </div>
          <div class="deck-preview">
            <h3>
              先手卡组&nbsp;
              <button onClick={() => setShowDeckBuilder0(true)}>编辑</button>
            </h3>
            <p>
              角色:{" "}
              {deck0()
                .characters.map((id) => assetsManager()?.getNameSync(id))
                .join()}
            </p>
            <p>卡牌: {deck0().cards.length}/30</p>
            <p>状态: {isDeckValidByCount(deck0()) ? "有效" : "无效"}</p>
          </div>
          <div class="deck-preview">
            <h3>
              后手卡组&nbsp;
              <button onClick={() => setShowDeckBuilder1(true)}>编辑</button>
            </h3>
            <p>
              角色:{" "}
              {deck1()
                .characters.map((id) => assetsManager()?.getNameSync(id))
                .join()}
            </p>
            <p>卡牌: {deck1().cards.length}/30</p>
            <p>状态: {isDeckValidByCount(deck1()) ? "有效" : "无效"}</p>
          </div>
          <div class="button-container">
            <button
              onClick={checkDecksAndContinue}
              disabled={!canStep2Continue()}
            >
              继续
            </button>
          </div>
          {/* 卡组1构建器对话框 */}
          <dialog
            open={showDeckBuilder0()}
            ref={(el) => {
              if (showDeckBuilder0()) el.showModal();
              else el.close();
            }}
          >
            <div class="dialog-content">
              <h2>编辑卡组1</h2>
              <Show when={assetsManager()}>
                <DeckBuilder
                  class="h-full"
                  assetsManager={assetsManager()!}
                  deck={deck0()}
                  onChangeDeck={setDeck0}
                />
              </Show>
            </div>
            <div class="dialog-buttons">
              <button onClick={() => setShowDeckBuilder0(false)}>确定</button>
              <button onClick={() => setDeck0(loadFromCode())}>
                从官方牌组码加载
              </button>
            </div>
          </dialog>
          {/* 卡组2构建器对话框 */}
          <dialog
            open={showDeckBuilder1()}
            ref={(el) => {
              if (showDeckBuilder1()) el.showModal();
              else el.close();
            }}
          >
            <div class="dialog-content">
              <h2>编辑卡组2</h2>
              <Show when={assetsManager()}>
                <DeckBuilder
                  class="h-full"
                  assetsManager={assetsManager()!}
                  deck={deck1()}
                  onChangeDeck={setDeck1}
                />
              </Show>
            </div>
            <div class="dialog-buttons">
              <button onClick={() => setShowDeckBuilder1(false)}>确定</button>
              <button onClick={() => setDeck1(loadFromCode())}>
                从官方牌组码加载
              </button>
            </div>
          </dialog>
        </div>

        {/* 步骤3：游戏界面 */}
        <div class={["tab-content", { active: activeTab() === 2 }]}>
          <div class="game-container">
            <Chessboard0 />
            <Chessboard1 />
          </div>
        </div>
      </div>
    </div>
  );
};

render(() => <App />, root);
