import { useEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useSubmit } from "react-router";

const subscribe = () => () => undefined;

/** JavaScript が動き始めたら true。 */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

const DELAY_MS = 150;

/** フォームの表示を URL の検索条件に合わせる。URL に無い項目は、空または先頭の選択肢に戻す。 */
function showQuery(form: HTMLFormElement, search: string) {
  const params = new URLSearchParams(search);
  for (const element of form.elements) {
    if (element instanceof HTMLInputElement && element.type === "checkbox")
      element.checked = params.get(element.name) === element.value;
    else if (element instanceof HTMLInputElement) element.value = params.get(element.name) ?? "";
    if (element instanceof HTMLSelectElement)
      element.value = params.get(element.name) ?? element.options[0]?.value ?? "";
  }
}

/**
 * 絞り込みフォームを、入力が止まったら送信する。Enter や送信ボタンでも送信できる。
 * リンクや「戻る」で条件が変わったときは、入力欄の表示を条件に合わせる。
 */
export function useAutoSubmit() {
  const submit = useSubmit();
  const { search } = useLocation();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** このフォームが最後に送った条件。その結果が届くまでに続けて入力された文字を消さないために使う。 */
  const submitted = useRef(search);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (search === submitted.current || !form.current) return;
    submitted.current = search;
    clearTimeout(timer.current);
    showQuery(form.current, search);
  }, [search]);

  const remember = (element: HTMLFormElement) => {
    clearTimeout(timer.current);
    const entries = [...new FormData(element)].map(([key, value]) => [key, String(value)]);
    submitted.current = `?${new URLSearchParams(entries)}`;
  };
  return {
    ref: form,
    onChange(event: React.FormEvent<HTMLFormElement>) {
      const element = event.currentTarget;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        remember(element);
        submit(element, { replace: true });
      }, DELAY_MS);
    },
    onSubmit: (event: React.FormEvent<HTMLFormElement>) => remember(event.currentTarget),
  };
}
