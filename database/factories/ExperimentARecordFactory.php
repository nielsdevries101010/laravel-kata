<?php

namespace Database\Factories;

use App\Models\ExperimentARecord;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<ExperimentARecord>
 */
class ExperimentARecordFactory extends Factory
{
    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'position' => $this->faker->unique()->numberBetween(1, 1000),
            'unique_field_1' => $this->faker->unique()->word(),
            'unique_field_2' => $this->faker->unique()->word(),
            'unique_field_3' => $this->faker->unique()->word(),
            'update_field_1' => $this->faker->word(),
            'update_field_2' => $this->faker->word(),
            'update_field_3' => $this->faker->word(),
        ];
    }
}
