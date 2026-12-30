# Notploy web frontends — website & docs, developer interface.
#
# Thin wrapper over pnpm and the per-app Docker Compose files:
#   - web/apps/website/docker-compose.yml  (service: website, port 3000)
#   - web/apps/docs/docker-compose.yml     (service: docs,    port 3002)
#
# Each Compose file has ONE service selected by `profiles: ["prod", "dev"]`,
# one image, and a build target driven by env — mirroring the root
# docker-compose.yml. `make` supplies the mode:
#   make docker-dev docs   # dev target, Vite hot reload + Compose Watch
#   make docker-up docs    # runner target, production nginx + built app
#
# Commands accept the app first (`make docs dev`) or the action first
# (`make docker-dev docs`):
#   make docs dev               # dev server in foreground (rebuild + --watch)
#   make website dev            # dev server in foreground (rebuild + --watch)
#   make docs up                # production image, detached
#   make website down           # stop the website container
#   make docs host-dev          # host pnpm dev server (hot reload, no Docker)
#
#   make help

SHELL := /bin/bash
.DEFAULT_GOAL := help

# --- Configuration ---------------------------------------------------------
# Absolute path to web/ so `make -f web/Makefile ...` also works from the
# repository root. Compose build contexts are relative to each compose file.
WEB_DIR := $(patsubst %/,%,$(dir $(abspath $(lastword $(MAKEFILE_LIST)))))
# Make does not read .env (Compose does); resolve the ports here so the same
# values drive Compose and the conflict check. Precedence: command line /
# environment, then the app's .env, then the default.
env-file-default = $(or $($(1)),$(shell sed -n 's/^[[:space:]]*$(1)[[:space:]]*=[[:space:]]*\([^#]*\).*/\1/p' $(2) 2>/dev/null | tail -n 1),$(3))
# Both modes of an app publish the same port; override with e.g.
#   make docker-dev docs DOCS_PORT=3005
#   make docker-up website WEBSITE_PORT=8080
WEBSITE_PORT := $(call env-file-default,WEBSITE_PORT,$(WEB_DIR)/apps/website/.env,3000)
DOCS_PORT := $(call env-file-default,DOCS_PORT,$(WEB_DIR)/apps/docs/.env,3002)

PNPM ?= pnpm
DOCKER_COMPOSE ?= docker compose

# --- Target selection ------------------------------------------------------
# Pick the app per invocation, in either order:
#   make docs up         # docs (compose)
#   make docker-up docs  # docs (compose)
#   make host-dev docs   # docs dev server on the host (hot reload)
#
# `web` and `website` both select the marketing site. The last built/started
# target is remembered so a bare `make docker-up` restarts it without rebuild.
TARGET_STATE := $(WEB_DIR)/.make-target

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

# Resolve target -> compose file / service / metadata / per-app env names.
ifeq ($(SELECTED_TARGET),docs)
APP_NAME := docs
COMPOSE_FILE := $(WEB_DIR)/apps/docs/docker-compose.yml
COMPOSE_FILE_DISPLAY := apps/docs/docker-compose.yml
COMPOSE := $(DOCKER_COMPOSE) -f $(COMPOSE_FILE)
SERVICE := docs
MODE_ENV := DOCS_MODE
TARGET_ENV := DOCS_BUILD_TARGET
RESTART_ENV := DOCS_RESTART_POLICY
SCRIPT := docs
PORT := $(DOCS_PORT)
OTHER_COMPOSE_FILE := $(WEB_DIR)/apps/website/docker-compose.yml
OTHER_SERVICE := website
OTHER_PORT := $(WEBSITE_PORT)
else
APP_NAME := website
COMPOSE_FILE := $(WEB_DIR)/apps/website/docker-compose.yml
COMPOSE_FILE_DISPLAY := apps/website/docker-compose.yml
COMPOSE := $(DOCKER_COMPOSE) -f $(COMPOSE_FILE)
SERVICE := website
MODE_ENV := WEBSITE_MODE
TARGET_ENV := WEBSITE_BUILD_TARGET
RESTART_ENV := WEBSITE_RESTART_POLICY
SCRIPT := website
PORT := $(WEBSITE_PORT)
OTHER_COMPOSE_FILE := $(WEB_DIR)/apps/docs/docker-compose.yml
OTHER_SERVICE := docs
OTHER_PORT := $(DOCS_PORT)
endif

# Env forwarded to compose so ports/args stay in sync with the Makefile.
COMPOSE_ENV := WEBSITE_PORT=$(WEBSITE_PORT) DOCS_PORT=$(DOCS_PORT)

# A Compose file cannot choose a build target from a profile: the mode is
# passed by `make`, just like NOTPLOY_BUILD_TARGET in the root Makefile.
# Dev disables Docker's restart policy so the only automatic recreate comes
# from Compose Watch reacting to a real file change.
DEV_ENV := NODE_ENV=development $(MODE_ENV)=development $(TARGET_ENV)=dev $(RESTART_ENV)=no
PROD_ENV := NODE_ENV=production $(MODE_ENV)=production $(TARGET_ENV)=runner $(RESTART_ENV)=unless-stopped

COMPOSE_DEV_PROFILES := --profile dev
COMPOSE_PROD_PROFILES := --profile prod
COMPOSE_BOTH_PROFILES := --profile prod --profile dev

# When both apps would bind the same host port, stop the other one first.
ifeq ($(WEBSITE_PORT),$(DOCS_PORT))
CONFLICTING_OTHER := 1
else
CONFLICTING_OTHER :=
endif

.PHONY: help dev docker-dev host-dev build host-build typecheck format lint \
        up down restart logs ps config \
        docker-build docker-build-dev docker-up docker-down docker-restart docker-logs docker-ps docker-config \
        docker-up-all docker-down-all up-all down-all \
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
	@echo "Target:    $(SELECTED_TARGET)$$(test -f $(TARGET_STATE) && echo ' (saved by the last run)'; true)  -> $(COMPOSE_FILE_DISPLAY) [$(SERVICE)]"
	@echo "Ports:     website=$(WEBSITE_PORT)  docs=$(DOCS_PORT)  (same in dev and prod)"
	@echo "Examples:  make docker-dev docs           # docs dev server (hot reload, --watch)"
	@echo "           make docker-dev docs DOCS_PORT=3005"
	@echo "           make docs dev                  # alias for docker-dev docs"
	@echo "           make docker-up docs            # docs production image (nginx)"
	@echo "           make docs up                   # alias for docker-up docs"
	@echo "           make website down              # stop website container"
	@echo "           make docs host-dev             # dev server on host (no Docker)"
	@echo "           make docker-up                 # restart last target in prod, no rebuild"
	@echo "           make docker-up-all             # start both in prod (requires distinct ports)"

# ---------------------------------------------------------------------------
# Compose shortcuts — `make <docs|website|web> <action>` or `make <action> <target>`
# ---------------------------------------------------------------------------
dev: ## Run the selected target's dev server in Docker (hot reload; add: docs | website)
ifneq ($(CONFLICTING_OTHER),)
	@# Both apps target the same host port: free it from the other app first.
	@$(DOCKER_COMPOSE) -f $(OTHER_COMPOSE_FILE) $(COMPOSE_BOTH_PROFILES) rm -sf $(OTHER_SERVICE) >/dev/null 2>&1 || true
endif
	@# Recreate the dev container every run so its Compose network endpoints stay fresh.
	@$(COMPOSE) $(COMPOSE_BOTH_PROFILES) rm -sf $(SERVICE) >/dev/null 2>&1 || true
	@printf '%s\n' '$(SELECTED_TARGET)' > $(TARGET_STATE)
	@echo "==> dev $(APP_NAME) ($(COMPOSE_FILE_DISPLAY)) on http://localhost:$(PORT) [hot reload, --watch]"
	$(COMPOSE_ENV) $(DEV_ENV) $(COMPOSE) $(COMPOSE_DEV_PROFILES) up --build --watch $(SERVICE)

docker-dev: dev ## Alias for dev

up: docker-up ## Build and start the selected target in production, detached

down: docker-down ## Stop and remove the selected target container

restart: docker-restart ## Restart the selected target

logs: docker-logs ## Follow logs for the selected target

ps: docker-ps ## Show status for the selected target

config: docker-config ## Validate and print resolved compose config

# With an explicit target, `build` means "build that target's prod image";
# without one it keeps the legacy host build of both frontends.
ifneq ($(GOAL_TARGET),)
build: docker-build
else
build: ## Build both frontends on the host (pnpm build)
	$(PNPM) build
endif

# ---------------------------------------------------------------------------
# Local development (host toolchain)
# ---------------------------------------------------------------------------
host-dev: ## Run the selected target on the host with hot reload (add: docs | website)
	$(PNPM) $(SCRIPT):dev

host-build: ## Build the selected target on the host (add: docs | website)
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
# Each app owns ONE compose file with one service and two profiles:
#   web/apps/website/docker-compose.yml
#   web/apps/docs/docker-compose.yml
#
# `docker-dev` uses `--profile dev` + build target `dev` (hot reload).
# `docker-up` uses `--profile prod` + build target `runner` (production).
# `docker-up <target>` builds a fresh prod image then starts it; a bare
# `docker-up` restarts the last target without rebuilding.
# ---------------------------------------------------------------------------
docker-build: ## Build the selected target production image (add: web | docs)
	@echo "==> building $(APP_NAME) (prod, $(COMPOSE_FILE_DISPLAY))"
	$(COMPOSE_ENV) $(PROD_ENV) $(COMPOSE) $(COMPOSE_PROD_PROFILES) build $(SERVICE)
	@printf '%s\n' '$(SELECTED_TARGET)' > $(TARGET_STATE)

docker-build-dev: ## Build the selected target dev image (add: web | docs)
	@echo "==> building $(APP_NAME) (dev, $(COMPOSE_FILE_DISPLAY))"
	$(COMPOSE_ENV) $(DEV_ENV) $(COMPOSE) $(COMPOSE_DEV_PROFILES) build $(SERVICE)
	@printf '%s\n' '$(SELECTED_TARGET)' > $(TARGET_STATE)

docker-up: ## Start selected target in production (add web|docs to build first; bare = restart last, no rebuild)
ifneq ($(CONFLICTING_OTHER),)
	@# Both apps target the same host port: free it from the other app first.
	@$(DOCKER_COMPOSE) -f $(OTHER_COMPOSE_FILE) $(COMPOSE_PROD_PROFILES) rm -sf $(OTHER_SERVICE) >/dev/null 2>&1 || true
endif
	@echo "==> starting $(APP_NAME) (prod) on http://localhost:$(PORT)"
	$(COMPOSE_ENV) $(PROD_ENV) $(COMPOSE) $(COMPOSE_PROD_PROFILES) up -d $(SERVICE)

# An explicit target flag means "fresh build"; a bare `docker-up` does not.
ifneq ($(GOAL_TARGET),)
docker-up: docker-build
endif

docker-down: ## Stop and remove the selected target container (either mode)
	$(COMPOSE_ENV) $(COMPOSE) $(COMPOSE_BOTH_PROFILES) down --remove-orphans

docker-restart: ## Restart the selected target
	$(COMPOSE_ENV) $(COMPOSE) $(COMPOSE_BOTH_PROFILES) restart $(SERVICE)

docker-logs: ## Follow logs for the selected target
	$(COMPOSE_ENV) $(COMPOSE) $(COMPOSE_BOTH_PROFILES) logs -f $(SERVICE)

docker-ps: ## Show status for the selected target
	$(COMPOSE_ENV) $(COMPOSE) $(COMPOSE_BOTH_PROFILES) ps -a

docker-config: ## Validate and print resolved compose config for the selected target
	$(COMPOSE_ENV) $(COMPOSE) $(COMPOSE_BOTH_PROFILES) config

up-all: docker-up-all ## Build and start both apps in production (requires distinct ports)

docker-up-all: ## Build and start both apps in production (requires distinct ports)
	@echo "==> starting website (prod) on http://localhost:$(WEBSITE_PORT) and docs (prod) on http://localhost:$(DOCS_PORT)"
	WEBSITE_PORT=$(WEBSITE_PORT) DOCS_PORT=$(DOCS_PORT) NODE_ENV=production WEBSITE_MODE=production WEBSITE_BUILD_TARGET=runner WEBSITE_RESTART_POLICY=unless-stopped \
		$(DOCKER_COMPOSE) -f $(WEB_DIR)/apps/website/docker-compose.yml $(COMPOSE_PROD_PROFILES) up -d --build website
	WEBSITE_PORT=$(WEBSITE_PORT) DOCS_PORT=$(DOCS_PORT) NODE_ENV=production DOCS_MODE=production DOCS_BUILD_TARGET=runner DOCS_RESTART_POLICY=unless-stopped \
		$(DOCKER_COMPOSE) -f $(WEB_DIR)/apps/docs/docker-compose.yml $(COMPOSE_PROD_PROFILES) up -d --build docs

down-all: docker-down-all ## Stop and remove both app containers

docker-down-all: ## Stop and remove both app containers
	-$(DOCKER_COMPOSE) -f $(WEB_DIR)/apps/website/docker-compose.yml $(COMPOSE_BOTH_PROFILES) down --remove-orphans
	-$(DOCKER_COMPOSE) -f $(WEB_DIR)/apps/docs/docker-compose.yml $(COMPOSE_BOTH_PROFILES) down --remove-orphans

# ---------------------------------------------------------------------------
# Cleanup
# ---------------------------------------------------------------------------
clean: ## Remove local build artifacts (.next/out) and the saved target
	rm -rf $(WEB_DIR)/apps/website/.next $(WEB_DIR)/apps/website/out $(WEB_DIR)/apps/docs/.next $(WEB_DIR)/apps/docs/out
	find $(WEB_DIR) -name '*.tsbuildinfo' -not -path '*/node_modules/*' -delete
	rm -f $(TARGET_STATE)
