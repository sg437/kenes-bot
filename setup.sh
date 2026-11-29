#!/usr/bin/env bash
# התקנת בוט הכנס על שרת Debian (Google Cloud e2-micro)
# הרצה:  curl -fsSL https://raw.githubusercontent.com/sg437/kenes-bot/main/setup.sh -o setup.sh && sudo bash setup.sh
# אפשר להריץ שוב בכל עת כדי לעדכן את הבוט לגרסה האחרונה (ההגדרות נשמרות).
set -euo pipefail

REPO="https://github.com/sg437/kenes-bot.git"
APP_DIR="/opt/kenes-bot"
ENV_FILE="/opt/kenes-bot.env"

if [ "$(id -u)" -ne 0 ]; then echo "יש להריץ עם sudo"; exit 1; fi

echo "== 1/5 זיכרון גיבוי (swap) =="
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi
swapon --show

echo "== 2/5 Docker ו-git =="
# מתקינים רק מה שחסר (ואם המערכת באמצע עדכון אוטומטי – מחכים שיסתיים)
apt_wait() { for _ in $(seq 1 60); do fuser /var/lib/dpkg/lock-frontend /var/lib/apt/lists/lock >/dev/null 2>&1 || return 0; echo "ממתין לסיום עדכון מערכת…"; sleep 5; done; }
if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  apt_wait; apt-get update -qq; apt-get install -y -qq git curl ca-certificates psmisc >/dev/null
fi
if ! command -v docker >/dev/null 2>&1; then apt_wait; curl -fsSL https://get.docker.com | sh; fi
systemctl enable --now docker >/dev/null

echo "== 3/5 הגדרות =="
if [ ! -s "$ENV_FILE" ]; then
  read -r -p "מספרי הצוות המורשים (מופרדים בפסיק): " NUMBERS
  read -r -p "API_SECRET: " SECRET
  read -r -p "כתובת MongoDB (mongodb+srv://...): " MONGO
  umask 077
  printf 'ALLOWED_NUMBERS=%s\nAPI_SECRET=%s\nMONGODB_URI=%s\nPORT=3000\n' "$NUMBERS" "$SECRET" "$MONGO" > "$ENV_FILE"
  echo "ההגדרות נשמרו ב-$ENV_FILE"
else
  echo "משתמש בהגדרות הקיימות ($ENV_FILE). לשינוי: sudo nano $ENV_FILE ואז להריץ שוב."
fi

echo "== 4/5 בניית הבוט (כמה דקות) =="
if [ -d "$APP_DIR/.git" ]; then git -C "$APP_DIR" pull -q; else rm -rf "$APP_DIR"; git clone -q "$REPO" "$APP_DIR"; fi
docker build -q -t kenes-bot "$APP_DIR" >/dev/null
docker network inspect kenes >/dev/null 2>&1 || docker network create kenes >/dev/null
docker rm -f bot >/dev/null 2>&1 || true
# החיבור לוואטסאפ נשמר על דיסק השרת (volume) – שורד הפעלות מחדש בלי סריקה חוזרת
docker run -d --name bot --restart unless-stopped --network kenes --env-file "$ENV_FILE" \
  -e MONGODB_URI= -v wa_auth:/app/.wwebjs_auth kenes-bot >/dev/null

echo "== 5/5 כתובת מאובטחת (https) =="
IP=$(curl -fsS -H 'Metadata-Flavor: Google' \
  http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip)
HOST="${IP//./-}.sslip.io"
docker rm -f caddy >/dev/null 2>&1 || true
docker run -d --name caddy --restart unless-stopped --network kenes -p 80:80 -p 443:443 \
  -v caddy_data:/data caddy:2 caddy reverse-proxy --from "$HOST" --to bot:3000 >/dev/null

echo
echo "==================== מוכן ===================="
echo "כתובת הבוט:   https://$HOST"
echo "סריקת QR:     https://$HOST/qr?key=<API_SECRET>"
echo "יומן הבוט:    sudo docker logs -f bot"
echo "=============================================="
