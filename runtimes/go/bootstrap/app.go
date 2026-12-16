package bootstrap

import (
	laravel "go.laravel.com"
	"go.laravel.com/config"
	"go.laravel.com/db"
	"go.laravel.com/db/mysql"
	"go.laravel.com/middleware"

	"kata/routes"
)

func Options() laravel.Options {
	return laravel.Options{
		Routes: laravel.Routes{
			API:    routes.API,
			Health: "/up",
		},
		Middleware: func(m *laravel.Middleware, _ *config.Config) {
			// In production only the APP_URL host is answered by default. The
			// benchmark reaches this container as localhost:8104 from the host
			// and by container name from the load generator, so trust any host.
			m.Replace(middleware.TrustHosts{Hosts: []string{"*"}})
		},
		Drivers: []db.Driver{mysql.Driver},
	}
}
