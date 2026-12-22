import type { Notice } from "~/core/notice";
import { ROLES } from "~/core/types";
import { Field } from "./field";
import { problemFor } from "./notice";

export function UserFields({
  mode,
  values,
  notice,
  passwordHint,
}: {
  mode: "new" | "edit";
  values: { username?: string | undefined; role?: string | undefined; active: boolean };
  notice: Notice | null | undefined;
  passwordHint?: string;
}) {
  const problem = (field: string) => problemFor(field, notice);
  return (
    <>
      <Field
        name="username"
        label="ユーザー名"
        hint={
          mode === "new"
            ? "半角の英小文字・数字・アンダースコア、3〜32 文字。作成後は変更できません"
            : "作成後は変更できません"
        }
        problem={problem("username")}
      >
        {(props) => (
          <input
            {...props}
            data-testid="user-username"
            defaultValue={values.username}
            readOnly={mode === "edit"}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </Field>
      <Field
        name="password"
        label={mode === "new" ? "パスワード（8〜72 文字）" : "新しいパスワード（8〜72 文字）"}
        {...(passwordHint ? { hint: passwordHint } : {})}
        problem={problem("password")}
      >
        {(props) => (
          <input
            {...props}
            type="password"
            data-testid="user-password"
            autoComplete="new-password"
          />
        )}
      </Field>
      <Field name="role" label="ロール" problem={problem("role")}>
        {(props) => (
          <select {...props} data-testid="user-role" defaultValue={values.role ?? "viewer"}>
            {ROLES.map((role) => (
              <option key={role}>{role}</option>
            ))}
          </select>
        )}
      </Field>
      <div className="check">
        <input type="hidden" name="active" value="false" />
        <input
          type="checkbox"
          id="active"
          name="active"
          value="true"
          data-testid="user-active"
          defaultChecked={values.active}
          aria-describedby={problem("active") ? "active-problem" : undefined}
        />
        <label htmlFor="active">有効（ログインできる）</label>
      </div>
      {problem("active") && (
        <p className="problem" id="active-problem">
          {problem("active")}
        </p>
      )}
    </>
  );
}
