# Laravel Go benchmark target. Build flags are the ones Laravel's own benchmark
# uses (laravel/laravel-framework-benchmarking-2026).
FROM golang:1.27.4 AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w" -o /out/app .

# API only: no public/ or storage/ beside the binary (logs go to stderr, cache is in memory).
FROM gcr.io/distroless/static-debian13:nonroot
WORKDIR /app
COPY --from=build /out/app /app/app
EXPOSE 8000
ENTRYPOINT ["/app/app"]
