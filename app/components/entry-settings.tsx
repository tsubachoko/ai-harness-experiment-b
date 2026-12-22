import type { EntrySettings } from "~/core/types";

/** 公開設定・出力形式・エンベロープの入力。 */
export function SettingsFields({
  value,
  onChange,
}: {
  value: EntrySettings;
  onChange: (next: EntrySettings) => void;
}) {
  return (
    <>
      <div className="check">
        {/* チェックを外した状態も送るため、先に OFF の値を置く */}
        <input type="hidden" name="published" value="false" />
        <input
          type="checkbox"
          id="published"
          name="published"
          value="true"
          data-testid="entry-publish"
          checked={value.published}
          onChange={(e) => onChange({ ...value, published: e.target.checked })}
        />
        <label htmlFor="published">公開する</label>
      </div>
      <div className="field">
        <label htmlFor="outputFormat">出力形式</label>
        <select
          id="outputFormat"
          name="outputFormat"
          data-testid="output-format"
          value={value.outputFormat}
          onChange={(e) =>
            onChange({
              ...value,
              outputFormat: e.target.value === "minified" ? "minified" : "pretty",
            })
          }
        >
          <option value="pretty">pretty（整形）</option>
          <option value="minified">minified（空白なし）</option>
        </select>
      </div>
      <div className="check">
        <input type="hidden" name="outputEnvelope" value="false" />
        <input
          type="checkbox"
          id="outputEnvelope"
          name="outputEnvelope"
          value="true"
          data-testid="output-envelope"
          checked={value.outputEnvelope}
          onChange={(e) => onChange({ ...value, outputEnvelope: e.target.checked })}
        />
        <label htmlFor="outputEnvelope">
          エンベロープで包む（slug・version・更新日時を付ける）
        </label>
      </div>
    </>
  );
}
