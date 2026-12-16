<?php

it('pings', function () {
    $this->getJson('/api/bench/Bench.ping/a?n=1')
        ->assertOk()
        ->assertExactJson(['output' => 'pong']);
});

it('returns the same output for both variants', function (string $workload) {
    $outputA = $this->getJson("/api/bench/{$workload}/a?n=10")->assertOk()->json('output');
    $outputB = $this->getJson("/api/bench/{$workload}/b?n=10")->assertOk()->json('output');

    expect($outputA)->not->toBeEmpty()
        ->and($outputB)->toBe($outputA);
})->with(fn () => collect(json_decode(file_get_contents(__DIR__.'/../../../bench/workloads.json'), true)['workloads'])
    ->keys()
    // Concurrent spawns artisan processes and was already excluded from the challenge tests
    ->reject(fn (string $workload) => in_array($workload, ['Bench.ping', 'Concurrent.sequentialVsProcess']))
    ->all());

it('rejects unknown workloads, unknown variants and invalid n', function (string $uri, int $status) {
    $this->getJson($uri)->assertStatus($status);
})->with([
    ['/api/bench/Nope.nope/a?n=1', 404],
    ['/api/bench/Bench.ping/c?n=1', 404],
    ['/api/bench/Bench.ping/a', 422],
    ['/api/bench/Bench.ping/a?n=0', 422],
    ['/api/bench/Bench.ping/a?n=1001', 422],
]);
