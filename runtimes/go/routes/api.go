package routes

import (
	"go.laravel.com/config"
	"go.laravel.com/routing"

	"kata/handlers/bench"
)

func API(route *routing.Router, _ *config.Config) {
	route.Get("/bench/{workload}/{variant}", bench.Show)
}
