#!/bin/bash
# Compila o Vitral, empacota o Vitral.app e coloca em Aplicativos.
set -e
cd "$(dirname "$0")"

echo "→ Compilando (TypeScript)"
npm run build >/dev/null
npx tsc --noEmit -p .

echo "→ Empacotando o app"
npx @electron/packager . Vitral --platform=darwin --arch=arm64 --icon=icon.icns \
  --app-bundle-id=com.arthur.vitral --app-version=1.4.0 --extend-info=extend.plist \
  --ignore='^/(src|pacote|icon\.svg|montar-app\.sh|extend\.plist|build\.mjs|tsconfig\.json|renderer/app\.ts)' \
  --ignore='^/node_modules/monaco-editor/(esm|dev|min-maps)' \
  --no-asar --overwrite --out=pacote >/dev/null
codesign --force --deep --sign - -r='designated => identifier "com.arthur.vitral"' pacote/Vitral-darwin-arm64/Vitral.app

echo "→ Colocando em Aplicativos"
rm -rf /Applications/Vitral.app
ditto pacote/Vitral-darwin-arm64/Vitral.app /Applications/Vitral.app
echo "Pronto: abra o Vitral pelo Launchpad ou Spotlight."
