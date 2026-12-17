// Package models maps the shared `bench` database. Every column is declared so
// the ORM hydrates the same row Eloquent does.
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

	Blogs      []Blog `model:"has_many"`
	BlogsCount int    `model:"count"`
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

	TargetCurrency *Currency `model:"belongs_to"`
}

type Currency struct {
	ID        int64
	Code      string
	Name      string
	CreatedAt *time.Time
	UpdatedAt *time.Time

	Countries []Country `model:"has_many"`
}

type Country struct {
	ID         int64
	CurrencyID int64
	Code       string
	Name       string
	CreatedAt  *time.Time
	UpdatedAt  *time.Time
}

// BenchWrite is a row of the scratch table the write workloads use. It has no
// timestamp columns.
type BenchWrite struct {
	ID       int64
	Run      string
	Position int
	Value    string
}
