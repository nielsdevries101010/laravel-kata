use laravel::model::{HasMany, model};
use laravel::time::Timestamp;

use super::Blog;

// Mirrors the existing `users` table by hand (database/schema/mysql-schema.sql); never migrated from here.
#[model]
pub struct User {
    pub id: u64,
    pub name: String,
    pub email: String,
    pub email_verified_at: Option<Timestamp>,
    pub password: String,
    pub remember_token: Option<String>,
    pub created_at: Option<Timestamp>,
    pub updated_at: Option<Timestamp>,

    #[has_many]
    pub blogs: HasMany<Blog>,
}
