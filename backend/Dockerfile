FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VOLATILITYIQ_DATA_DIR=/data

WORKDIR /app
COPY backend/requirements-dbt.lock /app/backend/requirements-dbt.lock
RUN python -m pip install --no-cache-dir -r /app/backend/requirements-dbt.lock
COPY backend/pyproject.toml /app/backend/pyproject.toml
COPY backend/src /app/backend/src
RUN python -m pip install --no-cache-dir --no-deps /app/backend

CMD ["python", "-m", "uvicorn", "volatilityiq.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
