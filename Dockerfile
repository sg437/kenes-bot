# שרת לבוט: Node 20 + דפדפן Chromium (וואטסאפ ווב רץ בתוכו)
FROM node:20-slim

RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-noto-core ca-certificates git \
    && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production

# התלות בספריית וואטסאפ מגיעה מ-GitHub: להוריד ב-https ולא ב-ssh
RUN git config --global url."https://github.com/".insteadOf "ssh://git@github.com/"

WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY index.js ./
COPY public ./public

CMD ["node", "index.js"]
