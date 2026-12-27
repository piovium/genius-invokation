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

export const examplePath = "/workspace/example.gts";

const declarations = import.meta.glob<string>("../../dist/gts/**/*.d.ts", {
  eager: true,
  query: "?raw",
  import: "default",
});
const gtsOptions = {
  providerImportSource: "/provider",
  runtimeImportSource: "/provider/runtime",
};

export function workspaceFiles(
  initialCode: string,
  mapper?: {
    name: string;
    extensions: readonly string[];
  },
) {
  return {
    [examplePath]: initialCode,
    ...Object.fromEntries(
      Object.entries(declarations).map(([path, text]) => [
        path.replace("../../dist/gts/", "/provider/"),
        text,
      ]),
    ),
    "/package.json": JSON.stringify({
      imports: { "#custom-data-loader": "./provider/data.js" },
    }),
    "/workspace/tsconfig.json": JSON.stringify({
      compilerOptions: {
        lib: ["esnext"],
        types: [],
        target: "esnext",
        module: "preserve",
        verbatimModuleSyntax: true,
        erasableSyntaxOnly: true,
        moduleDetection: "force",
        noEmit: true,
        strict: true,
        skipLibCheck: true,
      },
      contentMappers: mapper && [
        {
          package: mapper.name,
          extensions: mapper.extensions,
          options: gtsOptions,
        },
      ],
      include: ["**/*.gts", "**/*.ts"],
    }),
  };
}
