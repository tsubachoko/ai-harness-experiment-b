import { useEffect, useRef, useSyncExternalStore } from "react";
import { useSubmit } from "react-router";

const subscribe = () => () => undefined;

/** JavaScript が動き始めたら true。 */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

const DELAY_MS = 150;

/** 絞り込みフォームを、入力が止まったら送信する。Enter や送信ボタンでも送信できる。 */
export function useAutoSubmit() {
  const submit = useSubmit();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return {
    onChange(event: React.FormEvent<HTMLFormElement>) {
      const form = event.currentTarget;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => submit(form, { replace: true }), DELAY_MS);
    },
    onSubmit: () => clearTimeout(timer.current),
  };
}
