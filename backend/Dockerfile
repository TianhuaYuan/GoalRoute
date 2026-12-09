# Runtime image: production-shaped application only (no dev/test extras).
# Build with: docker build --target runtime -t goalroute-backend:<sha> ./backend
FROM python:3.12-slim AS runtime

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN groupadd --system goalroute && useradd --system --gid goalroute goalroute

COPY pyproject.toml README.md ./
COPY app ./app
COPY alembic.ini ./
COPY alembic ./alembic

RUN pip install -e . \
    && chown -R goalroute:goalroute /app

USER goalroute

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

# Development / test image: keeps editable install with [dev] extra so the
# existing compose bind mount and in-container pytest workflow stay unchanged.
# This is the default target used by docker compose build.
FROM python:3.12-slim AS dev

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

COPY pyproject.toml README.md ./
COPY app ./app

# Editable install: dependencies land in site-packages, the [dev] extra
# provides pytest/httpx for in-container test runs.
RUN pip install -e ".[dev]"

COPY alembic.ini ./
COPY alembic ./alembic
COPY tests ./tests

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
