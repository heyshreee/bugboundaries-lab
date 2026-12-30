# BugBoundaries Lab — Makefile (works with WSL or make on Linux/macOS)
# Safety rule: destructive targets require explicit confirmation and never run
# silently from `down`.

.PHONY: up down restart status ps logs build validate test backup restore reset clean-data seed db shell-identity shell-shop

POSTGRES_DB ?= bugboundaries
POSTGRES_USER ?= bbadmin
BACKUP_FILE ?= backups/bb-$(shell date +%Y%m%d-%H%M%S).sql

up:
	docker compose up --build -d

# Stop services without deleting persistent volumes.
down:
	docker compose down

restart: down up

status: ps

ps:
	docker compose ps

logs:
	docker compose logs -f

build:
	docker compose build

validate:
	docker compose config -q
	@for f in $$(find . -name "server.js" -not -path "*/node_modules/*"); do node --check "$$f" || exit 1; done
	@echo "Configuration and JS syntax checks passed."

test:
	node --test tests/*.test.js
	@if [ -d oauth/node_modules ]; then (cd oauth && node --test redirect.test.js); else echo "SKIP: oauth/node_modules not installed"; fi
	@if [ -d payments/node_modules ]; then (cd payments && node --test ssrf.test.js); else echo "SKIP: payments/node_modules not installed"; fi

backup:
	@mkdir -p backups
	docker compose exec -T postgres pg_dump -U $(POSTGRES_USER) -d $(POSTGRES_DB) > "$(BACKUP_FILE)"
	@echo "Backup written to $(BACKUP_FILE)"

restore:
	@test -n "$(FILE)" || (echo "Usage: make restore FILE=backups/your-backup.sql" && exit 1)
	@test -f "$(FILE)" || (echo "Backup file not found: $(FILE)" && exit 1)
	@printf "Restore %s into %s? [y/N] " "$(FILE)" "$(POSTGRES_DB)"; read ans; [ "$$ans" = "y" ] || [ "$$ans" = "Y" ]
	docker compose exec -T postgres psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) < "$(FILE)"

# Destructive: resets lab database and uploads volume after explicit confirmation.
reset:
	@printf "WARNING: This will delete all database and storage volumes. Type RESET to continue: "; read ans; [ "$$ans" = "RESET" ] || (echo "Aborted." && exit 1)
	docker compose down -v

# Destructive: explicit alias for removing persistent volumes.
clean-data: reset

seed:
	docker compose exec postgres psql -U $(POSTGRES_USER) -d $(POSTGRES_DB) -f /docker-entrypoint-initdb.d/01-init.sql

db:
	docker compose exec postgres psql -U $(POSTGRES_USER) -d $(POSTGRES_DB)

shell-identity:
	docker compose exec identity sh

shell-shop:
	docker compose exec shop-api sh
