import { index, layout, type RouteConfig, route } from "@react-router/dev/routes";

export default [
  index("routes/index.ts"),
  route("healthz", "routes/healthz.ts"),
  route("api/public/:slug", "routes/public-entry.ts"),
  route("login", "routes/login.tsx"),
  route("logout", "routes/logout.ts"),
  layout("routes/app-layout.tsx", [
    layout("routes/page-boundary.tsx", [
      route("entries", "routes/entry-list.tsx"),
      route("entries/new", "routes/entry-new.tsx"),
      route("entries/:id", "routes/entry-edit.tsx"),
      route("entries/:id/history", "routes/entry-history.tsx"),
      route("history", "routes/history-list.tsx"),
      route("history/:id", "routes/history-detail.tsx"),
      route("users", "routes/user-list.tsx"),
      route("users/new", "routes/user-new.tsx"),
      route("users/:id", "routes/user-edit.tsx"),
      route("*", "routes/not-found.ts"),
    ]),
  ]),
] satisfies RouteConfig;
