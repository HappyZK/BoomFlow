package database

import (
	"database/sql"
	_ "embed"
	"fmt"
	"log"
	"strings"
	"time"

	_ "github.com/go-sql-driver/mysql"
)

//go:embed migrations/001_initial.sql
var migrationSQL string

// Connect opens a MySQL connection with retry logic.
// MySQL in Docker may take 10-30s to become ready on first start.
func Connect(dsn string) (*sql.DB, error) {
	db, err := sql.Open("mysql", dsn)
	if err != nil {
		return nil, fmt.Errorf("open database: %w", err)
	}
	db.SetMaxOpenConns(25)
	db.SetMaxIdleConns(5)

	maxRetries := 30
	for i := 0; i < maxRetries; i++ {
		if err := db.Ping(); err != nil {
			log.Printf("database connection failed: %v (retry %d/%d)", err, i+1, maxRetries)
			time.Sleep(2 * time.Second)
			continue
		}
		log.Println("database connection established")
		return db, nil
	}
	return nil, fmt.Errorf("database not ready after %d retries", maxRetries)
}

// Migrate runs all migration statements one by one.
// Splits on ";\n" to handle multiple CREATE TABLE statements,
// since the MySQL driver does not support multi-statements by default.
func Migrate(db *sql.DB) error {
	log.Println("running database migrations...")

	statements := splitStatements(migrationSQL)
	for i, stmt := range statements {
		if _, err := db.Exec(stmt); err != nil {
			return fmt.Errorf("migration statement %d failed: %w", i+1, err)
		}
	}

	log.Printf("database migrations completed (%d statements)", len(statements))
	return nil
}

func splitStatements(sql string) []string {
	parts := strings.Split(sql, ";")
	var result []string
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed != "" {
			result = append(result, trimmed)
		}
	}
	return result
}
