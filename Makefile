# GoalRoute developer entrypoints (macOS / Linux / Docker).

.PHONY: help hooks clean facts secret-scan check up down migrate lint-be test-be test-fe build-fe

PYTHON ?= python3 -B
COMPOSE ?= docker compose

help:
	@echo "GoalRoute targets:"
	@echo "  make up           Start db + backend + migrate + frontend-app (:8080)"
	@echo "  make down         Stop Docker stack (preserves database volume)"
	@echo "  make migrate      Apply Alembic migrations to head"
	@echo "  make lint-be      Run ruff + mypy inside backend container"
	@echo "  make test-be      Run isolated PostgreSQL backend pytest suite"
	@echo "  make test-fe      Run frontend Vitest suite inside container"
	@echo "  make build-fe     Build frontend static bundle (VITE_DATA_SOURCE=api)"
	@echo "  make clean        Remove transient caches and build residue"
	@echo "  make check        Run secret scan + live repo facts"
	@echo "  make hooks        Enable lightweight pre-commit secret guard"

hooks:
	git config core.hooksPath .githooks
	@echo "Enabled lightweight pre-commit secret guard at .githooks/."

clean:
	@find . -name ".DS_Store" -not -path "./.git/*" -not -path "./frontend/node_modules/*" -delete
	@find . -name "__pycache__" -type d -not -path "./.git/*" -not -path "./frontend/node_modules/*" -exec rm -rf {} +
	@rm -rf .ruff_cache .impeccable backend/.mypy_cache backend/.pytest_cache backend/.ruff_cache backend/.deepeval backend/*.egg-info frontend/dist
	@rm -f /tmp/goalroute-review-pack.md /tmp/ego-browser-skill.md
	@echo "Cleaned transient caches and build residue."

facts:
	$(PYTHON) scripts/repo_facts.py

secret-scan:
	$(PYTHON) scripts/scan_secrets.py

check: secret-scan facts

up:
	$(COMPOSE) up -d db backend
	$(COMPOSE) exec -T backend alembic upgrade head
	$(COMPOSE) up -d frontend-app

down:
	$(COMPOSE) down

migrate:
	$(COMPOSE) exec -T backend alembic upgrade head
	$(COMPOSE) exec -T backend alembic current

lint-be:
	$(COMPOSE) exec -T backend ruff check .
	$(COMPOSE) exec -T backend mypy

test-be:
	$(COMPOSE) --profile test up --abort-on-container-exit --exit-code-from backend-test backend-test
	$(COMPOSE) --profile test rm -f -s -v db-test backend-test

test-fe:
	$(COMPOSE) --profile frontend run --rm frontend npm test

build-fe:
	$(COMPOSE) --profile frontend run --rm -e VITE_DATA_SOURCE=api frontend npm run build
