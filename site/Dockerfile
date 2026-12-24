# Робочий сервер родоводу для Fly.io (або будь-якого Docker-хостингу). Інструкція – DEPLOY.md.
# Справжніх даних в образі немає й бути не може: вони на окремому диску /data (поза образом і git).

# ── Збирання сайту ──
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Хто в центрі після відкриття (лише ID, напр. I4) – з [build.args] у fly.toml.
ARG VITE_FAMILY_FOCUS
RUN npm run build

# ── Сервер: лише зібраний сайт і серверні файли, без node_modules (залежностей сервер не має) ──
FROM node:24-slim
ENV NODE_ENV=production \
    RODOVID_DATA=/data \
    HOST=0.0.0.0 \
    PORT=8080
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/server.ts ./
COPY --from=build /app/src/server/family.ts /app/src/server/auth.ts ./src/server/
COPY --from=build /app/src/dateEdit.ts /app/src/photoEdit.ts /app/src/photo.ts /app/src/metrics.ts /app/src/privacy.ts ./src/
# Акаунти на сервері: fly ssh console, далі node scripts/user.ts add "Ім'я" --admin
COPY --from=build /app/scripts/user.ts ./scripts/
COPY docker-entrypoint.sh /usr/local/bin/
# Якщо файл прийшов з Windows із CRLF – прибираємо \r, інакше sh його не виконає.
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh
EXPOSE 8080
ENTRYPOINT ["sh", "/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.ts"]
