<?php

namespace App\Http\Controllers;

use App\Challenges\A\Cache;
use App\Challenges\A\Concurrent;
use App\Challenges\A\Eloquent;
use App\Challenges\A\Laravel;
use App\Challenges\A\MySql;
use App\Challenges\A\Php;
use App\Challenges\A\Sample;
use App\Challenges\A\Write;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use ReflectionClass;

/**
 * Cross-runtime benchmark contract, see bench/workloads.json
 *
 * GET /api/bench/{workload}/{variant}?n={1..1000} -> {"output": ...}
 */
class BenchController extends Controller
{
    /** Workload => [challenge class (variant A), method] */
    private const WORKLOADS = [
        'Bench.ping' => null,
        'MySql.orVersusIn' => [MySql::class, 'orVersusIn'],
        'MySql.orVersusInAggregate' => [MySql::class, 'orVersusInAggregate'],
        'Eloquent.eagerLoading' => [Eloquent::class, 'eagerLoading'],
        'Eloquent.getCollectionAverage' => [Eloquent::class, 'getCollectionAverage'],
        'Eloquent.getCollectionCount' => [Eloquent::class, 'getCollectionCount'],
        'Eloquent.getCollectionUnique' => [Eloquent::class, 'getCollectionUnique'],
        'Eloquent.getMaxVersusOrder' => [Eloquent::class, 'getMaxVersusOrder'],
        'Eloquent.selectColumns' => [Eloquent::class, 'selectColumns'],
        'Eloquent.chunkVersusChunkById' => [Eloquent::class, 'chunkVersusChunkById'],
        'Eloquent.findVersusFindMany' => [Eloquent::class, 'findVersusFindMany'],
        'Eloquent.groupByVersusLoop' => [Eloquent::class, 'groupByVersusLoop'],
        'Eloquent.modelsVersusToBase' => [Eloquent::class, 'modelsVersusToBase'],
        'Eloquent.withCount' => [Eloquent::class, 'withCount'],
        'Eloquent.nestedEagerLoading' => [Eloquent::class, 'nestedEagerLoading'],
        'Eloquent.getCollectionRelatedCount' => [Eloquent::class, 'getCollectionRelatedCount'],
        'Laravel.validation' => [Laravel::class, 'validation'],
        'Write.insertRowsVersusBulk' => [Write::class, 'insertRowsVersusBulk'],
        'Write.upsert' => [Write::class, 'upsert'],
        'Write.updateRowsVersusMass' => [Write::class, 'updateRowsVersusMass'],
        'Write.transactionAroundLoop' => [Write::class, 'transactionAroundLoop'],
        'Cache.remember' => [Cache::class, 'remember'],
        'Php.nativeSum' => [Php::class, 'nativeSum'],
        'Php.inArrayVersusIsset' => [Php::class, 'inArrayVersusIsset'],
        'Sample.calculatePi' => [Sample::class, 'calculatePi'],
        'Sample.memoryAllocation' => [Sample::class, 'memoryAllocation'],
        'Concurrent.sequentialVsProcess' => [Concurrent::class, 'sequentialVsProcess'],
    ];

    /** Workloads whose result is a decimal: returned as a string with exactly six decimals */
    private const DECIMALS = [
        'MySql.orVersusInAggregate',
        'Eloquent.getCollectionAverage',
        'Eloquent.getMaxVersusOrder',
        'Sample.calculatePi',
    ];

    /** Workloads whose result is a list of rows => the keys of each row that are decimals */
    private const ROW_DECIMALS = [
        'Eloquent.groupByVersusLoop' => ['min', 'max'],
        'Eloquent.modelsVersusToBase' => ['rate'],
    ];

    public function __invoke(Request $request, string $workload, string $variant): JsonResponse
    {
        abort_unless(array_key_exists($workload, self::WORKLOADS) && in_array($variant, ['a', 'b'], true), 404);

        $n = $request->validate(['n' => 'required|integer|min:1|max:1000'])['n'];

        if ($workload === 'Bench.ping') {
            return response()->json(['output' => 'pong']);
        }

        [$class, $method] = self::WORKLOADS[$workload];
        if ($variant === 'b') {
            $class = str_replace('\\A\\', '\\B\\', $class);
        }

        // ponytail: skips KataChallenge's constructor, whose setUp() runs a COUNT(*) per expected model
        // on every request (queries the Rust and Go targets do not make). Fine while workloads are
        // stateless; a workload that needs constructor state must be built with app($class) instead.
        $output = (new ReflectionClass($class))->newInstanceWithoutConstructor()->{$method}((int) $n);

        // Normalise to the language-neutral shape every runtime must return:
        // decimals as six-decimal strings, whole numbers as integers, strings as they are
        $decimal = fn (mixed $value): string => number_format((float) $value, 6, '.', '');

        $output = match (true) {
            $workload === 'MySql.orVersusIn' => collect($output)
                ->map(fn (array $row) => ['code' => $row['code'], 'rate' => $decimal($row['rate'])])
                ->sortBy('code')
                ->values()
                ->all(),
            array_key_exists($workload, self::ROW_DECIMALS) => array_map(
                fn (array $row) => [...$row, ...array_map($decimal, Arr::only($row, self::ROW_DECIMALS[$workload]))],
                $output
            ),
            in_array($workload, self::DECIMALS, true) => $decimal($output),
            is_string($output) => $output,
            default => (int) $output,
        };

        return response()->json(['output' => $output]);
    }
}
