.PHONY: up down logs backend-install contracts-install frontend-install

up:
	docker compose up --build

down:
	docker compose down -v

logs:
	docker compose logs -f --tail=200

backend-install:
	cd backend && npm install

contracts-install:
	cd contracts && npm install

frontend-install:
	cd frontend && npm install
