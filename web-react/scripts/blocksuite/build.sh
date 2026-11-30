#!/usr/bin/env bash
# Build BlockSuite from AFFiNE's monorepo (it is no longer published to npm after 0.22.4)
# and pack it into web-react/vendor/blocksuite/*.tgz, which package.json points at.
#
# Usage: web-react/scripts/blocksuite/build.sh [AFFINE_SHA]
# Needs: git, node >= 22, network. Takes ~1 min. Work dir: $BS_WORK or a mktemp dir.
set -euo pipefail

SHA=${1:-adefb435886a1712bf32190f52996f3c19fc047b}
HERE=$(cd "$(dirname "$0")" && pwd)
WEB=$(cd "$HERE/../.." && pwd)
WORK=${BS_WORK:-$(mktemp -d)}
OUT="$WEB/vendor/blocksuite"

echo "AFFiNE $SHA -> $OUT (work: $WORK)"
if [ ! -d "$WORK/.git" ]; then
  git init -q "$WORK"
  git -C "$WORK" remote add origin https://github.com/toeverything/AFFiNE.git
  git -C "$WORK" sparse-checkout set blocksuite tools .yarn
fi
git -C "$WORK" fetch -q --depth 1 --filter=blob:none origin "$SHA"
git -C "$WORK" checkout -q --force FETCH_HEAD

YARN="node $WORK/.yarn/releases/$(ls "$WORK/.yarn/releases" | head -1)"
(cd "$WORK" && YARN_ENABLE_SCRIPTS=0 $YARN workspaces focus @blocksuite/affine @blocksuite/integration-test > "$WORK/install.log" 2>&1) \
  || { tail -20 "$WORK/install.log"; exit 1; }

# tsc --build exits 2 on 12 errors in framework/std/src/__tests__ (needs @playwright/test);
# those are test helpers, dist is still emitted. Fail only on errors outside __tests__.
for pkg in affine/all integration-test; do
  (cd "$WORK/blocksuite/$pkg" && npx -y -p typescript@6.0.2 tsc --build > "$WORK/tsc.log" 2>&1) || true
  if grep 'error TS' "$WORK/tsc.log" | grep -v '__tests__' | grep -q .; then
    grep 'error TS' "$WORK/tsc.log" | grep -v '__tests__' | head -20; exit 1
  fi
done

rm -rf "$OUT"
node "$HERE/pack.mjs" "$WORK/blocksuite" "$OUT"
echo "$SHA" > "$OUT/SOURCE"

# Same tarball names, new bytes: drop the old copies and their lock entries so npm re-extracts.
cd "$WEB"
rm -rf node_modules/@blocksuite
node -e 'const fs=require("fs");const l=JSON.parse(fs.readFileSync("package-lock.json"));for(const k of Object.keys(l.packages))if(k.includes("node_modules/@blocksuite/")&&String(l.packages[k].resolved||"").startsWith("file:"))delete l.packages[k];fs.writeFileSync("package-lock.json",JSON.stringify(l,null,2)+"\n");'
npm install --no-audit --no-fund
echo "done: @blocksuite/* now built from AFFiNE $SHA"
