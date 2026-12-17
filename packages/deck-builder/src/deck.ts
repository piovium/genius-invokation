import type {
  DeckDataActionCardInfo,
  DeckDataCharacterInfo,
} from "@gi-tcg/assets-manager";
import type { AllCardsProps } from "./AllCards";

export function removeCharacter(props: AllCardsProps, index: number) {
  const characters = props.deck.characters.map((id) => id);
  delete characters[index];
  const valid = actionCardFilter(props.characters, characters);
  const cards = props.deck.cards.filter((id) =>
    valid(props.actionCards.get(id)!),
  );
  props.onChangeDeck?.({ ...props.deck, characters, cards });
}

/** returns a filter function computes each action cards' validity  */
export function actionCardFilter(
  characterInfo: Map<number, DeckDataCharacterInfo>,
  deckChs: number[],
) {
  const tags = deckChs.flatMap((id) => characterInfo.get(id)?.tags ?? []);
  return (card: DeckDataActionCardInfo) => {
    if (card.relatedCharacterId !== null) {
      return deckChs.includes(card.relatedCharacterId);
    }
    if (card.relatedCharacterTag !== null) {
      return tags.filter((tag) => tag === card.relatedCharacterTag).length >= 2;
    }
    return true;
  };
}
