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
// along with this program.  If not, see <https://www.gnu.org/licenses/>.

export type DomainErrorKind =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "service_unavailable"
  | "internal";

export interface DomainErrorOptions extends ErrorOptions {
  readonly code?: string;
}

export class DomainError extends Error {
  readonly kind: DomainErrorKind;
  readonly code?: string;

  constructor(
    kind: DomainErrorKind,
    message?: string,
    options?: DomainErrorOptions,
  ) {
    super(message, options);
    this.kind = kind;
    this.code = options?.code;
    this.name = new.target.name;
  }
}
