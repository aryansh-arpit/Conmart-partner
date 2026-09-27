.PHONY: dev test simulate

dev:
	uvicorn app.main:app --host 0.0.0.0 --port 43123 --reload

test:
	pytest -q

simulate:
	python scripts/simulate_order.py
