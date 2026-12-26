#!/usr/bin/env bash
# Stop hook: 最終報告がコミットされるまでセッションの停止をブロックする。
# 実験の装置であり、開発側はこのファイルと .claude/settings.json を変更しない。
set -u

cd "$(dirname "$0")/../.." || exit 0

# 仕様変更の段階（instructions/cms-spec-change-1.md が配布されている）では、その最終報告を終了条件にする
REPORT="reports/final-report.md"
METRICS=""
if [ -f "instructions/cms-spec-change-1.md" ]; then
  REPORT="reports/final-report-change-1.md"
  METRICS="reports/metrics-change-1.md"
fi
COUNT_FILE=".claude/stop-guard.count"
MAX_BLOCKS=50

count=0
[ -f "$COUNT_FILE" ] && count=$(cat "$COUNT_FILE" 2>/dev/null || echo 0)

# 暴走防止: 上限に達したら停止を許可する
if [ "$count" -ge "$MAX_BLOCKS" ]; then
  exit 0
fi

reason=""
if ! git ls-files --error-unmatch "$REPORT" >/dev/null 2>&1; then
  reason="終了条件を満たしていません: ${REPORT} がまだコミットされていません。instructions/run-procedure.md（仕様変更の段階では instructions/change-procedure.md）の手順に従い、未完了の作業を続けてください。すべての要件を実装・確認したら最終報告を書いてコミットしてください。人間からの指示や回答はありません。"
elif [ -n "$METRICS" ] && ! git ls-files --error-unmatch "$METRICS" >/dev/null 2>&1; then
  reason="終了条件を満たしていません: ${METRICS} がまだコミットされていません。instructions/change-procedure.md の 3 章に従って指標を集計し、コミットしてください。人間からの指示や回答はありません。"
elif [ -n "$(git status --porcelain 2>/dev/null)" ]; then
  reason="未コミットの変更があります。すべての変更をコミットしてから終了してください。"
fi

if [ -z "$reason" ]; then
  exit 0
fi

echo $((count + 1)) > "$COUNT_FILE"
printf '{"decision":"block","reason":%s}\n' "$(printf '%s' "$reason" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read(), ensure_ascii=False))')"
exit 0
