SHELL := /bin/sh
.DEFAULT_GOAL := help

PNPM ?= pnpm
COMPOSE ?= docker compose
COMPOSE_FILE ?= packages/bot/docker-compose.yml
ENV_FILE ?= packages/bot/.env
REPO_ROOT := ../..

.PHONY: help setup install start dev test typecheck lint deploy-commands \
        docker-build docker-up docker-dev docker-down docker-restart \
        docker-logs docker-ps docker-config

help:
	@printf '%s\n' \
		'Notploy Discord application (run with make -C packages/bot <target>):' \
		'  setup            Copy .env.example to .env if missing' \
		'  install          Install this package and its workspace dependencies' \
		'  start            Start the application locally' \
		'  dev              Start locally with watch mode' \
		'  test             Run the test suite' \
		'  typecheck        Syntax-check the entrypoints and command builders' \
		'  lint             Run Biome on this package' \
		'  deploy-commands  Synchronise this application''s slash commands' \
		'  docker-build     Build the standalone image' \
		'  docker-up        Build and start the application in the background' \
		'  docker-dev       Start with Compose Watch' \
		'  docker-down      Stop the application (keeps its data volume)' \
		'  docker-restart   Restart the container' \
		'  docker-logs      Follow the logs' \
		'  docker-ps        Show container status' \
		'  docker-config    Validate the Compose configuration'

setup:
	@if [ -f "$(ENV_FILE)" ]; then \
		echo "$(ENV_FILE) already exists; leaving it unchanged."; \
	else \
		cp .env.example "$(ENV_FILE)"; \
		echo "Created $(ENV_FILE); fill in DISCORD_NOTPLOY_TOKEN and DISCORD_NOTPLOY_CLIENT_ID."; \
	fi

install:
	cd $(REPO_ROOT) && $(PNPM) --filter '@notploy/bot...' install

start:
	$(PNPM) start

dev:
	$(PNPM) dev

test:
	$(PNPM) test

typecheck:
	$(PNPM) typecheck

lint:
	$(PNPM) lint

deploy-commands:
	$(PNPM) deploy:commands

docker-build:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" build

docker-up:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" up -d --build

docker-dev:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" up --build --watch

docker-down:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" down --remove-orphans

docker-restart:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" restart

docker-logs:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" logs -f

docker-ps:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" ps -a

docker-config:
	cd $(REPO_ROOT) && $(COMPOSE) --env-file "packages/bot/.env" -f "$(COMPOSE_FILE)" config --quiet
