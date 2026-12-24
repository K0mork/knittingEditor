#!/usr/bin/env bash
# 本番（GitHub Pages）へ最後に配信できたコミットのSHAを出す。配信元を確かめられなければ1で終わる。
# `ci.yml`の`changes`（配信が要るかの判定）と`deploy`（古い版での上書きの防止）が使う。
set -euo pipefail

deployments="repos/$GITHUB_REPOSITORY/deployments"
for id in $(gh api "$deployments?environment=github-pages&per_page=30" --jq '.[].id'); do
  # 新しい配信が成功すると、前の配信は`inactive`になる。`success`は今配信されている版だけに付く。
  state="$(gh api "$deployments/$id/statuses?per_page=1" --jq '.[0].state')" || state=''
  if [[ "$state" == success ]]; then
    gh api "$deployments/$id" --jq '.sha'
    exit 0
  fi
done
echo 'no successful Pages deployment was found' >&2
exit 1
