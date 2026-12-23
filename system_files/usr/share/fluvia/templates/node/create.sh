# Виконується один раз у контейнері web, коли створюється проєкт
set -e
cat >package.json <<X
{
    "name": "$COMPOSE_PROJECT_NAME",
    "private": true,
    "type": "module",
    "scripts": {
        "dev": "node --watch server.js",
        "test": "node --test"
    }
}
X
cat >server.js <<'X'
import { createServer } from "node:http"

createServer((request, response) => {
    response.setHeader("Content-Type", "text/html; charset=utf-8")
    response.end("<h1>Працює</h1>")
}).listen(process.env.PORT)
X
printf 'node_modules/\n' >.gitignore
