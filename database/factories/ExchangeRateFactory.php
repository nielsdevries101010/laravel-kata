<?php

namespace Database\Factories;

use App\Models\Currency;
use App\Models\ExchangeRate;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<ExchangeRate>
 */
class ExchangeRateFactory extends Factory
{
    public function definition()
    {
        return [
            'base_currency_id' => Currency::factory(),
            'target_currency_id' => Currency::factory(),
            'target_currency_code' => 'Custom title for tests',
            'rate' => $this->faker->randomFloat(4, 0, 3),
            'date' => $this->faker->date(),
        ];
    }
}
