<?php

namespace App\Challenges\B;

use App\Challenges\A\Write as AWrite;
use App\Models\BenchWrite;
use Illuminate\Support\Facades\DB;

class Write extends AWrite
{
    public function insertRowsVersusBulk(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            BenchWrite::insert($this->getRows($run, $iteration, 'row'));
        });
    }

    public function upsert(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            BenchWrite::insert($this->getRows($run, intdiv($iteration + 1, 2), 'old'));

            BenchWrite::upsert($this->getRows($run, $iteration, 'new'), ['run', 'position'], ['value']);
        });
    }

    public function updateRowsVersusMass(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            BenchWrite::insert($this->getRows($run, $iteration, 'old'));

            BenchWrite::where('run', $run)->update(['value' => 'done']);
        });
    }

    public function transactionAroundLoop(int $iteration): string
    {
        return $this->withRun(function (string $run) use ($iteration) {
            DB::transaction(fn () => $this->createRows($this->getRows($run, $iteration, 'txn')));
        });
    }
}
