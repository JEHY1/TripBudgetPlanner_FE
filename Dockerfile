# 정적 빌드 결과는 CPU와 무관하므로 빌드 단계는 러너의 플랫폼에서 돌린다(arm64 에뮬레이션 없음).
FROM --platform=$BUILDPLATFORM node:24.18.0-alpine@sha256:a0b9bf06e4e6193cf7a0f58816cc935ff8c2a908f81e6f1a95432d679c54fbfd AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# 공개 JS에 그대로 들어가는 값이다. 비밀을 넣지 않는다.
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN npm run build

# Caddyfile은 배포할 때 /etc/caddy/Caddyfile에 마운트한다(BE 저장소의 deploy/Caddyfile).
# 이 단계에 RUN을 넣으면 arm64 에뮬레이션(QEMU)이 필요해진다.
FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
COPY --from=build /app/dist /srv
