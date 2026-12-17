<?php

namespace App\Challenges\B;

use App\Challenges\A\Cache as ACache;
use Illuminate\Support\Facades\Cache as CacheStore;

class Cache extends ACache
{
    public function remember(int $iteration): int
    {
        $total = 0;
        foreach ($this->getSpreadIds($iteration) as $id) {
            // PHP_SAPI in the key: php-fpm and php-octane share one config cache, so one CACHE_PREFIX
            $key = sprintf('bench:%s:rate:%d', PHP_SAPI, $id);

            $total += CacheStore::remember($key, now()->addDay(), fn () => $this->getRate($id))['currency'];
        }

        return $total;
    }
}
