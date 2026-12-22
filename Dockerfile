# One Dockerfile for every app in the workspace, built from the root because an app needs the workspace
# (the lockfile, packages/trita-js). APP is the folder in apps/ and the name of its package:
#
#   docker build --build-arg APP=docs --target prod -t trita-js-docs .
#
# The compose.yaml in the root does this for each app. What must not be in the context is in .dockerignore.

# base: the toolchain. Locally the dev services in compose.yaml run on this.
# The node version is only here; the pnpm version only in packageManager.
FROM node:26-alpine AS base
WORKDIR /app
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"

# builder: the production build of APP, and then a separate folder with only the app and its runtime
# dependencies.
FROM base AS builder
ARG APP
RUN test -n "$APP" || (echo "Pass the app: --build-arg APP=docs" && exit 1)
# First only what the install needs: as long as that does not change, this layer comes from the cache.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/${APP}/package.json apps/${APP}/
COPY packages/trita-js/package.json packages/trita-js/
RUN pnpm install --frozen-lockfile --filter "${APP}..."
# The shared TypeScript settings: the tsconfig of the app and of Trita.js extend it (extends). Without it,
# Vite transforms the code with different settings than in dev.
COPY tsconfig.base.json ./
COPY apps/${APP} apps/${APP}
COPY packages/trita-js packages/trita-js
RUN pnpm --filter "${APP}" build
# pnpm deploy: the app with its production dependencies (including Trita.js) in /out, without symlinks to the
# workspace. dist is in .gitignore and therefore does not come along by itself.
RUN pnpm --filter "${APP}" deploy --prod --legacy /out \
 && cp -r "apps/${APP}/dist" /out/dist

# prod: what runs live. On base, so that the node version is in one place.
FROM base AS prod
ENV NODE_ENV=production
ENV PORT=3000
WORKDIR /app
COPY --from=builder --chown=node:node /out ./
USER node
EXPOSE 3000
CMD ["node", "dist/rsc/server.js"]
