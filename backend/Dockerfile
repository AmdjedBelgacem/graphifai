FROM python:3.12-slim AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential curl libpq-dev libomp-dev && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
# CPU build of torch (the default index would pull the multi-GB CUDA build).
RUN pip install --no-cache-dir --user --index-url https://download.pytorch.org/whl/cpu "torch>=2.5" "torchvision>=0.20" && \
    pip install --no-cache-dir --user -r requirements.txt

FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev curl libgomp1 && \
    rm -rf /var/lib/apt/lists/*

RUN addgroup --system --gid 1001 app && \
    adduser --system --uid 1001 --ingroup app --home /home/app app

WORKDIR /app
COPY --from=builder /root/.local /home/app/.local

# HOME / PYTHONUSERBASE: the packages are installed under /home/app/.local (a --system user's
# home would otherwise be /nonexistent and Python would not find them).
ENV HOME=/home/app \
    PYTHONUSERBASE=/home/app/.local \
    PATH=/home/app/.local/bin:$PATH \
    PYTHONPATH=/app \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PRETRAINED_DIR=/app/pretrained \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1

COPY . .

# Pretrained ResNet-18 (~45 MB) and DistilBERT (~260 MB), downloaded once at build time; the app
# never downloads at run time (models record the weights' sha256 and refuse different files).
RUN HF_HUB_OFFLINE=0 TRANSFORMERS_OFFLINE=0 python scripts/fetch_pretrained.py && \
    chown -R app:app /app/pretrained

USER app

HEALTHCHECK --interval=30s --timeout=10s --start-period=30s --retries=3 \
    CMD curl -f http://localhost:8000/health || exit 1

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "4"]
