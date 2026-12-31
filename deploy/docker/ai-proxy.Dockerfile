# docker build -f deploy/docker/ai-proxy.Dockerfile -t ghcr.io/abdelrahmangasser555/devspace-ai-proxy:0.1.0 .
FROM golang:1.22-bookworm AS build
WORKDIR /src
COPY apps/ai-proxy/go.mod apps/ai-proxy/go.sum ./
RUN go mod download
COPY apps/ai-proxy/ ./
RUN CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags="-s -w" -o /ai-proxy ./cmd/ai-proxy

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /ai-proxy /ai-proxy
USER nonroot
EXPOSE 8080
ENTRYPOINT ["/ai-proxy"]
