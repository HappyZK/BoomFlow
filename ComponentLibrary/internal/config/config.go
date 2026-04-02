package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

const (
	defaultHTTPAddr       = ":8080"
	defaultPublicBaseURL  = "http://localhost:8080"
	defaultStorageDir     = "./data/files"
	defaultMaxUploadSize  = 100 * 1024 * 1024
)

type Config struct {
	HTTPAddr      string
	PublicBaseURL string
	DSN           string
	AdminToken    string
	StorageDir    string
	MaxUploadSize int64
}

func FromEnv() (Config, error) {
	cfg := Config{
		HTTPAddr:      envOrDefault("COMPLIB_HTTP_ADDR", defaultHTTPAddr),
		PublicBaseURL: strings.TrimRight(envOrDefault("COMPLIB_PUBLIC_BASE_URL", defaultPublicBaseURL), "/"),
		DSN:           strings.TrimSpace(os.Getenv("COMPLIB_DSN")),
		AdminToken:    strings.TrimSpace(os.Getenv("COMPLIB_ADMIN_TOKEN")),
		StorageDir:    envOrDefault("COMPLIB_STORAGE_DIR", defaultStorageDir),
		MaxUploadSize: defaultMaxUploadSize,
	}

	if value := strings.TrimSpace(os.Getenv("COMPLIB_MAX_UPLOAD_SIZE")); value != "" {
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil || parsed <= 0 {
			return Config{}, fmt.Errorf("invalid COMPLIB_MAX_UPLOAD_SIZE: %q", value)
		}
		cfg.MaxUploadSize = parsed
	}

	if cfg.DSN == "" {
		return Config{}, fmt.Errorf("COMPLIB_DSN is required")
	}
	if cfg.AdminToken == "" {
		return Config{}, fmt.Errorf("COMPLIB_ADMIN_TOKEN is required")
	}
	return cfg, nil
}

func envOrDefault(name, fallback string) string {
	value := strings.TrimSpace(os.Getenv(name))
	if value == "" {
		return fallback
	}
	return value
}
