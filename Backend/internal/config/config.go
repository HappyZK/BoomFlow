package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

const (
	defaultHTTPAddr      = ":8080"
	defaultPublicBaseURL = "http://localhost:8080"
	defaultDataDir       = "./data/ota"
	defaultGitHubRepo    = "boooomkoko/BoomFlow"
	defaultChunkSize     = 4 * 1024 * 1024
	defaultMaxUploadSize = 2 * 1024 * 1024 * 1024
)

type Config struct {
	HTTPAddr          string
	PublicBaseURL     string
	DownloadBaseURL   string
	DataDir           string
	AdminToken        string
	GitHubRepo        string
	GitHubToken       string
	GitHubProxyPrefix string
	ChunkSize         int64
	MaxUploadSize     int64
}

func FromEnv() (Config, error) {
	cfg := Config{
		HTTPAddr:          envOrDefault("OTA_HTTP_ADDR", defaultHTTPAddr),
		PublicBaseURL:     strings.TrimRight(envOrDefault("OTA_PUBLIC_BASE_URL", defaultPublicBaseURL), "/"),
		DataDir:           envOrDefault("OTA_DATA_DIR", defaultDataDir),
		DownloadBaseURL:   strings.TrimRight(strings.TrimSpace(os.Getenv("OTA_DOWNLOAD_BASE_URL")), "/"),
		AdminToken:        strings.TrimSpace(os.Getenv("OTA_ADMIN_TOKEN")),
		GitHubRepo:        strings.Trim(envOrDefault("OTA_GITHUB_REPO", defaultGitHubRepo), "/"),
		GitHubToken:       strings.TrimSpace(os.Getenv("OTA_GITHUB_TOKEN")),
		GitHubProxyPrefix: strings.TrimSpace(os.Getenv("OTA_GITHUB_PROXY_PREFIX")),
		ChunkSize:         defaultChunkSize,
		MaxUploadSize:     defaultMaxUploadSize,
	}

	if value := strings.TrimSpace(os.Getenv("OTA_CHUNK_SIZE")); value != "" {
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil || parsed <= 0 {
			return Config{}, fmt.Errorf("invalid OTA_CHUNK_SIZE: %q", value)
		}
		cfg.ChunkSize = parsed
	}

	if value := strings.TrimSpace(os.Getenv("OTA_MAX_UPLOAD_SIZE")); value != "" {
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil || parsed <= 0 {
			return Config{}, fmt.Errorf("invalid OTA_MAX_UPLOAD_SIZE: %q", value)
		}
		cfg.MaxUploadSize = parsed
	}

	if cfg.AdminToken == "" {
		return Config{}, fmt.Errorf("OTA_ADMIN_TOKEN is required")
	}
	if cfg.ChunkSize > cfg.MaxUploadSize {
		return Config{}, fmt.Errorf("OTA_CHUNK_SIZE cannot be greater than OTA_MAX_UPLOAD_SIZE")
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
