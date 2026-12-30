#!/usr/bin/env bash
# Builds dist/free-hand-<version>.zip with only the files the game needs.
set -euo pipefail
cd "$(dirname "$0")/.."
version="$(node -p "require('./manifest.json').version")"
rm -rf dist && mkdir -p dist/free-hand
cp manifest.json plugin.js locales.json README.md LICENSE dist/free-hand/
(cd dist && zip -qr "free-hand-$version.zip" free-hand && rm -r free-hand)
echo "dist/free-hand-$version.zip"
