// Package models maps the shared, read-only `bench` database. Every column is
// declared so the ORM hydrates the same row Eloquent does.
package models

import (
	"time"

	"go.laravel.com/date"
	"go.laravel.com/numeric"
)

type User struct {
	ID              int64
	Name            string
	Email           string
	EmailVerifiedAt *time.Time
	Password        string
	RememberToken   *string
	CreatedAt       *time.Time
	UpdatedAt       *time.Time

	Blogs []Blog `model:"has_many"`
}

type Blog struct {
	ID          int64
	UserID      int64
	Title       string
	Description string
	CreatedAt   *time.Time
	UpdatedAt   *time.Time
}

type ExchangeRate struct {
	ID                 int64
	BaseCurrencyID     int64
	TargetCurrencyID   int64
	TargetCurrencyCode string
	Date               date.Date
	Rate               numeric.Decimal
	CreatedAt          *time.Time
	UpdatedAt          *time.Time
}
