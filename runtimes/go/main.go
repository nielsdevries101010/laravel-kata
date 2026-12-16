package main

import (
	laravel "go.laravel.com"

	"kata/bootstrap"
)

func main() {
	laravel.Run(bootstrap.Options())
}
