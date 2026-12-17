<?php

namespace App\Challenges\B;

use App\Challenges\A\Php as APhp;

class Php extends APhp
{
    public function nativeRange(int $iteration): int
    {
        return count(range(0, $this->getRangeLimit($iteration)));
    }

    public function nativeSum(int $iteration): int
    {
        return array_sum(range(0, $this->getRangeLimit($iteration)));
    }

    public function inArrayVersusIsset(int $iteration): int
    {
        $allowed = array_flip($this->getCodes($iteration, 3));

        $count = 0;
        foreach ($this->getCodes($iteration, 2) as $code) {
            if (isset($allowed[$code])) {
                $count++;
            }
        }

        return $count;
    }
}
