// Copyright (C) 2024-2025 Guyutongxue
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

import { NoReactiveSymbol } from "../runtime/reactive";

class CustomEventDefinition<T, Inline extends boolean> {
  readonly [NoReactiveSymbol] = true;
  declare readonly _typeGuard: T;

  constructor(
    readonly name: string,
    readonly inline: Inline,
  ) {}
}

export type StandaloneCustomEvent<T = unknown> = CustomEventDefinition<
  T,
  false
>;
export type InlineCustomEvent<T = unknown> = CustomEventDefinition<T, true>;
export type CustomEvent<T = unknown> =
  StandaloneCustomEvent<T> | InlineCustomEvent<T>;

export function createCustomEvent<T = void>(
  name?: string,
  options?: { inline: false },
): StandaloneCustomEvent<T>;
export function createCustomEvent<T = void>(
  name: string | undefined,
  options: { inline: true },
): InlineCustomEvent<T>;
export function createCustomEvent<T = void>(
  name = "",
  { inline = false }: { inline?: boolean } = {},
) {
  return Object.freeze(new CustomEventDefinition<T, boolean>(name, inline));
}

export function isCustomEvent(value: unknown): value is CustomEvent {
  return value instanceof CustomEventDefinition;
}
