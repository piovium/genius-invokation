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

import type { JSX } from "@solidjs/web";

function SvgIcon(props: {
  class?: JSX.IntrinsicElements["svg"]["class"];
  children: JSX.Element;
}) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      class={props.class ?? "w-3.5 h-3.5 shrink-0"}
    >
      {props.children}
    </svg>
  );
}

type IconProps = { class?: JSX.IntrinsicElements["svg"]["class"] };

export function UndoIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M5.5 4.5 2.5 7.5l3 3" />
      <path d="M3 7.5h6.5a3.5 3.5 0 1 1 0 7H8" />
    </SvgIcon>
  );
}

export function RedoIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M10.5 4.5 13.5 7.5l-3 3" />
      <path d="M13 7.5H6.5a3.5 3.5 0 1 0 0 7H8" />
    </SvgIcon>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </SvgIcon>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="m4.5 4.5 7 7" />
      <path d="m11.5 4.5-7 7" />
    </SvgIcon>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="m6 4 4 4-4 4" />
    </SvgIcon>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="m4 6 4 4 4-4" />
    </SvgIcon>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M8 3.5v9" />
      <path d="M3.5 8h9" />
    </SvgIcon>
  );
}

export function MinusIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M3.5 8h9" />
    </SvgIcon>
  );
}
