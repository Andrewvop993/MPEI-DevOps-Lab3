# Массовое изменение цен событий

Лабораторная работа 3, вариант 11. На странице можно выбрать события в Москве, задать операцию над ценой (сумма или процент, повышение или понижение), увидеть предпросмотр «было → станет» и применить изменения. Данные и API - из [выданного бэкенда](https://github.com/nelkor/moscow-events), [Swagger](https://nelkor.github.io/moscow-events/).

## Запуск
Для запуска необходимы Git и Docker с Compose и Buildx. Для первого запуска необходимо подключчение к интернету для скачивания образов и зависимостей. На Windows можно использовать Docker Desktop в режиме Linux-контейнеров.

```sh
git clone https://github.com/Andrewvop993/MPEI-DevOps-Lab3
cd MPEI-DevOps-Lab3
docker compose up -d
```

Откройте [localhost:8082](http://localhost:8082) на компьютере с Docker или `http://IP_СЕРВЕРА:8082` с другого устройства в той же сети. Compose собирает PostgreSQL с PostGIS и скачивает готовый образ API `ghcr.io/nelkor/moscow-events`. При первом запуске API добавляет в пустую базу примеры событий.

Образ API опубликован для `linux/amd64`. На Mac с Apple Silicon Docker Desktop запускает его через эмуляцию. Для запуска на Ubuntu ARM64 также нужна поддержка эмуляции amd64.

По умолчанию файл `.env` не нужен. Если порт 8082 занят, создайте рядом с `compose.yml` файл `.env` со строкой `HTTP_PORT=8083`, повторите `docker compose up -d` и откройте порт 8083.

## Остановка и проверка

`docker compose stop` останавливает проект, `docker compose up -d` запускает его снова. Данные PostgreSQL хранятся в томе `postgres_data`. Состояние контейнеров показывает `docker compose ps -a`, причину ошибки запуска можно посмотреть через `docker compose logs --tail=50 db backend`.