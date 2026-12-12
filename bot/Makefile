SHELL := /bin/sh
.DEFAULT_GOAL := help

PNPM ?= pnpm
COMPOSE ?= docker compose
COMPOSE_FILE ?= docker-compose.yml
ENV_FILE ?= .env

.PHONY: help setup install start dev test typecheck deploy-commands \
        docker-build docker-up docker-dev docker-down docker-restart \
        docker-logs docker-ps docker-config

help:
	@printf '%s\n' \
		'Bot commands (run with make -C bot <target>, or from bot/):' \
		'  setup            Copy .env.example to .env if missing' \
		'  install          Install this bot and its workspace dependencies' \
		'  start            Start the bot locally' \
		'  dev              Start locally with watch mode' \
		'  test             Run bot tests' \
		'  typecheck        Check the bot entrypoint syntax' \
		'  deploy-commands  Deploy Discord slash commands' \
		'  docker-build     Build the standalone bot image' \
		'  docker-up        Build and start the bot in the background' \
		'  docker-dev       Build and start with Compose Watch' \
		'  docker-down      Stop the bot (keep its data volume)' \
		'  docker-restart   Restart the bot container' \
		'  docker-logs      Follow bot logs' \
		'  docker-ps        Show bot container status' \
		'  docker-config    Validate Compose configuration'

setup:
	@if [ -f "$(ENV_FILE)" ]; then \
		echo "$(ENV_FILE) already exists; leaving it unchanged."; \
	else \
		cp .env.example "$(ENV_FILE)"; \
		echo "Created $(ENV_FILE); fill in DISCORD_TOKEN and DISCORD_APPLICATION_ID."; \
	fi

install:
	cd .. && $(PNPM) --filter '@notploy/console...' install --frozen-lockfile

start:
	$(PNPM) start

dev:
	$(PNPM) dev

test:
	$(PNPM) exec node --disable-warning=ExperimentalWarning --test

typecheck:
	$(PNPM) typecheck

deploy-commands:
	$(PNPM) deploy:commands

docker-build:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" build

docker-up:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" up -d --build

docker-dev:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" up --build --watch

docker-down:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" down --remove-orphans

docker-restart:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" restart

docker-logs:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" logs -f

docker-ps:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" ps -a

docker-config:
	$(COMPOSE) --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" config --quiet
