#!/bin/bash
# Перевірки без збірки всього образу. Виконуються в контейнері з compose.yaml
set -euo pipefail
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

echo "Скрипти"
while IFS= read -r file; do
    case $(head -n 1 "$file") in
    '#!/bin/bash'*) bash -n "$file" ;;
    '#!/usr/bin/python3'*) python3 -c 'import ast, sys; ast.parse(open(sys.argv[1]).read())' "$file" ;;
    esac
done < <(find build_files shell/*.sh system_files/usr/bin system_files/usr/libexec -type f)

echo "Оболонка"
for file in app.tsx lock.tsx agents-service.ts; do
    ags bundle "shell/src/$file" "$out/${file%.*}" --gtk 4
done

echo "Клавіша Super"
gcc -O2 -Wall -Wextra -Werror -D_FORTIFY_SOURCE=3 -D_GNU_SOURCE -o "$out/super-tap" shell/super-tap.c

echo "Усе гаразд"
