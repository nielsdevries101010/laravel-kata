<?php

namespace App\Challenges\A;

use App\Enums\CountryCode;
use App\KataChallenge;
use App\Models\Country;
use Illuminate\Support\Facades\Validator;

class Laravel extends KataChallenge
{
    protected const MAX_INTERATIONS = 100;

    protected const ITEM_RULES = [
        'email' => 'required|email',
        'name' => 'required|string|max:50',
        'quantity' => 'required|integer|min:1|max:5',
    ];

    public function modelMutationVersusServiceMultiple(): float
    {
        $total = 0;
        foreach (Country::all() as $country) {
            $country->setExchangeRatesAggregates();
            $total += array_sum([
                $country->exchangeRatesAvg,
                $country->exchangeRatesSum,
                $country->exchangeRatesMin,
                $country->exchangeRatesMax,
                $country->exchangeRatesCount,
            ]);
        }

        return $total;
    }

    /**
     * Count the invalid items in a list: a validator per item
     */
    public function validation(int $iteration): int
    {
        $invalid = 0;
        foreach ($this->getItems($iteration) as $item) {
            $invalid += Validator::make($item, self::ITEM_RULES)->fails();
        }

        return $invalid;
    }

    /**
     * Every fifth email, every third name and two quantities in seven are invalid
     */
    protected function getItems(int $iteration): array
    {
        return array_map(fn (int $i) => [
            'email' => $i % 5 === 0 ? "user-{$i}" : "user-{$i}@example.com",
            'name' => $i % 3 === 0 ? '' : "Item {$i}",
            'quantity' => $i % 7,
        ], range(1, $iteration));
    }

    protected function getCountryByIndex(int $iteration): Country
    {
        $countryCodes = CountryCode::cases();
        $index = $iteration % count($countryCodes);

        return Country::firstWhere('code', $countryCodes[$index]->value);
    }
}
