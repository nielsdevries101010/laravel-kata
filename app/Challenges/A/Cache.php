<?php

namespace App\Challenges\A;

use App\KataChallenge;
use App\Models\ExchangeRate;

class Cache extends KataChallenge
{
    protected const MAX_INTERATIONS = 50;

    /**
     * Look up exchange rates by id: a query every time
     */
    public function remember(int $iteration): int
    {
        $total = 0;
        foreach ($this->getSpreadIds($iteration) as $id) {
            $total += $this->getRate($id)['currency'];
        }

        return $total;
    }

    /**
     * What a lookup returns, and what variant B caches: plain values, not the model
     */
    protected function getRate(int $id): array
    {
        $rate = ExchangeRate::findOrFail($id);

        return [
            'code' => $rate->target_currency_code,
            'date' => $rate->date->format('Y-m-d'),
            'currency' => $rate->target_currency_id,
        ];
    }

    /**
     * Distinct ids between 1 and 1000, in no particular order
     */
    protected function getSpreadIds(int $iteration): array
    {
        return array_map(fn (int $i) => ($i * 37) % 1000 + 1, range(0, min($iteration, 1000) - 1));
    }
}
