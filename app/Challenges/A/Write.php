<?php

namespace App\Challenges\A;

use App\KataChallenge;
use App\Models\BenchWrite;
use Illuminate\Support\Str;

class Write extends KataChallenge
{
    protected const MAX_INTERATIONS = 50;

    /**
     * Store a list of rows: one insert each
     */
    public function insertRowsVersusBulk(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            $this->createRows($this->getRows($run, $iteration, 'row'));
        });
    }

    /**
     * Sync a list of rows, half of which exist already: look each one up, then insert or update it
     */
    public function upsert(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            BenchWrite::insert($this->getRows($run, intdiv($iteration + 1, 2), 'old'));

            foreach ($this->getRows($run, $iteration, 'new') as $row) {
                BenchWrite::updateOrCreate(
                    ['run' => $row['run'], 'position' => $row['position']],
                    ['value' => $row['value']]
                );
            }
        });
    }

    /**
     * Give every row the same new value: load the models and save each one
     */
    public function updateRowsVersusMass(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            BenchWrite::insert($this->getRows($run, $iteration, 'old'));

            foreach (BenchWrite::where('run', $run)->get() as $row) {
                $row->value = 'done';
                $row->save();
            }
        });
    }

    /**
     * Store rows one by one, every insert in a transaction of its own (autocommit)
     */
    public function transactionAroundLoop(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            $this->createRows($this->getRows($run, $iteration, 'txn'));
        });
    }

    /**
     * Write under a run id of our own, read the values back and delete the rows again,
     * so concurrent runs never see each other's rows and the table ends up as it was
     */
    protected function withRun(callable $write): string
    {
        $run = (string) Str::uuid();

        try {
            $write($run);

            return md5(BenchWrite::where('run', $run)->orderBy('position')->pluck('value')->join('|'));
        } finally {
            BenchWrite::where('run', $run)->delete();
        }
    }

    protected function createRows(array $rows): void
    {
        foreach ($rows as $row) {
            BenchWrite::create($row);
        }
    }

    /**
     * Rows at positions 1 to $count with the values {prefix}-1, {prefix}-2, ...
     */
    protected function getRows(string $run, int $count, string $prefix): array
    {
        return array_map(fn (int $position) => [
            'run' => $run,
            'position' => $position,
            'value' => sprintf('%s-%d', $prefix, $position),
        ], range(1, $count));
    }
}
