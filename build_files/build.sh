#!/bin/bash

set -ouex pipefail

cp -avf /ctx/system_files/. /

PACKAGES=(
    # Робочий стіл
    niri
    alacritty
    xdg-desktop-portal-gnome
    xdg-desktop-portal-gtk
    gnome-keyring
    gnome-keyring-pam
    mesa-dri-drivers
    google-noto-sans-fonts

    # Бібліотеки оболонки, сама вона збирається окремо в Containerfile
    gjs
    gtk4
    gtk4-layer-shell
    json-glib
    NetworkManager-libnm
    wireplumber-libs
    adwaita-icon-theme

    # Екран блокування
    swaylock
    swayidle

    # Вхід у систему
    greetd
    tuigreet

    # Wi-Fi, Bluetooth, звук, яскравість, батарея
    NetworkManager-wifi
    bluez
    pipewire
    pipewire-pulseaudio
    wireplumber
    brightnessctl
    upower

    # Контейнери й застосунки
    podman
    podman-compose
    git-core
    flatpak
    nautilus

    # Прошивки. Слабкі залежності вимкнено, тому кожна вказана явно
    linux-firmware
    amd-gpu-firmware
    amd-ucode-firmware
    intel-gpu-firmware
    intel-audio-firmware
    cirrus-audio-firmware
    iwlwifi-dvm-firmware
    iwlwifi-mvm-firmware
    atheros-firmware
    brcmfmac-firmware
    mt7xxx-firmware
    realtek-firmware

    # З власних репозиторіїв
    google-chrome-stable
    claude-code
)

# Без слабких залежностей: інакше niri принесе waybar, fuzzel і swaylock
dnf5 install -y \
    --setopt=install_weak_deps=False \
    --enablerepo=google-chrome \
    --enablerepo=claude-code \
    "${PACKAGES[@]}"

# Пакет Chrome додає власне оновлення, а база доступна тільки для читання
rm -f /etc/cron.daily/google-chrome
sed -i 's/^enabled=1/enabled=0/' /etc/yum.repos.d/google-chrome.repo

# Без libGLESv2 Nautilus падає, тому його, як і оболонку, малює процесор
nautilus_files=(
    /usr/share/applications/org.gnome.Nautilus.desktop
    /usr/share/dbus-1/services/org.gnome.Nautilus.service
    /usr/share/dbus-1/services/org.freedesktop.FileManager1.service
)
sed -Ei 's#^Exec=(/usr/bin/)?nautilus #Exec=/usr/bin/env GDK_DISABLE=gl GSK_RENDERER=cairo /usr/bin/nautilus #' "${nautilus_files[@]}"
for file in "${nautilus_files[@]}"; do grep -q '^Exec=/usr/bin/env GDK_DISABLE=gl' "$file"; done

systemctl enable greetd.service bluetooth.service super-tap.service fluvia-apps.service
systemctl --global enable fluvia-shell.service fluvia-idle.service fluvia-agents-register.service podman.socket
chmod 0755 /usr/libexec/shell-request /usr/bin/project /usr/share/fluvia/agent/start
glib-compile-schemas /usr/share/glib-2.0/schemas
systemctl set-default graphical.target

# Оновлення запускає користувач: таймер бази сам перезавантажив би ноутбук
systemctl mask bootc-fetch-apply-updates.timer

# Програми беремо лише з Flathub, другий репозиторій дав би дублікати
systemctl disable flatpak-add-fedora-repos.service

# Залишки збірки
rm -rf /run/dnf /run/selinux-policy /var/lib/dnf

# Оновлення не чіпає /var, тому теки пакетів описуємо в tmpfiles.d
known=$(systemd-tmpfiles --cat-config | awk '$1 ~ /^[a-zA-Z]/ {print $2}')
find /var -mindepth 1 \( -path /var/cache -o -path /var/log -o -path /var/tmp \) -prune \
    -o -type d -printf 'd %p %#m %u %g - -\n' \
    -o -type l -printf 'L %p - - - - %l\n' |
    awk -v known="$known" 'BEGIN {split(known, k, "\n"); for (i in k) seen[k[i]]} !($2 in seen)' |
    sort >/usr/lib/tmpfiles.d/fluvia-var.conf

# Зупинити збірку, якщо немає головного
niri validate --config /etc/niri/config.kdl
test -x /opt/google/chrome/chrome
test -x /usr/libexec/lock-screen
test -x /usr/libexec/agents
test -f /etc/pam.d/astal-auth
test -s /usr/share/icons/ribbons/cursors/default
command -v claude tuigreet niri-session fluvia-shell git podman-compose
test -x /usr/bin/project
python3 -c "import yaml"
# Без цього модуля вікна оболонки не кріпляться до екрана, а запуск помилки не дає
test -e "$(sed -n 's/^LD_PRELOAD="\([^"]*\)".*/\1/p' /usr/bin/fluvia-shell)"
