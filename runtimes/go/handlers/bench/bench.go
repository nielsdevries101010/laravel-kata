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
	"iter"
	"math"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"go.laravel.com/date"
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
	"Eloquent.selectColumns":         {"a": selectColumnsA, "b": selectColumnsB},
	"Eloquent.chunkVersusChunkById":  {"a": chunkVersusChunkByIDA, "b": chunkVersusChunkByIDB},
	"Eloquent.findVersusFindMany":    {"a": findVersusFindManyA, "b": findVersusFindManyB},
	"Eloquent.groupByVersusLoop":     {"a": groupByVersusLoopA, "b": groupByVersusLoopB},
	"Eloquent.modelsVersusToBase":    {"a": modelsVersusToBaseA, "b": modelsVersusToBaseB},
	"Php.nativeSum":                  {"a": nativeSumA, "b": nativeSumB},
	"Php.inArrayVersusIsset":         {"a": inArrayVersusIssetA, "b": inArrayVersusIssetB},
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

// selectColumns sums the author ids of the first n*10 blogs. Variant a hydrates
// whole models, description included.
func selectColumnsA(r *web.Request, n int) (any, error) {
	blogs, err := model.Query[models.Blog]().Where("id", "<=", n*10).Get(r)

	var total int64
	for _, blog := range blogs {
		total += blog.UserID
	}

	return total, err
}

type blogAuthor struct {
	ID     int64
	UserID int64
}

// Variant b reads the two columns it uses. Model queries always select every
// column, so this is a db.Table query scanned into a struct of its own.
func selectColumnsB(r *web.Request, n int) (any, error) {
	blogs, err := db.Table("blogs").Select("id", "user_id").Where("id", "<=", n*10).Get[blogAuthor](r)

	var total int64
	for _, blog := range blogs {
		total += blog.UserID
	}

	return total, err
}

// chunkVersusChunkById walks the first n*10 blogs in pages of 100 and sums
// their ids. Variant a pages with limit and offset.
func chunkVersusChunkByIDA(r *web.Request, n int) (any, error) {
	return sumBlogIDs(model.Query[models.Blog]().Where("id", "<=", n*10).OrderBy("id").Chunk(r, 100))
}

// Variant b starts each page after the last id of the one before.
func chunkVersusChunkByIDB(r *web.Request, n int) (any, error) {
	return sumBlogIDs(model.Query[models.Blog]().Where("id", "<=", n*10).ChunkByID(r, 100))
}

func sumBlogIDs(pages iter.Seq2[[]models.Blog, error]) (any, error) {
	var total int64
	for blogs, err := range pages {
		if err != nil {
			return nil, err
		}
		for _, blog := range blogs {
			total += blog.ID
		}
	}

	return total, nil
}

// spreadIDs is getSpreadIds: n distinct ids between 1 and 1000, out of order.
func spreadIDs(n int) []int64 {
	ids := make([]int64, n)
	for i := range ids {
		ids[i] = int64(i*37%1000 + 1)
	}

	return ids
}

// findVersusFindManyA looks each exchange rate up with its own query.
func findVersusFindManyA(r *web.Request, n int) (any, error) {
	var total int64
	for _, id := range spreadIDs(n) {
		rate, err := model.Find[models.ExchangeRate](r, id)
		if err != nil {
			return nil, err
		}
		total += rate.TargetCurrencyID
	}

	return total, nil
}

// findVersusFindManyB reads them all with one query.
func findVersusFindManyB(r *web.Request, n int) (any, error) {
	found, err := model.Query[models.ExchangeRate]().FindMany(r, spreadIDs(n))

	var total int64
	for _, rate := range found {
		total += rate.TargetCurrencyID
	}

	return total, err
}

type rateSummary struct {
	Code  string          `json:"code"`
	Count int             `json:"count"`
	Min   numeric.Decimal `json:"min"`
	Max   numeric.Decimal `json:"max"`
}

// groupByVersusLoopA asks for the currencies, then for each currency's count,
// lowest and highest rate with a query apiece.
func groupByVersusLoopA(r *web.Request, n int) (any, error) {
	codes, err := rates(n).Distinct().OrderBy("target_currency_code").Pluck[string](r, "target_currency_code")
	if err != nil {
		return nil, err
	}

	rows := make([]rateSummary, 0, len(codes))
	for _, code := range codes {
		perCode := rates(n).WhereEq("target_currency_code", code)

		count, err := perCode.Count(r)
		if err != nil {
			return nil, err
		}
		lowest, err := perCode.Min[numeric.Decimal](r, "rate")
		if err != nil {
			return nil, err
		}
		highest, err := perCode.Max[numeric.Decimal](r, "rate")
		if err != nil {
			return nil, err
		}

		rows = append(rows, rateSummary{Code: code, Count: count, Min: lowest.Round(6), Max: highest.Round(6)})
	}

	return rows, nil
}

// groupByVersusLoopB is one grouped query.
func groupByVersusLoopB(r *web.Request, n int) (any, error) {
	rows, err := db.Table("exchange_rates").
		Select("target_currency_code as code").
		SelectRaw("count(*) as `count`").
		SelectRaw("min(rate) as `min`").
		SelectRaw("max(rate) as `max`").
		Where("id", "<=", n).
		GroupBy("target_currency_code").
		OrderBy("target_currency_code").
		Get[rateSummary](r)

	for i := range rows {
		rows[i].Min = rows[i].Min.Round(6)
		rows[i].Max = rows[i].Max.Round(6)
	}

	return rows, err
}

type rateRow struct {
	ID   int64           `json:"id"`
	Code string          `json:"code"`
	Date date.Date       `json:"date"`
	Rate numeric.Decimal `json:"rate"`
}

// modelsVersusToBaseA hydrates models and picks four fields from each.
func modelsVersusToBaseA(r *web.Request, n int) (any, error) {
	found, err := rates(n).OrderBy("id").Get(r)

	rows := make([]rateRow, len(found))
	for i, rate := range found {
		rows[i] = rateRow{ID: rate.ID, Code: rate.TargetCurrencyCode, Date: rate.Date, Rate: rate.Rate.Round(6)}
	}

	return rows, err
}

// modelsVersusToBaseB reads the four columns straight into the response rows.
func modelsVersusToBaseB(r *web.Request, n int) (any, error) {
	rows, err := db.Table("exchange_rates").
		Select("id", "target_currency_code as code", "date", "rate").
		Where("id", "<=", n).
		OrderBy("id").
		Get[rateRow](r)

	for i := range rows {
		rows[i].Rate = rows[i].Rate.Round(6)
	}

	return rows, err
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

// codes is getCodes: sku-0, sku-{step}, sku-{2*step}, ...
func codes(n, step int) []string {
	list := make([]string, n)
	for i := range list {
		list[i] = "sku-" + strconv.Itoa(i*step)
	}

	return list
}

// inArrayVersusIssetA scans the allowed list for every code.
func inArrayVersusIssetA(_ *web.Request, n int) (any, error) {
	allowed := codes(n, 3)

	count := 0
	for _, code := range codes(n, 2) {
		if slices.Contains(allowed, code) {
			count++
		}
	}

	return count, nil
}

// inArrayVersusIssetB looks each code up in a set.
func inArrayVersusIssetB(_ *web.Request, n int) (any, error) {
	allowed := make(map[string]struct{}, n)
	for _, code := range codes(n, 3) {
		allowed[code] = struct{}{}
	}

	count := 0
	for _, code := range codes(n, 2) {
		if _, ok := allowed[code]; ok {
			count++
		}
	}

	return count, nil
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
