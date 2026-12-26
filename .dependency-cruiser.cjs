/**
 * 層: core（純粋なルール） <- storage（SQLite） <- services（ユースケース） <- web（HTTP 変換） <- routes（画面）
 * components は表示専用で、core の型・表示ルールだけを使う。
 */
module.exports = {
  forbidden: [
    {
      name: "core-is-pure",
      comment: "core は他の層にも Node API・ライブラリにも依存しない（テストは除く）",
      severity: "error",
      from: { path: "^app/core/", pathNot: "\\.test\\.ts$" },
      to: { pathNot: "^app/core/" },
    },
    {
      name: "storage-only-uses-core",
      severity: "error",
      from: { path: "^app/storage/", pathNot: "\\.test\\.ts$" },
      to: { path: "^app/", pathNot: "^app/(core|storage)/" },
    },
    {
      name: "services-do-not-know-http-or-ui",
      severity: "error",
      from: { path: "^app/services/", pathNot: "\\.test\\.ts$" },
      to: {
        path: "^(app/(web|routes|components)/|node_modules/(react|react-dom|react-router|@react-router)/)",
      },
    },
    {
      name: "web-does-not-know-ui-or-storage",
      severity: "error",
      from: { path: "^app/web/" },
      to: { path: "^app/(routes|components|storage)/" },
    },
    {
      name: "components-are-presentational",
      severity: "error",
      from: { path: "^app/components/" },
      to: { path: "^app/", pathNot: "^app/(core|components)/" },
    },
    {
      name: "routes-go-through-services",
      comment: "画面から直接ストレージを触ると、認可と履歴記録を迂回できてしまう",
      severity: "error",
      from: { path: "^app/(routes/|root|entry)" },
      to: { path: "^app/storage/" },
    },
    { name: "no-circular", severity: "error", from: {}, to: { circular: true } },
    {
      name: "not-to-unresolvable",
      severity: "error",
      from: {},
      to: { couldNotResolve: true, pathNot: "^(\\./\\+types/|virtual:)" },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    doNotFollow: { path: "node_modules" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default"],
    },
  },
};
