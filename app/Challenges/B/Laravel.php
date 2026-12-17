<?php

namespace App\Challenges\B;

use App\Challenges\A\Laravel as ALaravel;
use App\Models\Country;
use App\Services\CountryService;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Validator;

class Laravel extends ALaravel
{
    public function modelMutationVersusServiceMultiple(): float
    {
        /** @var CountryService $countryService */
        $countryService = app()->make(CountryService::class);

        $total = 0;
        foreach (Country::all() as $country) {
            $total += array_sum($countryService->getExchangeRatesAggregates($country));
        }

        return $total;
    }

    public function validation(int $iteration): int
    {
        $errors = Validator::make(
            ['items' => $this->getItems($iteration)],
            Arr::prependKeysWith(self::ITEM_RULES, 'items.*.')
        )->errors();

        // Keys are items.{index}.{field}: count the items, not the fields
        return collect($errors->keys())
            ->map(fn (string $key) => explode('.', $key)[1])
            ->unique()
            ->count();
    }
}
