<?php

namespace Database\Factories;

use App\Models\Date;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Date>
 */
class DateFactory extends Factory
{
    public function definition()
    {
        return [
            'day' => $this->faker->date(),
        ];
    }
}
