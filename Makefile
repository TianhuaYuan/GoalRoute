# GoalRoute cross-platform developer entrypoints (macOS / Linux / WSL / Docker).
# Windows PowerShell equivalents live in scripts/windows/*.ps1.

.PHONY: help hooks clean facts harness memory-check secret-scan new-task review-pack up down migrate test-be lint-be test-fe build-fe check

PYTHON ?= python3 -B
COMPOSE ?= docker compose

help:
	@echo "GoalRoute targets:"
	@echo "  make hooks        Enable repo-managed .githooks (pre-commit + commit-msg)"
	@echo "  make clean        Remove transient residue (.DS_Store, __pycache__, frontend/dist, /tmp packs)"
	@echo "  make facts        Print live repository facts (Git, Alembic, routes, tests)"
	@echo "  make harness      Run all 9 mechanical governance & SOP hygiene gates"
	@echo "  make memory-check Run read-only project memory & plan board health check"
	@echo "  make secret-scan  Run plaintext secret scan on tracked files"
	@echo "  make new-task SLUG=<name>  Create branch-local docs/active/<name>.md from template"
	@echo "  make review-pack  Generate Mode 3 clean-context red-team review bundle (/tmp/goalroute-review-pack.md)"
	@echo "  make up           Start core Docker stack (db + backend + frontend-app) and migrate"
	@echo "  make down         Stop Docker stack (preserves database volume)"
	@echo "  make migrate      Apply Alembic migrations to head"
	@echo "  make lint-be      Run ruff + mypy inside backend container"
	@echo "  make test-be      Run isolated PostgreSQL backend test suite via compose test profile"
	@echo "  make test-fe      Run frontend Vitest suite inside frontend container"
	@echo "  make build-fe     Run frontend tsc -b && vite build (VITE_DATA_SOURCE=api)"
	@echo "  make check        Run local host checks (harness + secret-scan + facts)"

hooks:
	git config core.hooksPath .githooks
	@echo "Enabled git hooks at .githooks/ (pre-commit + commit-msg)."

clean:
	@find . -name ".DS_Store" -not -path "./.git/*" -not -path "./frontend/node_modules/*" -delete
	@find . -name "__pycache__" -type d -not -path "./.git/*" -not -path "./frontend/node_modules/*" -exec rm -rf {} +
	@rm -rf frontend/dist
	@rm -f /tmp/goalroute-review-pack.md /tmp/ego-browser-skill.md
	@echo "Cleaned transient workspace residue (.DS_Store, __pycache__, frontend/dist, temp packs)."

new-task:
	@test -n "$(SLUG)" || (echo "Usage: make new-task SLUG=<short-slug>" >&2; exit 2)
	@test ! -e "docs/active/$(SLUG).md" || (echo "docs/active/$(SLUG).md already exists" >&2; exit 1)
	cp "docs/active/任务单模板.md" "docs/active/$(SLUG).md"
	@echo "Created docs/active/$(SLUG).md (remember to delete it in the merge PR)."

review-pack:
	$(PYTHON) scripts/review_pack.py $(if $(BASE),--base $(BASE),)

facts:
	$(PYTHON) scripts/repo_facts.py

harness:
	$(PYTHON) scripts/harness_check.py

memory-check:
	$(PYTHON) scripts/memory_check.py

secret-scan:
	$(PYTHON) scripts/scan_secrets.py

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

check: harness memory-check secret-scan facts
