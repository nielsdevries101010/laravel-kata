use laravel::prelude::*;

use crate::http::handlers::bench;

pub fn routes(route: &mut Router) {
    route.get("/bench/{workload}/{variant}", bench::show);
}
