# Скрипти й файли збірки, які не потрапляють у фінальний образ
FROM scratch AS ctx
COPY build_files /
COPY system_files /system_files

# Оболонка: інструменти збірки лишаються в цьому шарі, в образ іде тільки /out
FROM quay.io/fedora/fedora:44 AS shell

RUN dnf5 install -y --setopt=install_weak_deps=False \
    git gcc meson ninja-build vala valadoc golang npm python3-fonttools python3-brotli python3-pillow gjs \
    gobject-introspection-devel gtk4-devel gtk4-layer-shell-devel json-glib-devel \
    NetworkManager-libnm-devel wireplumber-devel pipewire-devel pam-devel

COPY shell /shell
COPY docs/design/assets/geologica-*.woff2 docs/design/assets/ribbon-*.webp /shell/assets/
RUN bash /shell/build.sh

FROM quay.io/fedora/fedora-bootc:44

COPY --from=shell /out /

RUN --mount=type=bind,from=ctx,source=/,target=/ctx \
    --mount=type=cache,dst=/var/cache \
    --mount=type=cache,dst=/var/log \
    --mount=type=tmpfs,dst=/tmp \
    bash /ctx/build.sh

RUN bootc container lint
