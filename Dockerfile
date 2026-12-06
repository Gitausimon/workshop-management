FROM node:20-bullseye-slim AS build
WORKDIR /app
COPY package*.json .
COPY tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
RUN npm ci --workspace=@workshop/backend --workspace=@workshop/shared --workspace=@workshop/api-client --include-workspace-root=false && npm run build --workspace=@workshop/shared && npm run prisma:generate --workspace=@workshop/backend && npm run build --workspace=@workshop/backend

FROM node:20-bullseye-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/backend/package.json ./apps/backend/package.json
COPY --from=build /app/apps/backend/dist ./apps/backend/dist
COPY --from=build /app/apps/backend/prisma ./apps/backend/prisma
COPY --from=build /app/packages ./packages
EXPOSE 4000
CMD ["sh", "-c", "npm run prisma:deploy --workspace=@workshop/backend && exec node apps/backend/dist/index.js"]
