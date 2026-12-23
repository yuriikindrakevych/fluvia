# Виконується один раз у контейнері web, коли створюється проєкт
set -e
composer create-project --no-interaction --prefer-dist --no-scripts laravel/laravel /tmp/new
cp -a /tmp/new/. /app/
cp -n .env.example .env
sed -i -E "s/^#? ?DB_CONNECTION=.*/DB_CONNECTION=mariadb/; s/^#? ?DB_HOST=.*/DB_HOST=db/; s/^#? ?DB_(DATABASE|USERNAME|PASSWORD)=.*/DB_\1=app/; s#^APP_URL=.*#APP_URL=http://$COMPOSE_PROJECT_NAME.localhost#" .env
composer run-script post-autoload-dump
php artisan key:generate
# Перший запуск бази триває кілька секунд
until mariadb-admin ping --host=db --user=app --password=app --skip-ssl --silent; do sleep 1; done
php artisan migrate --force
npm install --ignore-scripts
npm run build
