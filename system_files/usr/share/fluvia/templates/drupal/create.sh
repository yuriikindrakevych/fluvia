# Виконується один раз у контейнері web, коли створюється проєкт
set -e
# Drush, яким ставиться сайт, ще не має випуску для Drupal 12
composer create-project --no-interaction --prefer-dist "drupal/recommended-project:^11" /tmp/new
cp -a /tmp/new/. /app/
composer require --no-interaction drush/drush
# Перший запуск бази триває кілька секунд
until mariadb-admin ping --host=db --user=app --password=app --skip-ssl --silent; do sleep 1; done
# Вхід: admin / admin. Сайт відкривається лише на цьому комп'ютері
vendor/bin/drush site:install standard --yes --db-url=mysql://app:app@db/app \
    --account-name=admin --account-pass=admin --site-name="$COMPOSE_PROJECT_NAME"
