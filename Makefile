# BugBoundaries Lab — Makefile (works with WSL or make on Windows)

.PHONY: up down restart logs ps build clean seed

up:
	docker compose up --build -d

down:
	docker compose down

restart: down up

logs:
	docker compose logs -f

ps:
	docker compose ps

build:
	docker compose build

clean:
	docker compose down -v
	docker system prune -f

seed:
	docker compose exec postgres psql -U bbadmin -d bugboundaries -f /docker-entrypoint-initdb.d/01-init.sql

db:
	docker compose exec postgres psql -U bbadmin -d bugboundaries

shell-identity:
	docker compose exec identity sh

shell-shop:
	docker compose exec shop-api sh
