# Notploy web frontends — website & docs, developer interface.
#
# Thin wrapper over pnpm and the per-app Docker Compose files:
#   - web/apps/website/docker-compose.yml  (service: website, port 3000)
#   - web/apps/docs/docker-compose.yml     (service: docs,    port 3001)
#
#   make help

SHELL := /bin/bash
.DEFAULT_GOAL := help

# --- Configuration ---------------------------------------------------------
# TAG is informational (images are tagged by the compose files). Ports can be
# remapped; defaults match each app's natural port.
#   make docker-up web  DOCS_PORT=3001 WEBSITE_PORT=3000
WEBSITE_PORT ?= 3000
DOCS_PORT ?= 3001

PNPM ?= pnpm
DOCKER_COMPOSE ?= docker compose

# --- Target selection ------------------------------------------------------
# Pick the app per invocation:
#   make docker-up web     # website (prod)
#   make docker-up docs    # docs (prod)
#   make docker-dev docs   # docs dev server on the host (hot reload)
#
# `web` and `website` both select the marketing site. The last built/started
# target is remembered so a bare `make docker-up` restarts it without rebuild.
TARGET_STATE := .make-target

GOAL_TARGET := $(firstword $(filter web website docs,$(MAKECMDGOALS)))

ifneq ($(GOAL_TARGET),)
SELECTED_TARGET := $(GOAL_TARGET)
else ifneq ($(wildcard $(TARGET_STATE)),)
SELECTED_TARGET := $(shell cat $(TARGET_STATE))
else
SELECTED_TARGET := web
endif

# Normalise alias.
ifeq ($(SELECTED_TARGET),website)
SELECTED_TARGET := web
endif

# Resolve target -> compose file / service / metadata.
ifeq ($(SELECTED_TARGET),docs)
APP_NAME := docs
COMPOSE_FILE := apps/docs/docker-compose.yml
COMPOSE := $(DOCKER_COMPOSE) -f $(COMPOSE_FILE)
SERVICE := docs
IMAGE := notploy-docs:local
SCRIPT := docs
PORT := $(DOCS_PORT)
OTHER_COMPOSE_FILE := apps/website/docker-compose.yml
OTHER_SERVICE := website
OTHER_PORT := $(WEBSITE_PORT)
else
APP_NAME := website
COMPOSE_FILE := apps/website/docker-compose.yml
COMPOSE := $(DOCKER_COMPOSE) -f $(COMPOSE_FILE)
SERVICE := website
IMAGE := notploy-website:local
SCRIPT := website
PORT := $(WEBSITE_PORT)
OTHER_COMPOSE_FILE := apps/docs/docker-compose.yml
OTHER_SERVICE := docs
OTHER_PORT := $(DOCS_PORT)
endif

# Env forwarded to compose so ports/args stay in sync with the Makefile.
COMPOSE_ENV := WEBSITE_PORT=$(WEBSITE_PORT) DOCS_PORT=$(DOCS_PORT)

# When both apps would bind the same host port, stop the other one first.
ifeq ($(WEBSITE_PORT),$(DOCS_PORT))
CONFLICTING_OTHER := 1
else
CONFLICTING_OTHER :=
endif

.PHONY: help dev build typecheck format lint \
        docker-build docker-up docker-down docker-restart docker-logs docker-ps docker-config \
        docker-up-all docker-down-all \
        web website docs \
        clean

# No-op goals that only carry the target flag (see GOAL_TARGET above).
web website docs:
	@:

# ---------------------------------------------------------------------------
# Help
# ---------------------------------------------------------------------------
help: ## Show this help
	@echo "Notploy web — available commands:"
	@echo ""
	@grep -hE '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2}'
	@echo ""
	@echo "Target:    $(SELECTED_TARGET)$$(test -f $(TARGET_STATE) && echo ' (saved by the last run)'; true)  -> $(COMPOSE_FILE) [$(SERVICE)]"
	@echo "Ports:     website=$(WEBSITE_PORT)  docs=$(DOCS_PORT)"
	@echo "Examples:  make docker-up web              # build + start website (http://localhost:$(WEBSITE_PORT))"
	@echo "           make docker-up docs             # build + start docs    (http://localhost:$(DOCS_PORT))"
	@echo "           make docker-up                  # restart last target, no rebuild"
	@echo "           make docker-down docs           # stop docs container"
	@echo "           make dev docs                   # docs dev server on host (hot reload)"
	@echo "           make docker-up-all              # start both (use distinct ports)"

# ---------------------------------------------------------------------------
# Local development (host toolchain)
# ---------------------------------------------------------------------------
dev: ## Run the selected target on the host with hot reload (add: web | docs)
	$(PNPM) $(SCRIPT):dev

build: ## Build the selected target on the host (add: web | docs)
	$(PNPM) $(SCRIPT):build

typecheck: ## Type-check both frontends (pnpm typecheck)
	$(PNPM) typecheck

lint: ## Lint the web workspace (pnpm lint)
	$(PNPM) lint

format: ## Format sources with Prettier (pnpm format)
	$(PNPM) format

# ---------------------------------------------------------------------------
# Docker — per-app compose files
#
# Each app owns its compose file:
#   web/apps/website/docker-compose.yml
#   web/apps/docs/docker-compose.yml
#
# `docker-up <target>` builds a fresh image then starts it.
# `docker-up` (no target flag) restarts the last target without rebuilding.
# ---------------------------------------------------------------------------
docker-build: ## Build the selected target image (add: web | docs)
	@echo "==> building $(APP_NAME) ($(COMPOSE_FILE))"
	$(COMPOSE_ENV) $(COMPOSE) build $(SERVICE)
	@printf '%s\n' '$(SELECTED_TARGET)' > $(TARGET_STATE)

docker-up: ## Start selected target (add web|docs to build first; bare = restart last, no rebuild)
ifneq ($(CONFLICTING_OTHER),)
	@# Both apps target the same host port: free it from the other app first.
	@$(DOCKER_COMPOSE) -f $(OTHER_COMPOSE_FILE) rm -sf $(OTHER_SERVICE) >/dev/null 2>&1 || true
endif
	@echo "==> starting $(APP_NAME) ($(SERVICE)) on http://localhost:$(PORT)"
	$(COMPOSE_ENV) $(COMPOSE) up -d $(SERVICE)

# An explicit target flag means "fresh build"; a bare `docker-up` does not.
ifneq ($(GOAL_TARGET),)
docker-up: docker-build
endif

docker-down: ## Stop and remove the selected target container
	$(COMPOSE_ENV) $(COMPOSE) down --remove-orphans

docker-restart: ## Restart the selected target
	$(COMPOSE_ENV) $(COMPOSE) restart $(SERVICE)

docker-logs: ## Follow logs for the selected target
	$(COMPOSE_ENV) $(COMPOSE) logs -f $(SERVICE)

docker-ps: ## Show status for the selected target
	$(COMPOSE_ENV) $(COMPOSE) ps -a

docker-config: ## Validate and print resolved compose config for the selected target
	$(COMPOSE_ENV) $(COMPOSE) config

docker-up-all: ## Build and start both apps (requires distinct ports)
	@echo "==> starting website on http://localhost:$(WEBSITE_PORT) and docs on http://localhost:$(DOCS_PORT)"
	$(COMPOSE_ENV) $(DOCKER_COMPOSE) -f apps/website/docker-compose.yml up -d --build website
	$(COMPOSE_ENV) $(DOCKER_COMPOSE) -f apps/docs/docker-compose.yml up -d --build docs

docker-down-all: ## Stop and remove both app containers
	-$(COMPOSE_ENV) $(DOCKER_COMPOSE) -f apps/website/docker-compose.yml down --remove-orphans
	-$(COMPOSE_ENV) $(DOCKER_COMPOSE) -f apps/docs/docker-compose.yml down --remove-orphans

# ---------------------------------------------------------------------------
# Cleanup
# ---------------------------------------------------------------------------
clean: ## Remove local build artifacts (.next/out) and the saved target
	rm -rf apps/website/.next apps/website/out apps/docs/.next apps/docs/out
	find . -name '*.tsbuildinfo' -not -path './node_modules/*' -delete
	rm -f $(TARGET_STATE)
