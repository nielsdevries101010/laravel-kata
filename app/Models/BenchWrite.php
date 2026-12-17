<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BenchWrite extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'run',
        'position',
        'value',
    ];
}
