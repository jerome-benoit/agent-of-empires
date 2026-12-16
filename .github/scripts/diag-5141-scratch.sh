#!/usr/bin/env bash
set -euo pipefail

instrument() {
  python3 - "$1" <<'PY'
from pathlib import Path
import sys

root = Path(sys.argv[1]) / "web"
spec = root / "tests/live/session-create.spec.ts"
source = spec.read_text()
old = '''    await expect.poll(async () => (await listSessions(serve.baseUrl)).length, { timeout: 10_000 }).toBe(0);
    await expect.poll(() => existsSync(projectPath), { timeout: 5_000 }).toBe(false);'''
new = '''    const dirAtResponse = existsSync(projectPath);
    try {
      await expect.poll(async () => (await listSessions(serve.baseUrl)).length, { timeout: 10_000 }).toBe(0);
      await expect.poll(() => existsSync(projectPath), { timeout: 5_000 }).toBe(false);
    } finally {
      const dirAtEnd = existsSync(projectPath);
      const purge = await deleteRes.json();
      const evidence = { http: deleteRes.status(), dirAtResponse, dirAtEnd, purge };
      console.log("SCRATCH_EVIDENCE " + JSON.stringify(evidence));
      await test.info().attach("scratch-evidence.json", {
        body: JSON.stringify(evidence, null, 2), contentType: "application/json",
      });
    }'''
assert source.count(old) == 1, "scratch scenario differs"
spec.write_text(source.replace(old, new))
helper = root / "tests/helpers/liveTest.ts"
source = helper.read_text()
old = '    if (testFailed || errors.length) {'
assert source.count(old) == 1, "serve log fixture differs"
helper.write_text(source.replace(old, '    if (process.env.AOE_E2E_DEBUG === "1" || testFailed || errors.length) {'))
PY
}

make_wrapper() {
  local wrapper=$1
  {
    printf '#!/usr/bin/env bash\nset -euo pipefail\nbinary=%q\ntrace=%q\n' "$2" "$3"
    cat <<'SH'
if [[ ${1:-} == serve && ${2:-} == --foreground ]]; then
  exec strace -D -ff -ttt -s 0 -e trace=%process,kill,pidfd_send_signal \
    -o "$trace" "$binary" "$@"
fi
exec "$binary" "$@"
SH
  } > "$wrapper"
  chmod +x "$wrapper"
}

if [[ ${1:-} == --instrument-only ]]; then
  instrument "$2"
  exit
elif [[ ${1:-} == --wrapper-only ]]; then
  make_wrapper "$2" "$3" "$4"
  exit
fi

export CARGO_TARGET_DIR="$RUNNER_TEMP/scratch-target"
export SCRATCH_OUT="$RUNNER_TEMP/scratch-comparison"
mkdir -p "$SCRATCH_OUT" "$RUNNER_TEMP/scratch-bin/target/debug"
export AOE_E2E_BINARY="$RUNNER_TEMP/scratch-bin/target/debug/aoe"

compare_case() (
  set -euo pipefail
  name=$1
  expected=$2
  export CASE_OUT="$SCRATCH_OUT/$name"
  mkdir -p "$CASE_OUT"
  cd "$GITHUB_WORKSPACE/$name"
  test "$(git rev-parse HEAD)" = "$expected"
  printf '%s\n' "$expected" > "$CASE_OUT/sha"
  timeout 17m cargo build --locked --features web 2>&1 | tee "$CASE_OUT/build.log"
  make_wrapper "$AOE_E2E_BINARY" "$CARGO_TARGET_DIR/debug/aoe" "$CASE_OUT/process"
  instrument "$PWD"
  cd web
  timeout 3m npx --no-install playwright install chromium
  args=(test --config=playwright.live.config.ts tests/live/session-create.spec.ts
        --project=chromium --workers=1 --retries=0
        --grep 'scratch sessions deleting a scratch session removes its scratch dir$'
        --output "$CASE_OUT/test-results")
  timeout 30s npx --no-install playwright "${args[@]}" --list | tee "$CASE_OUT/test-list.log"
  grep -Fxq 'Total: 1 test in 1 file' "$CASE_OUT/test-list.log"
  status=0
  timeout 100s npx --no-install playwright "${args[@]}" 2>&1 | tee "$CASE_OUT/playwright.log" || status=$?
  if [[ -d playwright-live-report ]]; then mv playwright-live-report "$CASE_OUT/"; fi
  exit "$status"
)

result=0
for case in baseline:6fce36e323ce7890da57082922bb94c4a9af023e coordinator:f17a5eed000c1317a0c4712691239d7043a7d9c0; do
  set +e
  compare_case "${case%%:*}" "${case#*:}"
  status=$?
  set -e
  printf '%s %s\n' "$case" "$status" | tee -a "$SCRATCH_OUT/status.tsv"
  if (( status != 0 )); then result=1; fi
  if [[ -d "$CARGO_TARGET_DIR" ]]; then
    (cd "$GITHUB_WORKSPACE/${case%%:*}" && cargo clean --target-dir "$CARGO_TARGET_DIR")
  fi
done
exit "$result"
