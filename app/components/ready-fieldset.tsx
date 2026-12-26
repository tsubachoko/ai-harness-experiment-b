import type { ReactNode } from "react";
import { useHydrated } from "./hooks";

/**
 * JavaScript が動き始めるまで中の入力を無効にする。それより前に入力されると、React が初期値で
 * 上書きしたり、入力の通知を受け取れなかったりして、利用者の入力が黙って失われるため。
 */
export function ReadyFieldset({ children }: { children: ReactNode }) {
  return (
    <fieldset className="contents" disabled={!useHydrated()}>
      {children}
    </fieldset>
  );
}
