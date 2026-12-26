import type { ReactNode } from "react";

type InputProps = {
  id: string;
  name: string;
  "aria-invalid": true | undefined;
  "aria-describedby": string | undefined;
};

/** ラベル・補足・エラーを入力と結び付ける。`children` には渡された属性を入力へ展開する関数を書く。 */
export function Field({
  name,
  label,
  hint,
  problem,
  children,
}: {
  name: string;
  label: string;
  hint?: string;
  problem?: string | undefined;
  children: (props: InputProps) => ReactNode;
}) {
  const hintId = hint ? `${name}-hint` : null;
  const problemId = problem ? `${name}-problem` : null;
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {children({
        id: name,
        name,
        "aria-invalid": problem ? true : undefined,
        "aria-describedby": [hintId, problemId].filter(Boolean).join(" ") || undefined,
      })}
      {hintId && (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      )}
      {problemId && (
        <p className="problem" id={problemId}>
          {problem}
        </p>
      )}
    </div>
  );
}
