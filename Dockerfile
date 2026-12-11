FROM node:24-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY dist ./dist
USER node
ENV NODE_ENV=production
CMD ["node", "dist/api.js"]
