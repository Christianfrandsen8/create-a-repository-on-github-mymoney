#!/usr/bin/env bash
# Rebuilds lib/supabase-js.mjs: the Supabase client bundled into one ES module,
# so the app keeps working without a build step and the service worker can cache it.
set -euo pipefail
VERSION="${1:-2.120.0}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"
npm init -y >/dev/null
npm install "@supabase/supabase-js@$VERSION" esbuild >/dev/null
echo "export { createClient } from '@supabase/supabase-js';" > entry.mjs
npx esbuild entry.mjs --bundle --format=esm --minify --platform=browser --legal-comments=eof --outfile=out.mjs
{
  echo "// @supabase/supabase-js $VERSION (MIT License, https://github.com/supabase/supabase-js)"
  echo "// Bundled into one browser ES module by scripts/bundle-supabase.sh. Do not edit by hand."
  cat out.mjs
} > "$ROOT/lib/supabase-js.mjs"
echo "Wrote lib/supabase-js.mjs"
