#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
APP_DIR="$(pwd)"

echo "============================================================"
echo "  Browser NC — Instalador y Lanzador Universal para Linux"
echo "============================================================"

# 1. Verificar si npm/node están instalados en esta PC Linux
if ! command -v npm >/dev/null 2>&1; then
  echo "[*] Node.js / npm no detectado. Instalando automáticamente..."
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update && (sudo apt-get install -y nodejs npm libnss3 libatk-bridge2.0-0 libgtk-3-0 libgbm1 libasound2t64 || sudo apt-get install -y nodejs npm libnss3 libatk-bridge2.0-0 libgtk-3-0 libgbm1 libasound2)
  elif command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y nodejs npm
  elif command -v pacman >/dev/null 2>&1; then
    sudo pacman -Sy --noconfirm nodejs npm
  fi
fi

# 2. Si no existe el binario Linux de Electron, instalar paquetes y forzar node install.js (desactivando ELECTRON_SKIP_BINARY_DOWNLOAD)
unset ELECTRON_SKIP_BINARY_DOWNLOAD
if [ ! -f "./node_modules/electron/dist/electron" ]; then
  echo "[*] Configurando binarios nativos de Electron para Linux..."
  rm -rf ./node_modules/electron/dist
  npm install
  if [ -f "./node_modules/electron/install.js" ] && [ ! -f "./node_modules/electron/dist/electron" ]; then
    echo "[*] Descargando binario de Electron para Linux..."
    env -u ELECTRON_SKIP_BINARY_DOWNLOAD node ./node_modules/electron/install.js
  fi
fi

chmod +x ./node_modules/electron/dist/electron 2>/dev/null || true

# 3. Crear acceso directo .desktop en aplicaciones y en el Escritorio de Linux
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/browser-nc.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Browser NC
Comment=Browser NC — Navegador Privado + Escudos + Zero-RAM
Exec="$APP_DIR/node_modules/electron/dist/electron" "$APP_DIR" --no-sandbox
Icon=$APP_DIR/src/assets/browser-nc.png
Terminal=false
Categories=Network;WebBrowser;
StartupWMClass=com.browsernc.app
EOF
chmod +x "$HOME/.local/share/applications/browser-nc.desktop"

for DDIR in "$HOME/Desktop" "$HOME/Escritorio"; do
  if [ -d "$DDIR" ]; then
    cp "$HOME/.local/share/applications/browser-nc.desktop" "$DDIR/Browser-NC.desktop"
    chmod +x "$DDIR/Browser-NC.desktop"
  fi
done

echo "[*] Iniciando Browser NC..."
exec ./node_modules/electron/dist/electron . --no-sandbox "$@"
