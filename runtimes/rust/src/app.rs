use laravel::Application;
use laravel::foundation::ApplicationBuilder;

use crate::routes;

pub fn configure() -> ApplicationBuilder {
    Application::configure()
        .with_routing(|routing, _| {
            routing.api(routes::api::routes).health("/up");
        })
        .with_middleware(|middleware, _| {
            // In production only the APP_URL host is answered; the load generator may also
            // reach the container by its service or container name on the Docker network.
            middleware.trust_hosts(["localhost", "127.0.0.1", "rust", "kata-bench-rust", "host.docker.internal"]);
        })
}
