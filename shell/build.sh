#!/bin/bash
# Збирає бібліотеки Astal і оболонку. У /out лишається тільки те, що потрібно в образі

set -ouex pipefail

AGS_COMMIT=bbee2f18939f1ec7ff720e717cf305e73635628f # v3.1.2
ASTAL_COMMIT=c1d07137bddac97ddbbfd05a3f7aadd61436c5bc

fetch() {
    git init -q "$2"
    git -C "$2" fetch -q --depth 1 "https://github.com/Aylur/$1.git" "$3"
    git -C "$2" checkout -q FETCH_HEAD
}

fetch astal /tmp/astal "$ASTAL_COMMIT"
fetch ags /tmp/ags "$AGS_COMMIT"

for lib in astal/io astal/gtk4 network wireplumber battery; do
    build="/tmp/build/$lib"
    meson setup "$build" "/tmp/astal/lib/$lib" --prefix=/usr --libdir=lib64 --buildtype=release
    meson install -C "$build"
    DESTDIR=/tmp/stage meson install -C "$build" --no-rebuild
done

npm ci --prefix /tmp/ags --omit=dev --ignore-scripts
meson setup /tmp/build/ags /tmp/ags --prefix=/usr
meson install -C /tmp/build/ags

install -d /out/usr/bin /out/usr/lib64/girepository-1.0
cp -a /tmp/stage/usr/lib64/lib*.so.* /out/usr/lib64/
cp -a /tmp/stage/usr/lib64/girepository-1.0/*.typelib /out/usr/lib64/girepository-1.0/
ags bundle "$(dirname "$0")/src/app.tsx" /out/usr/bin/fluvia-shell --gtk 4
chmod 0755 /out/usr/bin/fluvia-shell

# GTK не читає woff2, тому шрифт макета перетворюємо на ttf
install -d /out/usr/share/fonts/geologica
for font in "$(dirname "$0")"/fonts/*.woff2; do
    python3 -m fontTools.ttLib.woff2 decompress -o "/out/usr/share/fonts/geologica/$(basename "$font" .woff2).ttf" "$font"
done
