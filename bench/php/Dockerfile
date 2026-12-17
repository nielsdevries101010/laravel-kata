# syntax=docker/dockerfile:1
# Production PHP targets for the cross-runtime benchmark. Build context: repo root.
#   target fpm     nginx + php-fpm (NTS) in one container
#   target octane  Laravel Octane on FrankenPHP (ZTS), same /app tree as fpm

FROM php:8.5-fpm-trixie AS fpm
RUN apt-get update && apt-get install -y --no-install-recommends nginx unzip \
    && rm -rf /var/lib/apt/lists/* \
    && docker-php-ext-install pdo_mysql pcntl sockets \
    && pecl install redis && docker-php-ext-enable redis \
    && cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini" \
    && rm /usr/local/etc/php-fpm.d/*
COPY bench/php/php.ini $PHP_INI_DIR/conf.d/zz-bench.ini
COPY bench/php/fpm.conf /usr/local/etc/php-fpm.d/www.conf
COPY bench/php/nginx.conf /etc/nginx/nginx.conf

WORKDIR /app
COPY . .
COPY bench/php/bench.env .env
# Env is final (the baked .env), so config/route/event/view caches are built here, not at container start.
RUN mkdir -p storage/logs storage/framework/cache/data storage/framework/sessions storage/framework/views \
    && curl -fsSLo /tmp/composer https://getcomposer.org/download/latest-2.x/composer.phar \
    && php /tmp/composer install --no-dev --optimize-autoloader --no-interaction \
    && rm /tmp/composer \
    && php artisan optimize \
    && chown -R www-data:www-data storage bootstrap/cache
# Tiny supervisor: if either process exits, the container exits.
CMD ["bash", "-c", "php-fpm & nginx -g 'daemon off;' & wait -n"]

FROM dunglas/frankenphp:php8.5 AS octane
RUN docker-php-ext-install pdo_mysql pcntl sockets \
    && pecl install redis && docker-php-ext-enable redis \
    && cp "$PHP_INI_DIR/php.ini-production" "$PHP_INI_DIR/php.ini"
COPY bench/php/php.ini $PHP_INI_DIR/conf.d/zz-bench.ini
COPY --from=fpm /app /app
# --max-requests is left at Octane's default (500).
CMD ["php", "artisan", "octane:frankenphp", "--host=0.0.0.0", "--port=8000", "--workers=4", "--caddyfile=bench/php/Caddyfile"]
