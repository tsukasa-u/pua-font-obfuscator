#!/usr/bin/env bash
set -euo pipefail

verify_source_example() {
  local file="$1" name="$2"
  if ! grep -Fq 'from "pua-font-obfuscator"' "$file"; then
    echo "$name:MISSING_PACKAGE_IMPORT"
    return 1
  fi
  if ! grep -Fq 'withFetchObfuscation' "$file"; then
    echo "$name:MISSING_FETCH_ADAPTER"
    return 1
  fi
  if ! grep -Fq 'selectors: [".secret"]' "$file"; then
    echo "$name:MISSING_SELECTOR"
    return 1
  fi
  if ! grep -Fq 'fontRoutePrefix: "/_obf/font"' "$file"; then
    echo "$name:MISSING_FONT_ROUTE"
    return 1
  fi
}

verify_failure_self_test() {
  if ! verify_source_example /dev/null verify-self-test; then
    echo "verify-self-test:OK (required failure detected)"
    return 0
  fi
  echo "verify_examples.sh self-test did not fail as expected" >&2
  return 1
}

if [[ "${BASH_SOURCE[0]}" != "$0" ]]; then
  return 0
fi

cd "$(dirname "$0")/.."
if [[ "${1:-}" == "--self-test-failure" && $# -eq 1 ]]; then
  verify_failure_self_test
  exit 0
fi
if [[ $# -ne 0 ]]; then
  echo "Usage: $0 [--self-test-failure]" >&2
  exit 2
fi

pnpm build
verify_source_example examples/fetch/main.ts fetch
pnpm exec tsx scripts/playwright-browser-test.ts --smoke
