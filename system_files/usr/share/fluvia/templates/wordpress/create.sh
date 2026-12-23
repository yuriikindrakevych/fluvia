# Виконується один раз у контейнері web, коли створюється проєкт. Назву сайту й адміністратора WordPress спитає в браузері
set -e
curl -fsSL https://wordpress.org/latest.tar.gz | tar -xz --strip-components=1 -C /app
sed -e "s/database_name_here/app/; s/username_here/app/; s/password_here/app/; s/'localhost'/'db'/" wp-config-sample.php |
    grep -vE "(AUTH|LOGGED_IN|NONCE|SECURE_AUTH)_(KEY|SALT)'" |
    awk '/^\/\*\* The Database Collate/ && !done {while (("curl -fsSL https://api.wordpress.org/secret-key/1.1/salt/" | getline line) > 0) print line; done=1} {print}' >wp-config.php
php -l wp-config.php
