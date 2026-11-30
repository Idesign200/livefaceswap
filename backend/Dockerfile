FROM nvcr.io/nvidia/pytorch:24.10-py3

USER root

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg git \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt /app/backend/requirements.txt
RUN python -m pip install --no-cache-dir -r /app/backend/requirements.txt \
    && git clone --depth 1 https://github.com/Wan-Video/Wan2.2.git /opt/Wan2.2 \
    && python -m pip install --no-cache-dir -r /opt/Wan2.2/requirements.txt

COPY backend /app/backend

ENV FACESTUDIO_DATA_DIR=/data
ENV WAN_REPO_DIR=/opt/Wan2.2
ENV WAN_PYTHON=/usr/local/bin/python
ENV PYTHONUNBUFFERED=1

VOLUME ["/data"]
EXPOSE 8000

CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
