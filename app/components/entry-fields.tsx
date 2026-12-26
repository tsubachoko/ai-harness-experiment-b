import type { Notice } from "~/core/notice";
import type { EntryContent } from "~/core/types";
import { Field } from "./field";
import { problemFor } from "./notice";

type Values = { [K in "name" | "slug" | "description" | "body"]?: EntryContent[K] | undefined };

/** エントリの文字入力。閲覧だけのロールには読み取り専用で表示する。 */
export function EntryFields({
  values,
  notice,
  readOnly = false,
}: {
  values: Values;
  notice?: Notice | null | undefined;
  readOnly?: boolean;
}) {
  const problem = (field: string) => problemFor(field, notice);
  return (
    <>
      <Field name="name" label="名前（必須、100 文字以内）" problem={problem("name")}>
        {(props) => (
          <input
            {...props}
            data-testid="entry-name"
            defaultValue={values.name}
            readOnly={readOnly}
            aria-required
          />
        )}
      </Field>
      <Field
        name="slug"
        label="slug（必須、64 文字以内）"
        hint="公開 URL に使います。公開中に変えると、URL は直ちに変わります。半角の英小文字と数字を、ハイフンで区切ります（例: site-config）"
        problem={problem("slug")}
      >
        {(props) => (
          <input
            {...props}
            data-testid="entry-slug"
            defaultValue={values.slug}
            readOnly={readOnly}
            aria-required
            autoCapitalize="none"
            spellCheck={false}
          />
        )}
      </Field>
      <Field name="description" label="説明（任意、500 文字以内）" problem={problem("description")}>
        {(props) => (
          <textarea
            {...props}
            rows={2}
            data-testid="entry-description"
            defaultValue={values.description}
            readOnly={readOnly}
          />
        )}
      </Field>
      <Field
        name="body"
        label="本文（必須、JSON、1 MB 以下）"
        hint="オブジェクト・配列・文字列・数値・真偽値・null のいずれでも登録できます"
        problem={problem("body")}
      >
        {(props) => (
          <textarea
            {...props}
            rows={16}
            className="code"
            data-testid="entry-body"
            defaultValue={values.body}
            readOnly={readOnly}
            aria-required
            spellCheck={false}
          />
        )}
      </Field>
    </>
  );
}
