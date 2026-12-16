<?php

namespace App\Http\Controllers;

use App\Challenges\A\Eloquent;
use App\Challenges\A\MySql;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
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
        'Eloquent.eagerLoading' => [Eloquent::class, 'eagerLoading'],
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

        // Normalise to the language-neutral shape every runtime must return
        $output = match ($workload) {
            'MySql.orVersusIn' => collect($output)
                ->map(fn (array $row) => ['code' => $row['code'], 'rate' => number_format((float) $row['rate'], 6, '.', '')])
                ->sortBy('code')
                ->values()
                ->all(),
            'Eloquent.eagerLoading' => (int) $output,
        };

        return response()->json(['output' => $output]);
    }
}
