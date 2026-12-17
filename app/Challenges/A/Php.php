<?php

namespace App\Challenges\A;

use App\KataChallenge;

class Php extends KataChallenge
{
    protected const MAX_RANGE = 1000;

    /**
     * Use native functions: range()
     *
     * See https://www.thegeekstuff.com/2014/04/optimize-php-code/
     */
    public function nativeRange(int $iteration): int
    {
        $iteration = $this->getRangeLimit($iteration);

        $range = [];
        for ($i = 0; $i <= $iteration; $i++) {
            $range[] = $i;
        }

        return count($range);
    }

    /**
     * Use native functions: array_sum
     *
     * See https://www.thegeekstuff.com/2014/04/optimize-php-code/
     */
    public function nativeSum(int $iteration): int
    {
        $numbers = range(0, $this->getRangeLimit($iteration));

        $total = 0;
        foreach ($numbers as $number) {
            $total += $number;
        }

        return $total;
    }

    /**
     * Membership test in a loop: in_array scans the list every time
     */
    public function inArrayVersusIsset(int $iteration): int
    {
        $allowed = $this->getCodes($iteration, 3);

        $count = 0;
        foreach ($this->getCodes($iteration, 2) as $code) {
            if (in_array($code, $allowed, true)) {
                $count++;
            }
        }

        return $count;
    }

    /**
     * Codes sku-0, sku-{step}, sku-{2 * step}, ...
     */
    protected function getCodes(int $iteration, int $step): array
    {
        return array_map(fn (int $i) => 'sku-'.($i * $step), range(0, $this->getRangeLimit($iteration) - 1));
    }

    protected function getRangeLimit(int $iteration): int
    {
        return $iteration <= self::MAX_RANGE ? $iteration : self::MAX_RANGE;
    }
}
