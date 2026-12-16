// Package bench implements the cross-runtime benchmark contract, see
// bench/workloads.json and app/Http/Controllers/BenchController.php.
//
//	GET /api/bench/{workload}/{variant}?n={1..1000} -> {"output": ...}
package bench

import (
	"cmp"
	"errors"
	"net/http"
	"slices"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/numeric"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"kata/models"
)

type workload func(r *web.Request, n int) (any, error)

// workloads maps workload => variant => implementation.
var workloads = map[string]map[string]workload{
	"Bench.ping":            {"a": ping, "b": ping},
	"MySql.orVersusIn":      {"a": orVersusIn(orSQL), "b": orVersusIn(inSQL)},
	"Eloquent.eagerLoading": {"a": eagerLoadingA, "b": eagerLoadingB},
}

type input struct {
	N int `json:"n"`
}

func (in *input) Rules() validation.Rules {
	return validation.For(in, rule.Field(&in.N, rule.Required, rule.Min(1), rule.Max(1000)))
}

func Show(r *web.Request) *web.Response {
	run, ok := workloads[r.PathValue("workload")][r.PathValue("variant")]
	if !ok {
		return web.Abort(http.StatusNotFound)
	}

	in, err := r.Query[input]()
	if err != nil {
		// r.Query wraps its *web.InputError in a 400; the contract (and Laravel
		// PHP's validator) says 422, which the bare InputError renders as.
		if invalid, ok := errors.AsType[*web.InputError](err); ok {
			err = invalid
		}
		return web.Fail(err)
	}

	output, err := run(r, in.N)
	if err != nil {
		return web.Fail(err)
	}

	return web.JSON(map[string]any{"output": output})
}

func ping(*web.Request, int) (any, error) {
	return "pong", nil
}

// The SQL is what app/Challenges/{A,B}/MySql.php sends, including the
// SQL_NO_CACHE its select() helper inserts.
const orSQL = `SELECT SQL_NO_CACHE
E.target_currency_code AS ` + "`code`" + `,
AVG(E.rate) AS ` + "`rate`" + `
FROM exchange_rates E
WHERE
E.id <= ? AND
(
    E.target_currency_code = 'AED' OR
    E.target_currency_code = 'EUR' OR
    E.target_currency_code = 'GBP' OR
    E.target_currency_code = 'USD' OR
    E.target_currency_code = 'ZAR'
)
GROUP BY E.target_currency_code`

const inSQL = `SELECT SQL_NO_CACHE
E.target_currency_code AS ` + "`code`" + `,
AVG(E.rate) AS ` + "`rate`" + `
FROM exchange_rates E
WHERE
E.id <= ? AND
E.target_currency_code IN ('AED', 'EUR', 'GBP', 'USD', 'ZAR')
GROUP BY E.target_currency_code`

type rate struct {
	Code string          `json:"code"`
	Rate numeric.Decimal `json:"rate"` // encodes as a JSON string
}

func orVersusIn(sql string) workload {
	return func(r *web.Request, n int) (any, error) {
		rows, err := db.Select[rate](r, sql, n)
		if err != nil {
			return nil, err
		}

		// Normalise as BenchController does: 6 decimals (half away from zero,
		// exact decimal arithmetic), sorted by code.
		for i := range rows {
			rows[i].Rate = rows[i].Rate.Round(6)
		}
		slices.SortFunc(rows, func(a, b rate) int { return cmp.Compare(a.Code, b.Code) })

		return rows, nil
	}
}

// eagerLoadingA is the N+1: one count query per user. Laravel Go has no lazy
// loading, so the per-row query is explicit.
func eagerLoadingA(r *web.Request, n int) (any, error) {
	users, err := model.Query[models.User]().Where("id", "<=", n).Get(r)
	if err != nil {
		return nil, err
	}

	total := 0
	for i := range users {
		count, err := model.Related[models.Blog](&users[i], "blogs").Count(r)
		if err != nil {
			return nil, err
		}
		total += count
	}

	return total, nil
}

// eagerLoadingB loads every user's blogs with one extra query.
func eagerLoadingB(r *web.Request, n int) (any, error) {
	users, err := model.Query[models.User]().Where("id", "<=", n).With("blogs").Get(r)
	if err != nil {
		return nil, err
	}

	total := 0
	for _, user := range users {
		total += len(user.Blogs)
	}

	return total, nil
}
