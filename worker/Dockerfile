# Background processor for BMH Ward Intelligence (extraction, OCR, WhatsApp parsing)
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-swa \
      libreoffice-writer-nogui libreoffice-calc-nogui fonts-dejavu-core ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm install --no-save tsx
COPY worker ./worker
USER node
ENV NODE_ENV=production
CMD ["npx", "tsx", "worker/index.ts"]
