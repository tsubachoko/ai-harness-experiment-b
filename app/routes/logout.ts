import { redirect } from "react-router";
import { getApp } from "~/services/app.server";
import { clearSessionCookie, flashCookie, sessionToken } from "~/web/cookies.server";
import type { Route } from "./+types/logout";

export async function action({ request }: Route.ActionArgs) {
  (await getApp()).auth.logout(sessionToken(request));
  return redirect("/login", {
    headers: [
      ["Set-Cookie", clearSessionCookie],
      ["Set-Cookie", flashCookie("logged-out")],
    ],
  });
}

export const loader = () => redirect("/entries");
