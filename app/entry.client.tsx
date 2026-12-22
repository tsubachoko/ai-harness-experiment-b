import { StrictMode, startTransition } from "react";
import { hydrateRoot } from "react-dom/client";
import { HydratedRouter } from "react-router/dom";

const sink = document.querySelector<HTMLMetaElement>('meta[name="error-sink"]')?.content;
if (sink) {
  const { startErrorCollection } = await import("./observability/browser");
  startErrorCollection(JSON.parse(sink));
}

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});
