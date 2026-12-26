import { type PublicState, publicState } from "~/core/publication";
import type { Entry } from "~/core/types";

type Publication = Pick<Entry, "version" | "publishedVersion" | "slug">;

/** 絞り込みの選択肢の名前（F-LIST-3）。 */
export const STATE_LABELS: Record<PublicState, string> = {
  published: "公開中",
  unpublished: "非公開",
  stale: "未公開の変更あり",
};

/** 公開状態。一覧の行と編集画面で同じ見た目にする。 */
export function PublicStateBadge({ entry }: { entry: Omit<Publication, "slug"> }) {
  const state = publicState(entry);
  return (
    <span className={`badge state-${state}`}>
      {state === "stale" ? `公開中・${STATE_LABELS.stale}` : STATE_LABELS[state]}
    </span>
  );
}

/** 公開状態と、いま何が配信されているかの説明。 */
export function PublicationStatus({ entry }: { entry: Publication }) {
  const { version, publishedVersion, slug } = entry;
  const path = `/api/public/${slug}`;
  return (
    <div className="publication">
      <p data-testid="entry-public-state" data-state={publicState(entry)}>
        <PublicStateBadge entry={entry} />
      </p>
      {publishedVersion === null ? (
        <p className="hint">{path} は 404 を返します。</p>
      ) : (
        <>
          <p>
            公開 URL:{" "}
            <a href={path} target="_blank" rel="noreferrer">
              {path}
            </a>
          </p>
          <p className="hint">
            {publishedVersion === version
              ? `version ${version} の本文を配信しています。`
              : `配信しているのは version ${publishedVersion} の本文です。version ${version} の本文は、公開するまで配信されません。`}
          </p>
        </>
      )}
    </div>
  );
}
