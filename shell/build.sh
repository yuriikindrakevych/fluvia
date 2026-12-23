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

for lib in astal/io astal/gtk4 apps auth battery bluetooth network notifd wireplumber; do
    build="/tmp/build/$lib"
    options=()
    case $lib in apps | notifd) options=(-Dcli=false) ;; esac
    meson setup "$build" "/tmp/astal/lib/$lib" --prefix=/usr --libdir=lib64 --buildtype=release "${options[@]}"
    meson install -C "$build"
    DESTDIR=/tmp/stage meson install -C "$build" --no-rebuild
done

npm ci --prefix /tmp/ags --omit=dev --ignore-scripts
meson setup /tmp/build/ags /tmp/ags --prefix=/usr
meson install -C /tmp/build/ags

install -d /out/etc/pam.d /out/usr/{bin,libexec} /out/usr/lib64/girepository-1.0 /out/usr/share/{glib-2.0/schemas,backgrounds/ribbons}
cp -a /tmp/stage/usr/lib64/lib*.so.* /out/usr/lib64/
cp -a /tmp/stage/usr/lib64/girepository-1.0/*.typelib /out/usr/lib64/girepository-1.0/
cp -a /tmp/stage/usr/share/glib-2.0/schemas/*.xml /out/usr/share/glib-2.0/schemas/
cp /tmp/stage/etc/pam.d/astal-auth /out/etc/pam.d/

bundle() {
    ags bundle "$(dirname "$0")/src/$1" "$2" --gtk 4
    # Файл .so без номера є лише в пакеті -devel, а в образі його немає
    sed -i 's|libgtk4-layer-shell\.so"|libgtk4-layer-shell.so.0"|' "$2"
    grep -q '^LD_PRELOAD="/usr/lib64/libgtk4-layer-shell\.so\.0"' "$2"
    chmod 0755 "$2"
}

bundle app.tsx /out/usr/bin/fluvia-shell
bundle lock.tsx /out/usr/libexec/lock-screen
# Служба агентів вікон не має, тому GTK їй не потрібен
bundle agents-service.ts /out/usr/libexec/agents
sed -i '/^LD_PRELOAD=/s/^LD_PRELOAD="[^"]*" *//' /out/usr/libexec/agents

gcc -O2 -Wall -Wextra -Werror -D_FORTIFY_SOURCE=3 -D_GNU_SOURCE -o /out/usr/libexec/super-tap "$(dirname "$0")/super-tap.c"

python3 "$(dirname "$0")/wallpaper.py" "$(dirname "$0")/assets" /out/usr/share/backgrounds/ribbons
python3 "$(dirname "$0")/cursor.py" /out/usr/share/icons/ribbons

# GTK не читає woff2, тому шрифт макета перетворюємо на ttf
install -d /out/usr/share/fonts/geologica
for font in "$(dirname "$0")"/assets/*.woff2; do
    python3 -m fontTools.ttLib.woff2 decompress -o "/out/usr/share/fonts/geologica/$(basename "$font" .woff2).ttf" "$font"
done
