<?php

namespace Database\Factories;

use App\Enums\CurrencyCode;
use App\Models\Currency;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Currency>
 */
class CurrencyFactory extends Factory
{
    public function definition()
    {
        return [
            'code' => $this->faker->randomElement([
                CurrencyCode::EUR,
                CurrencyCode::USD,
                CurrencyCode::ZAR,
            ]),
            'name' => 'Euro',
        ];
    }
}
