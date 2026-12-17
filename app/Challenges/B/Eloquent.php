<?php

namespace App\Challenges\B;

use App\Challenges\A\Eloquent as AEloquent;
use App\Models\Blog;
use App\Models\ExchangeRate;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;

class Eloquent extends AEloquent
{
    public function getCollectionAverage(int $iteration): float
    {
        return ExchangeRate::where('id', '<=', $iteration)->avg('id');
    }

    public function getCollectionUnique(int $iteration): string
    {
        return ExchangeRate::select('id')
            ->distinct()
            ->where('id', '<=', $iteration)
            ->pluck('id')
            ->join('|');
    }

    public function getCollectionCount(int $iteration): int
    {
        return ExchangeRate::where('id', '<=', $iteration)->count();
    }

    public function getCollectionRelatedCount(int $iteration): int
    {
        return User::where('id', '<=', $iteration)
            ->orderByDesc('id')
            ->first()
            ?->blogs()->count() ?? 0;
    }

    public function getMaxVersusOrder(int $iteration): float
    {
        return ExchangeRate::where('id', '<=', $iteration)->max('rate');
    }

    public function eagerLoading(int $iteration): float
    {
        return User::with('blogs')
            ->where('id', '<=', $iteration)
            ->get()
            ->reduce(fn (int $total, User $user) => $total + $user->blogs->count(), 0);
    }

    public function selectColumns(int $iteration): int
    {
        return Blog::where('id', '<=', $iteration * 10)
            ->get(['id', 'user_id'])
            ->sum('user_id');
    }

    public function chunkVersusChunkById(int $iteration): int
    {
        $total = 0;

        Blog::where('id', '<=', $iteration * 10)
            ->chunkById(100, function (Collection $blogs) use (&$total) {
                $total += $blogs->sum('id');
            });

        return $total;
    }

    public function findVersusFindMany(int $iteration): int
    {
        return ExchangeRate::findMany($this->getSpreadIds($iteration))->sum('target_currency_id');
    }

    public function groupByVersusLoop(int $iteration): array
    {
        return ExchangeRate::where('id', '<=', $iteration)
            ->selectRaw('target_currency_code AS `code`, COUNT(*) AS `count`, MIN(rate) AS `min`, MAX(rate) AS `max`')
            ->groupBy('target_currency_code')
            ->orderBy('target_currency_code')
            ->toBase()
            ->get()
            ->map(fn (object $row) => [
                'code' => $row->code,
                'count' => $row->count,
                'min' => (float) $row->min,
                'max' => (float) $row->max,
            ])
            ->all();
    }

    public function withCount(int $iteration): int
    {
        return User::withCount('blogs')
            ->where('id', '<=', $iteration)
            ->get()
            ->sum('blogs_count');
    }

    public function nestedEagerLoading(int $iteration): int
    {
        $total = 0;
        foreach (ExchangeRate::with('targetCurrency.countries')->where('id', '<=', $iteration)->get() as $rate) {
            $total += $rate->targetCurrency->countries->sum('id');
        }

        return $total;
    }

    public function modelsVersusToBase(int $iteration): array
    {
        return ExchangeRate::where('id', '<=', $iteration)
            ->orderBy('id')
            ->toBase()
            ->get(['id', 'target_currency_code as code', 'date', 'rate'])
            ->map(fn (object $row) => [
                'id' => $row->id,
                'code' => $row->code,
                'date' => $row->date,
                'rate' => (float) $row->rate,
            ])
            ->all();
    }
}
