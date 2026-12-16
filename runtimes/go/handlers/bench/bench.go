// Package bench implements the cross-runtime benchmark contract, see
// bench/workloads.json and app/Http/Controllers/BenchController.php.
//
//	GET /api/bench/{workload}/{variant}?n={1..1000} -> {"output": ...}
//
// Each workload ports the method of the same name in app/Challenges/A (variant
// a, naive) and app/Challenges/B (variant b, optimised).
package bench

import (
	"cmp"
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/db"
	"go.laravel.com/model"
	"go.laravel.com/numeric"
	"go.laravel.com/task"
	"go.laravel.com/validation"
	"go.laravel.com/validation/rule"
	"go.laravel.com/web"

	"kata/models"
)

type workload func(r *web.Request, n int) (any, error)

// workloads maps workload => variant => implementation.
var workloads = map[string]map[string]workload{
	"Bench.ping":                     {"a": ping, "b": ping},
	"MySql.orVersusIn":               {"a": orVersusIn(groupedSQL + orWhereSQL + groupBySQL), "b": orVersusIn(groupedSQL + inWhereSQL + groupBySQL)},
	"MySql.orVersusInAggregate":      {"a": orVersusInAggregate(aggregateSQL + orWhereSQL), "b": orVersusInAggregate(aggregateSQL + inWhereSQL)},
	"Eloquent.eagerLoading":          {"a": eagerLoadingA, "b": eagerLoadingB},
	"Eloquent.getCollectionAverage":  {"a": getCollectionAverageA, "b": getCollectionAverageB},
	"Eloquent.getCollectionCount":    {"a": getCollectionCountA, "b": getCollectionCountB},
	"Eloquent.getCollectionUnique":   {"a": getCollectionUniqueA, "b": getCollectionUniqueB},
	"Eloquent.getMaxVersusOrder":     {"a": getMaxVersusOrderA, "b": getMaxVersusOrderB},
	"Php.nativeSum":                  {"a": nativeSumA, "b": nativeSumB},
	"Sample.calculatePi":             {"a": calculatePiA, "b": calculatePiB},
	"Sample.memoryAllocation":        {"a": memoryAllocationA, "b": memoryAllocationB},
	"Concurrent.sequentialVsProcess": {"a": sequentialVsProcessA, "b": sequentialVsProcessB},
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

// Output rules: a decimal is a string with exactly six decimals, rounded half
// away from zero. numeric.Decimal encodes as a JSON string.

func six(d numeric.Decimal, err error) (any, error) {
	if err != nil {
		return nil, err
	}

	return d.Round(6), nil
}

// fixed formats a float that is already rounded to fewer than six decimals.
func fixed(f float64) string {
	return strconv.FormatFloat(f, 'f', 6, 64)
}

func ping(*web.Request, int) (any, error) {
	return "pong", nil
}

// MySql: the SQL is what app/Challenges/{A,B}/MySql.php sends, including the
// SQL_NO_CACHE its select helpers insert.

const (
	groupedSQL   = "SELECT SQL_NO_CACHE\nE.target_currency_code AS `code`,\nAVG(E.rate) AS `rate`\nFROM exchange_rates E\n"
	aggregateSQL = "SELECT SQL_NO_CACHE\nAVG(E.rate) AS `rate`\nFROM exchange_rates E\n"
	orWhereSQL   = `WHERE
E.id <= ? AND
(
    E.target_currency_code = 'AED' OR
    E.target_currency_code = 'EUR' OR
    E.target_currency_code = 'GBP' OR
    E.target_currency_code = 'USD' OR
    E.target_currency_code = 'ZAR'
)`
	inWhereSQL = `WHERE
E.id <= ? AND
E.target_currency_code IN ('AED', 'EUR', 'GBP', 'USD', 'ZAR')`
	groupBySQL = "\nGROUP BY E.target_currency_code"
)

type rate struct {
	Code string          `json:"code"`
	Rate numeric.Decimal `json:"rate"`
}

func orVersusIn(sql string) workload {
	return func(r *web.Request, n int) (any, error) {
		rows, err := db.Select[rate](r, sql, n)
		if err != nil {
			return nil, err
		}

		// Normalise as BenchController does: six decimals, sorted by code.
		for i := range rows {
			rows[i].Rate = rows[i].Rate.Round(6)
		}
		slices.SortFunc(rows, func(a, b rate) int { return cmp.Compare(a.Code, b.Code) })

		return rows, nil
	}
}

func orVersusInAggregate(sql string) workload {
	return func(r *web.Request, n int) (any, error) {
		return six(db.SelectOne[numeric.Decimal](r, sql, n))
	}
}

// Eloquent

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

// rates is the query the remaining Eloquent workloads start from.
func rates(n int) *model.Builder[models.ExchangeRate] {
	return model.Query[models.ExchangeRate]().Where("id", "<=", n)
}

// joinIDs is Collection::join('|').
func joinIDs(ids []int64) string {
	parts := make([]string, len(ids))
	for i, id := range ids {
		parts[i] = strconv.FormatInt(id, 10)
	}

	return strings.Join(parts, "|")
}

// Variant a hydrates the models and averages their ids in memory.
func getCollectionAverageA(r *web.Request, n int) (any, error) {
	rows, err := rates(n).Get(r)
	if err != nil {
		return nil, err
	}
	if len(rows) == 0 {
		return nil, errors.New("bench: no exchange rates to average")
	}

	var sum int64
	for _, row := range rows {
		sum += row.ID
	}

	return numeric.FromInt(sum).Div(numeric.FromInt(int64(len(rows))), 6), nil
}

func getCollectionAverageB(r *web.Request, n int) (any, error) {
	return six(rates(n).Avg[numeric.Decimal](r, "id"))
}

func getCollectionCountA(r *web.Request, n int) (any, error) {
	rows, err := rates(n).Get(r)

	return len(rows), err
}

func getCollectionCountB(r *web.Request, n int) (any, error) {
	return rates(n).Count(r)
}

// Variant a hydrates the models, plucks the ids and de-duplicates them in
// memory, keeping first occurrences in order as Collection::unique does.
func getCollectionUniqueA(r *web.Request, n int) (any, error) {
	rows, err := rates(n).Get(r)
	if err != nil {
		return nil, err
	}

	ids := make([]int64, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}

	seen := make(map[int64]bool, len(ids))
	var unique []int64
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			unique = append(unique, id)
		}
	}

	return joinIDs(unique), nil
}

// Variant b reads only the distinct ids, without hydrating models.
func getCollectionUniqueB(r *web.Request, n int) (any, error) {
	ids, err := rates(n).Distinct().Pluck[int64](r, "id")

	return joinIDs(ids), err
}

func getMaxVersusOrderA(r *web.Request, n int) (any, error) {
	top, err := rates(n).OrderByDesc("rate").First(r)

	return six(top.Rate, err)
}

func getMaxVersusOrderB(r *web.Request, n int) (any, error) {
	return six(rates(n).Max[numeric.Decimal](r, "rate"))
}

// Php

// nativeSumA materialises 0..limit, as range() does, then adds it up.
func nativeSumA(_ *web.Request, n int) (any, error) {
	numbers := make([]int, min(n, 1000)+1)
	for i := range numbers {
		numbers[i] = i
	}

	total := 0
	for _, number := range numbers {
		total += number
	}

	return total, nil
}

// nativeSumB stands in for array_sum(range(...)). Go has no built-in or
// standard-library sum, so the idiomatic form is a loop over the integer range
// with no slice at all.
func nativeSumB(_ *web.Request, n int) (any, error) {
	total := 0
	for number := range min(n, 1000) + 1 {
		total += number
	}

	return total, nil
}

// Sample

func calculatePiA(*web.Request, int) (any, error) {
	denominator, sum := 1.0, 0.0
	for i := range 100000 {
		if i%2 == 0 {
			sum += 4 / denominator
		} else {
			sum -= 4 / denominator
		}
		denominator += 2
	}

	return fixed(math.Round(sum*100) / 100), nil
}

func calculatePiB(*web.Request, int) (any, error) {
	return fixed(math.Round(math.Pi*100) / 100), nil
}

// reverse is strrev. Its input is all digits, so reversing bytes reverses
// characters.
func reverse(s string) string {
	b := []byte(s)
	slices.Reverse(b)

	return string(b)
}

func digest(parts []string) string {
	sum := md5.Sum([]byte(strings.Join(parts, "|")))

	return hex.EncodeToString(sum[:])
}

// memoryAllocationA builds three slices in three passes, growing each by append.
func memoryAllocationA(_ *web.Request, n int) (any, error) {
	var items []int
	for item := 1; item <= n; item++ {
		items = append(items, item)
	}

	var repeated []string
	for _, item := range items {
		repeated = append(repeated, strings.Repeat(strconv.Itoa(item), n/10+1))
	}

	var reversed []string
	for _, item := range repeated {
		reversed = append(reversed, reverse(item))
	}

	return digest(reversed), nil
}

// memoryAllocationB builds one preallocated slice in one pass.
func memoryAllocationB(_ *web.Request, n int) (any, error) {
	reversed := make([]string, n)
	for i := range reversed {
		reversed[i] = reverse(strings.Repeat(strconv.Itoa(i+1), n/10+1))
	}

	return digest(reversed), nil
}

// Concurrent: n tasks, task i waits 1 ms and yields n*i.

func sequentialVsProcessA(r *web.Request, n int) (any, error) {
	sum := 0
	for i := range n {
		if err := task.Sleep(r, time.Millisecond); err != nil {
			return nil, err
		}
		sum += n * i
	}

	return sum, nil
}

// sequentialVsProcessB runs all n tasks at once with the framework's task.Map.
func sequentialVsProcessB(r *web.Request, n int) (any, error) {
	tasks := make([]int, n)
	for i := range tasks {
		tasks[i] = i
	}

	results, err := task.Map(r, tasks, n, func(ctx context.Context, i int) (int, error) {
		return n * i, task.Sleep(ctx, time.Millisecond)
	})

	sum := 0
	for _, result := range results {
		sum += result
	}

	return sum, err
}
