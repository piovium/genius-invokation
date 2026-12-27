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
