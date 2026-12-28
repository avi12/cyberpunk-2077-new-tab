FROM node:24-alpine
WORKDIR /app
COPY main.ts static-server.ts downloads.ts download-counter.ts ./
ENV PORT=8080
EXPOSE 8080
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "main.ts"]
