use std::process::ExitCode;

mod app;
mod http;
mod models;
mod routes;

// Same allocator as the laravel/rust starter.
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() -> ExitCode {
    app::configure().run()
}
