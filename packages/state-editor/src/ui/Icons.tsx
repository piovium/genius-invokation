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

import type { ComponentProps, JSX } from "@solidjs/web";

function SvgIcon(props: {
  class?: ComponentProps<"svg">["class"];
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

type IconProps = { class?: ComponentProps<"svg">["class"] };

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

export function ArrowUpIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M8 12.5v-9" />
      <path d="m4.5 7 3.5-3.5L11.5 7" />
    </SvgIcon>
  );
}

export function ArrowDownIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M8 3.5v9" />
      <path d="m4.5 9 3.5 3.5L11.5 9" />
    </SvgIcon>
  );
}

export function GripIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      class={props.class ?? "w-3.5 h-3.5 shrink-0"}
    >
      <circle cx="5.5" cy="4" r="1.15" />
      <circle cx="10.5" cy="4" r="1.15" />
      <circle cx="5.5" cy="8" r="1.15" />
      <circle cx="10.5" cy="8" r="1.15" />
      <circle cx="5.5" cy="12" r="1.15" />
      <circle cx="10.5" cy="12" r="1.15" />
    </svg>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" />
      <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
    </SvgIcon>
  );
}

export function CodeIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M5.5 4.5 2 8l3.5 3.5" />
      <path d="M10.5 4.5 14 8l-3.5 3.5" />
      <path d="m9 3.5-2 9" />
    </SvgIcon>
  );
}

export function DownloadIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M8 2.5v7.5" />
      <path d="m5 7.5 3 3 3-3" />
      <path d="M3 11.5v1a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5v-1" />
    </SvgIcon>
  );
}

export function UploadIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M8 10V2.5" />
      <path d="M5 5.5 8 2.5l3 3" />
      <path d="M3 11.5v1a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5v-1" />
    </SvgIcon>
  );
}

export function SwapIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M3 5.5h10" />
      <path d="m10.5 3 2.5 2.5-2.5 2.5" />
      <path d="M13 10.5H3" />
      <path d="m5.5 8-2.5 2.5L5.5 13" />
    </SvgIcon>
  );
}

export function NextRoundIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M3.5 4.5v7l5-3.5-5-3.5Z" />
      <path d="M9.5 4.5v7l4.5-3.5-4.5-3.5Z" />
    </SvgIcon>
  );
}

export function MoreHorizontalIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      class={props.class ?? "w-3.5 h-3.5 shrink-0"}
    >
      <circle cx="3.25" cy="8" r="1.25" />
      <circle cx="8" cy="8" r="1.25" />
      <circle cx="12.75" cy="8" r="1.25" />
    </svg>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M3 4.5h10" />
      <path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" />
      <path d="M4.5 4.5 5 12.5a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1l.5-8" />
    </SvgIcon>
  );
}

export function LinkIcon(props: IconProps) {
  return (
    <SvgIcon class={props.class}>
      <path d="M6.5 9.5a3.2 3.2 0 0 0 4.5 0l2-2a3.2 3.2 0 0 0-4.5-4.5l-1 1" />
      <path d="M9.5 6.5a3.2 3.2 0 0 0-4.5 0l-2 2a3.2 3.2 0 0 0 4.5 4.5l1-1" />
    </SvgIcon>
  );
}
