import { useRouteLoaderData } from "react-router";
import { formatDateTime } from "~/core/datetime";

export function DateTime({ iso }: { iso: string }) {
  const root = useRouteLoaderData<{ timeZone: string }>("root");
  return <time dateTime={iso}>{formatDateTime(iso, root?.timeZone ?? "UTC")}</time>;
}
