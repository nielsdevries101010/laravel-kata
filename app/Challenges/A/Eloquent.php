<?php

namespace App\Challenges\A;

use App\KataChallenge;
use App\Models\Blog;
use App\Models\ExchangeRate;
use App\Models\User;
use Illuminate\Database\Eloquent\Collection;

class Eloquent extends KataChallenge
{
    protected const MAX_INTERATIONS = 50;

    protected const EXPECTED_MODELS = [
        User::class,
        ExchangeRate::class,
    ];

    public function getCollectionAverage(int $iteration): float
    {
        return ExchangeRate::where('id', '<=', $iteration)
            ->get()
            ->average('id');
    }

    public function getCollectionUnique(int $iteration): string
    {
        return ExchangeRate::query()
            ->where('id', '<=', $iteration)
            ->get()
            ->pluck('id')
            ->unique()
            ->join('|');
    }

    public function getCollectionCount(int $iteration): int
    {
        return ExchangeRate::query()
            ->where('id', '<=', $iteration)
            ->get()
            ->count();
    }

    public function getCollectionRelatedCount(int $iteration): int
    {
        return User::all()
            ->where('id', '<=', $iteration)
            ->last()
            ?->blogs->count() ?? 0;
    }

    public function getMaxVersusOrder(int $iteration): float
    {
        return ExchangeRate::query()
            ->where('id', '<=', $iteration)
            ->orderByDesc('rate')
            ->first()?->rate;
    }

    public function eagerLoading(int $iteration): float
    {
        $value = 0;

        /** @var User $user */
        foreach (User::where('id', '<=', $iteration)->get() as $user) {
            $value += $user->blogs()->count();
        }

        return $value;
    }

    /**
     * A list that needs two columns of every row. The output is their checksum
     */
    public function selectColumns(int $iteration): int
    {
        return Blog::where('id', '<=', $iteration * 10)
            ->get()
            ->sum('user_id');
    }

    /**
     * Walk a table in pages of 100: limit and offset
     */
    public function chunkVersusChunkById(int $iteration): int
    {
        $total = 0;

        Blog::where('id', '<=', $iteration * 10)
            ->orderBy('id')
            ->chunk(100, function (Collection $blogs) use (&$total) {
                $total += $blogs->sum('id');
            });

        return $total;
    }

    /**
     * Look up records by primary key: one query each
     */
    public function findVersusFindMany(int $iteration): int
    {
        $total = 0;
        foreach ($this->getSpreadIds($iteration) as $id) {
            $total += ExchangeRate::find($id)->target_currency_id;
        }

        return $total;
    }

    /**
     * Count, lowest and highest rate per currency: one query per figure per currency
     */
    public function groupByVersusLoop(int $iteration): array
    {
        $codes = ExchangeRate::where('id', '<=', $iteration)
            ->distinct()
            ->orderBy('target_currency_code')
            ->pluck('target_currency_code');

        $rows = [];
        foreach ($codes as $code) {
            $rates = ExchangeRate::where('id', '<=', $iteration)->where('target_currency_code', $code);

            $rows[] = [
                'code' => $code,
                'count' => $rates->count(),
                'min' => (float) $rates->min('rate'),
                'max' => (float) $rates->max('rate'),
            ];
        }

        return $rows;
    }

    /**
     * A read-only list for an API: hydrate models, then pick the fields
     */
    public function modelsVersusToBase(int $iteration): array
    {
        return ExchangeRate::where('id', '<=', $iteration)
            ->orderBy('id')
            ->get()
            ->map(fn (ExchangeRate $rate) => [
                'id' => $rate->id,
                'code' => $rate->target_currency_code,
                'date' => $rate->date->format('Y-m-d'),
                'rate' => $rate->rate,
            ])
            ->all();
    }

    /**
     * Count each user's blogs: load every blog to count them in memory
     */
    public function withCount(int $iteration): int
    {
        return User::with('blogs')
            ->where('id', '<=', $iteration)
            ->get()
            ->sum(fn (User $user) => $user->blogs->count());
    }

    /**
     * Read a relation of a relation for every row: two lazy loads per row
     */
    public function nestedEagerLoading(int $iteration): int
    {
        $total = 0;
        foreach (ExchangeRate::where('id', '<=', $iteration)->get() as $rate) {
            $total += $rate->targetCurrency->countries->sum('id');
        }

        return $total;
    }

    /**
     * Distinct ids between 1 and 1000, in no particular order
     */
    protected function getSpreadIds(int $iteration): array
    {
        return array_map(fn (int $i) => ($i * 37) % 1000 + 1, range(0, min($iteration, 1000) - 1));
    }
}
