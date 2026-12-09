# Stage 1: 构建前端静态资源并输出至 /app/backend/app/static
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: 构建轻量化 FastAPI + Python 运行时镜像（含静态知识库与前端构建产物）
FROM python:3.12-slim
RUN pip install --no-cache-dir uv

ENV UV_PYTHON_DOWNLOADS=never \
    PORT=7860 \
    PYTHONUNBUFFERED=1

WORKDIR /app/backend
COPY backend/pyproject.toml backend/uv.lock backend/README.md ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend/app ./app
COPY backend/knowledge ./knowledge
COPY --from=frontend-builder /app/backend/app/static ./app/static

EXPOSE 7860
CMD ["sh", "-c", "uv run --frozen --no-dev --no-sync uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT:-7860} --proxy-headers"]
