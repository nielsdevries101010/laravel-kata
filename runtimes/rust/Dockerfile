# Laravel Rust benchmark target, see docs/benchmark-plan.md and bench/compose.rust.yml

FROM rust:1.99.1-slim-bookworm AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY src ./src
# The cache mounts only speed up rebuilds; a clean build needs nothing from them.
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/app/target \
    cargo build --release --locked && cp target/release/kata-bench-rust /kata-bench-rust

# glibc and libgcc only, matching the bookworm build stage.
# API only: no public/, resources/views/ or storage/ beside the binary (logs go to stderr, cache is in memory).
FROM gcr.io/distroless/cc-debian12:nonroot
WORKDIR /app
COPY --from=build /kata-bench-rust /app/kata-bench-rust
EXPOSE 8000
ENTRYPOINT ["/app/kata-bench-rust"]
