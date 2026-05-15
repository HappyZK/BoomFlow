package httpapi

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"boomflow/backend/internal/config"
	"boomflow/backend/internal/ota"
)

func TestPublicArtifactRangeRequest(t *testing.T) {
	otaService := setupPublishedService(t, "0.1.0", "0123456789abcdef")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodGet, "/ota/stable/win32/x64/app.exe", nil)
	request.Header.Set("Range", "bytes=0-3")
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusPartialContent {
		t.Fatalf("expected 206, got %d", recorder.Code)
	}
	if recorder.Body.String() != "0123" {
		t.Fatalf("unexpected range body: %q", recorder.Body.String())
	}
}

func TestPublicLatestRelease(t *testing.T) {
	otaService := setupPublishedService(t, "0.2.0", "app-v2")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodGet, "/api/public/releases/latest?channel=stable&platform=win32&arch=x64", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	response := ota.LatestReleaseResponse{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}
	if response.Version != "0.2.0" {
		t.Fatalf("expected version 0.2.0, got %s", response.Version)
	}
}

func TestPublicLatestReleaseAllowsFlowOrigin(t *testing.T) {
	otaService := setupPublishedService(t, "0.2.0", "app-v2")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodGet, "/api/public/releases/latest?channel=stable&platform=win32&arch=x64", nil)
	request.Header.Set("Origin", "https://flow.boooom.cn")
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	if recorder.Header().Get("Access-Control-Allow-Origin") != "https://flow.boooom.cn" {
		t.Fatalf("expected flow origin to be allowed, got %q", recorder.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestPublicLatestReleaseCORSPreflight(t *testing.T) {
	otaService := setupPublishedService(t, "0.2.0", "app-v2")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodOptions, "/api/public/releases/latest?channel=stable&platform=win32&arch=x64", nil)
	request.Header.Set("Origin", "https://flow.boooom.cn")
	request.Header.Set("Access-Control-Request-Method", http.MethodGet)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", recorder.Code)
	}
	if recorder.Header().Get("Access-Control-Allow-Origin") != "https://flow.boooom.cn" {
		t.Fatalf("expected flow origin to be allowed, got %q", recorder.Header().Get("Access-Control-Allow-Origin"))
	}
}

func TestPublicTauriUpdaterRouteReturnsJSON(t *testing.T) {
	otaService := setupPublishedAppService(t, "0.2.0")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodGet, "/ota/stable/windows/x86_64/0.1.0", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	response := ota.TauriUpdateResponse{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatalf("failed to decode updater response: %v", err)
	}
	if response.Version != "0.2.0" {
		t.Fatalf("expected version 0.2.0, got %s", response.Version)
	}
	if response.URL == "" || response.Signature == "" {
		t.Fatalf("expected URL and signature in updater response")
	}
}

func TestPublicTauriUpdaterRouteEncodesArtifactURL(t *testing.T) {
	service, err := ota.NewService(ota.ServiceConfig{
		DataDir:       filepath.Join(t.TempDir(), "ota"),
		PublicBaseURL: "https://updates.example.com",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}

	artifactName := "BoomFlow Desktop_0.2.0_x64-setup.exe"
	signature := []byte("untrusted comment: boomflow\nRWQexample-signature\ntrusted comment: timestamp:1710000000\n")
	uploadIDs := []string{
		uploadWithTarget(t, service, "stable", "windows", "x86_64", "0.2.0", artifactName, []byte("bundle-0.2.0")),
		uploadWithTarget(t, service, "stable", "windows", "x86_64", "0.2.0", artifactName+".sig", signature),
	}
	if _, err := service.PublishRelease(ota.PublishReleaseRequest{
		Channel:   "stable",
		Platform:  "windows",
		Arch:      "x86_64",
		Version:   "0.2.0",
		UploadIDs: uploadIDs,
	}); err != nil {
		t.Fatalf("PublishRelease(app with spaces) failed: %v", err)
	}

	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, service)

	request := httptest.NewRequest(http.MethodGet, "/ota/stable/windows/x86_64/0.1.0", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	response := ota.TauriUpdateResponse{}
	if err := json.Unmarshal(recorder.Body.Bytes(), &response); err != nil {
		t.Fatalf("failed to decode updater response: %v", err)
	}
	if response.URL == "" || response.Signature == "" {
		t.Fatalf("expected URL and signature in updater response")
	}
	if response.URL != "https://updates.example.com/ota/stable/windows/x86_64/BoomFlow%20Desktop_0.2.0_x64-setup.exe" {
		t.Fatalf("unexpected encoded updater URL: %s", response.URL)
	}
}

func TestPublicTauriUpdaterRouteReturnsNoContentWhenUpToDate(t *testing.T) {
	otaService := setupPublishedAppService(t, "0.2.0")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodGet, "/ota/stable/windows/x86_64/0.2.0", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d", recorder.Code)
	}
}

func TestPublicTauriUpdaterArtifactStillServesFile(t *testing.T) {
	otaService := setupPublishedAppService(t, "0.2.0")
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, otaService)

	request := httptest.NewRequest(http.MethodGet, "/ota/stable/windows/x86_64/boomflow_0.2.0_x64.nsis.zip", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)

	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", recorder.Code)
	}
	if recorder.Body.String() != "bundle-0.2.0" {
		t.Fatalf("unexpected artifact body: %q", recorder.Body.String())
	}
}

func TestPublicStartupTelemetryAndAdminSummary(t *testing.T) {
	service, err := ota.NewService(ota.ServiceConfig{
		DataDir:       filepath.Join(t.TempDir(), "ota"),
		PublicBaseURL: "https://updates.example.com",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, service)

	body := []byte(`{"schemaVersion":2,"installationId":"client-test-001","machineIdHash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","appVersion":"0.1.5","channel":"stable","platform":"windows","arch":"x86_64","osName":"windows","osVersion":"Windows 11 23H2 22631","locale":"zh-CN","cadenceVersion":"SPB_17.2","allegroPresent":true,"futureField":"accepted-for-forward-compatibility"}`)
	request := httptest.NewRequest(http.MethodPost, "/api/public/telemetry/startup", bytes.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", recorder.Code, recorder.Body.String())
	}

	adminRequest := httptest.NewRequest(http.MethodGet, "/api/admin/telemetry/summary", nil)
	adminRequest.Header.Set("Authorization", "Bearer test-token")
	adminRecorder := httptest.NewRecorder()
	router.ServeHTTP(adminRecorder, adminRequest)
	if adminRecorder.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", adminRecorder.Code, adminRecorder.Body.String())
	}
	summary := ota.TelemetrySummary{}
	if err := json.Unmarshal(adminRecorder.Body.Bytes(), &summary); err != nil {
		t.Fatalf("failed to decode telemetry summary: %v", err)
	}
	if summary.TotalInstallations != 1 || summary.StartupCount != 1 {
		t.Fatalf("unexpected telemetry summary: %+v", summary)
	}
	if summary.TotalMachines != 1 {
		t.Fatalf("expected 1 machine, got %d", summary.TotalMachines)
	}
}

func TestAdminTelemetrySummaryRequiresToken(t *testing.T) {
	service, err := ota.NewService(ota.ServiceConfig{
		DataDir:       filepath.Join(t.TempDir(), "ota"),
		PublicBaseURL: "https://updates.example.com",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	router := NewRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://updates.example.com",
		DataDir:       filepath.Join(t.TempDir(), "unused"),
		AdminToken:    "test-token",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	}, service)

	request := httptest.NewRequest(http.MethodGet, "/api/admin/telemetry/summary", nil)
	recorder := httptest.NewRecorder()
	router.ServeHTTP(recorder, request)
	if recorder.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", recorder.Code)
	}
}

func setupPublishedService(t *testing.T, version, appContent string) *ota.Service {
	t.Helper()
	service, err := ota.NewService(ota.ServiceConfig{
		DataDir:       filepath.Join(t.TempDir(), "ota"),
		PublicBaseURL: "https://updates.example.com",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}

	latestYML := []byte("version: " + version + "\npath: app.exe\nfiles:\n  - url: app.exe\n  - url: app.exe.blockmap\n")
	uploadIDs := []string{
		upload(t, service, version, "latest.yml", latestYML),
		upload(t, service, version, "app.exe", []byte(appContent)),
		upload(t, service, version, "app.exe.blockmap", []byte("blockmap-"+version)),
	}
	if _, err := service.PublishRelease(ota.PublishReleaseRequest{
		Channel:   "stable",
		Platform:  "win32",
		Arch:      "x64",
		Version:   version,
		UploadIDs: uploadIDs,
	}); err != nil {
		t.Fatalf("PublishRelease failed: %v", err)
	}
	return service
}

func setupPublishedAppService(t *testing.T, version string) *ota.Service {
	t.Helper()
	service, err := ota.NewService(ota.ServiceConfig{
		DataDir:       filepath.Join(t.TempDir(), "ota"),
		PublicBaseURL: "https://updates.example.com",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}

	artifactName := "boomflow_" + version + "_x64.nsis.zip"
	signature := []byte("untrusted comment: boomflow\nRWQexample-signature\ntrusted comment: timestamp:1710000000\n")
	uploadIDs := []string{
		uploadWithTarget(t, service, "stable", "windows", "x86_64", version, artifactName, []byte("bundle-"+version)),
		uploadWithTarget(t, service, "stable", "windows", "x86_64", version, artifactName+".sig", signature),
	}
	if _, err := service.PublishRelease(ota.PublishReleaseRequest{
		Channel:   "stable",
		Platform:  "windows",
		Arch:      "x86_64",
		Version:   version,
		Notes:     "Desktop app release",
		UploadIDs: uploadIDs,
	}); err != nil {
		t.Fatalf("PublishRelease(app) failed: %v", err)
	}
	return service
}

func upload(t *testing.T, service *ota.Service, version, filename string, content []byte) string {
	t.Helper()
	return uploadWithTarget(t, service, "stable", "win32", "x64", version, filename, content)
}

func uploadWithTarget(
	t *testing.T,
	service *ota.Service,
	channel, platform, arch, version, filename string,
	content []byte,
) string {
	t.Helper()
	request := ota.InitUploadRequest{
		Channel:  channel,
		Platform: platform,
		Arch:     arch,
		Version:  version,
		Filename: filename,
		Size:     int64(len(content)),
		SHA256:   shaHex(content),
	}
	initResponse, err := service.InitUpload(request)
	if err != nil {
		t.Fatalf("InitUpload failed: %v", err)
	}
	if _, err := service.UploadChunk(ota.UploadChunkRequest{
		UploadID:    initResponse.UploadID,
		Start:       0,
		End:         int64(len(content) - 1),
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(content),
		Data:        content,
	}); err != nil {
		t.Fatalf("UploadChunk failed: %v", err)
	}
	if _, err := service.CompleteUpload(initResponse.UploadID); err != nil {
		t.Fatalf("CompleteUpload failed: %v", err)
	}
	return initResponse.UploadID
}

func shaHex(input []byte) string {
	hash := sha256.Sum256(input)
	return hex.EncodeToString(hash[:])
}
