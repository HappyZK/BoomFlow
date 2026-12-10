package httpapi

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
	"time"

	"boomflow/backend/internal/config"
	"boomflow/backend/internal/ota"
)

func setupEmptyOTAService(t *testing.T) *ota.Service {
	t.Helper()
	service, err := ota.NewService(ota.ServiceConfig{
		DataDir:       filepath.Join(t.TempDir(), "ota"),
		PublicBaseURL: "https://ota.flow.boooom.cn",
		ChunkSize:     1024,
		MaxUploadSize: 10 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	return service
}

func waitForGitHubSyncDone(t *testing.T, router http.Handler) githubSyncJob {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		req := httptest.NewRequest(http.MethodGet, "/api/admin/github/sync/status", nil)
		req.Header.Set("Authorization", "Bearer test-token")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200 from sync status, got %d: %s", rec.Code, rec.Body.String())
		}
		var payload struct {
			Active bool           `json:"active"`
			Job    *githubSyncJob `json:"job"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &payload); err != nil {
			t.Fatalf("decode sync status: %v", err)
		}
		if payload.Job != nil && payload.Job.State != "running" {
			return *payload.Job
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("timed out waiting for GitHub sync job")
	return githubSyncJob{}
}

func TestGitHubListAndSyncReleaseEndToEnd(t *testing.T) {
	installerBytes := bytes.Repeat([]byte("BOOMFLOW-BIN-"), 256)
	signatureBytes := []byte("untrusted comment: boomflow\nRWQmockSignature123\n")
	var assetSawAuth bool

	assetServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			assetSawAuth = true
		}
		switch r.URL.Path {
		case "/bin/setup.exe":
			_, _ = w.Write(installerBytes)
		case "/bin/setup.exe.sig":
			_, _ = w.Write(signatureBytes)
		default:
			http.NotFound(w, r)
		}
	}))
	defer assetServer.Close()

	var apiServer *httptest.Server
	apiServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		release := githubRawRelease{
			ID:          42,
			TagName:     "v0.3.8",
			Name:        "BoomFlow v0.3.8",
			Body:        "## Highlights\n- Added GitHub sync",
			HTMLURL:     "https://github.com/boooomkoko/BoomFlow/releases/tag/v0.3.8",
			PublishedAt: "2026-12-10T10:00:00Z",
			Assets: []githubRawAsset{
				{Name: "BoomFlow_0.3.8_x64-setup.exe", Size: int64(len(installerBytes)), BrowserDownloadURL: apiServer.URL + "/dl/setup.exe"},
				{Name: "BoomFlow_0.3.8_x64-setup.exe.sig", Size: int64(len(signatureBytes)), BrowserDownloadURL: apiServer.URL + "/dl/setup.exe.sig"},
			},
		}
		unsigned := githubRawRelease{
			ID:      41,
			TagName: "v0.3.7",
			Assets: []githubRawAsset{
				{Name: "BoomFlow_0.3.7_x64-setup.exe", Size: 100, BrowserDownloadURL: apiServer.URL + "/dl/old.exe"},
			},
		}
		switch r.URL.Path {
		case "/repos/boooomkoko/BoomFlow/releases":
			writeJSON(w, http.StatusOK, []githubRawRelease{release, unsigned})
		case "/repos/boooomkoko/BoomFlow/releases/tags/v0.3.8":
			writeJSON(w, http.StatusOK, release)
		case "/dl/setup.exe":
			http.Redirect(w, r, assetServer.URL+"/bin/setup.exe", http.StatusFound)
		case "/dl/setup.exe.sig":
			http.Redirect(w, r, assetServer.URL+"/bin/setup.exe.sig", http.StatusFound)
		default:
			http.NotFound(w, r)
		}
	}))
	defer apiServer.Close()

	otaService := setupEmptyOTAService(t)
	srv, router := newServerWithRouter(config.Config{
		HTTPAddr:        ":8080",
		PublicBaseURL:   "https://ota.flow.boooom.cn",
		DownloadBaseURL: "https://ota.flow.boooom.cn",
		AdminToken:      "test-token",
		GitHubRepo:      "boooomkoko/BoomFlow",
		GitHubToken:     "ghp_secret_test",
		ChunkSize:       1024,
		MaxUploadSize:   10 * 1024 * 1024,
	}, otaService)
	srv.githubAPIBase = apiServer.URL
	srv.githubWebBase = apiServer.URL

	// 1. List releases
	listReq := httptest.NewRequest(http.MethodGet, "/api/admin/github/releases", nil)
	listReq.Header.Set("Authorization", "Bearer test-token")
	listRec := httptest.NewRecorder()
	router.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("expected 200 listing github releases, got %d: %s", listRec.Code, listRec.Body.String())
	}
	var listed struct {
		Source   string                 `json:"source"`
		Releases []githubReleaseSummary `json:"releases"`
	}
	if err := json.Unmarshal(listRec.Body.Bytes(), &listed); err != nil {
		t.Fatalf("decode github list: %v", err)
	}
	if listed.Source != "github-api" || len(listed.Releases) != 2 {
		t.Fatalf("unexpected listed response: %+v", listed)
	}
	if !listed.Releases[0].Ready || listed.Releases[0].ArtifactName != "BoomFlow_0.3.8_x64-setup.exe" {
		t.Fatalf("expected v0.3.8 to be ready, got %+v", listed.Releases[0])
	}
	if listed.Releases[1].Ready {
		t.Fatalf("expected unsigned v0.3.7 not to be ready")
	}

	// 2. Start sync with notes override
	syncReq := httptest.NewRequest(
		http.MethodPost,
		"/api/admin/github/sync",
		bytes.NewBufferString(`{"tag":"v0.3.8","channel":"stable","notes":"Custom notes"}`),
	)
	syncReq.Header.Set("Authorization", "Bearer test-token")
	syncReq.Header.Set("Content-Type", "application/json")
	syncRec := httptest.NewRecorder()
	router.ServeHTTP(syncRec, syncReq)
	if syncRec.Code != http.StatusAccepted {
		t.Fatalf("expected 202 starting sync, got %d: %s", syncRec.Code, syncRec.Body.String())
	}

	job := waitForGitHubSyncDone(t, router)
	if job.State != "succeeded" || job.Version != "0.3.8" {
		t.Fatalf("expected succeeded sync for 0.3.8, got %+v", job)
	}
	if assetSawAuth {
		t.Fatalf("Authorization header leaked across redirect host")
	}

	// 3. Verify updater endpoint serves published release
	checkReq := httptest.NewRequest(http.MethodGet, "/ota/stable/windows/x86_64/0.3.7", nil)
	checkRec := httptest.NewRecorder()
	router.ServeHTTP(checkRec, checkReq)
	if checkRec.Code != http.StatusOK {
		t.Fatalf("expected 200 updater JSON, got %d", checkRec.Code)
	}
	var upd ota.TauriUpdateResponse
	if err := json.Unmarshal(checkRec.Body.Bytes(), &upd); err != nil {
		t.Fatalf("decode updater response: %v", err)
	}
	if upd.Version != "0.3.8" || upd.Notes != "Custom notes" {
		t.Fatalf("unexpected updater payload: %+v", upd)
	}

	// 4. Verify synced binary bytes match
	dlReq := httptest.NewRequest(http.MethodGet, "/ota/stable/windows/x86_64/BoomFlow_0.3.8_x64-setup.exe", nil)
	dlRec := httptest.NewRecorder()
	router.ServeHTTP(dlRec, dlReq)
	if dlRec.Code != http.StatusOK || !bytes.Equal(dlRec.Body.Bytes(), installerBytes) {
		t.Fatalf("downloaded installer mismatch: status=%d len=%d", dlRec.Code, dlRec.Body.Len())
	}
}

func TestGitHubListAndSyncFallsBackToLatestJSON(t *testing.T) {
	installerBytes := []byte("LATEST-JSON-INSTALLER")
	var mockServer *httptest.Server
	mockServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/boooomkoko/BoomFlow/releases", "/repos/boooomkoko/BoomFlow/releases/latest":
			w.Header().Set("X-RateLimit-Remaining", "0")
			http.Error(w, "rate limit exceeded", http.StatusForbidden)
		case "/boooomkoko/BoomFlow/releases/latest/download/latest.json":
			manifest := fmt.Sprintf(
				`{"version":"0.3.9","notes":"From manifest","pub_date":"2026-12-10T12:00:00Z","platforms":{"windows-x86_64":{"signature":"RWQmanifestSig","url":"%s/boooomkoko/BoomFlow/releases/download/v0.3.9/BoomFlow_0.3.9_x64-setup.exe"}}}`,
				mockServer.URL,
			)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(manifest))
		case "/boooomkoko/BoomFlow/releases/download/v0.3.9/BoomFlow_0.3.9_x64-setup.exe":
			_, _ = w.Write(installerBytes)
		default:
			http.NotFound(w, r)
		}
	}))
	defer mockServer.Close()

	otaService := setupEmptyOTAService(t)
	srv, router := newServerWithRouter(config.Config{
		HTTPAddr:      ":8080",
		PublicBaseURL: "https://ota.flow.boooom.cn",
		AdminToken:    "test-token",
		GitHubRepo:    "boooomkoko/BoomFlow",
		ChunkSize:     1024,
		MaxUploadSize: 10 * 1024 * 1024,
	}, otaService)
	srv.githubAPIBase = mockServer.URL
	srv.githubWebBase = mockServer.URL

	listReq := httptest.NewRequest(http.MethodGet, "/api/admin/github/releases", nil)
	listReq.Header.Set("Authorization", "Bearer test-token")
	listRec := httptest.NewRecorder()
	router.ServeHTTP(listRec, listReq)
	if listRec.Code != http.StatusOK {
		t.Fatalf("expected 200 fallback list, got %d: %s", listRec.Code, listRec.Body.String())
	}
	var listed struct {
		Source   string                 `json:"source"`
		Warning  string                 `json:"warning"`
		Releases []githubReleaseSummary `json:"releases"`
	}
	if err := json.Unmarshal(listRec.Body.Bytes(), &listed); err != nil {
		t.Fatalf("decode fallback list: %v", err)
	}
	if listed.Source != "latest.json" || listed.Warning == "" || len(listed.Releases) != 1 || listed.Releases[0].Version != "0.3.9" {
		t.Fatalf("unexpected fallback list payload: %+v", listed)
	}

	syncReq := httptest.NewRequest(
		http.MethodPost,
		"/api/admin/github/sync",
		bytes.NewBufferString(`{"tag":"v0.3.9","source":"latest_json"}`),
	)
	syncReq.Header.Set("Authorization", "Bearer test-token")
	syncReq.Header.Set("Content-Type", "application/json")
	syncRec := httptest.NewRecorder()
	router.ServeHTTP(syncRec, syncReq)
	if syncRec.Code != http.StatusAccepted {
		t.Fatalf("expected 202 starting latest.json sync, got %d: %s", syncRec.Code, syncRec.Body.String())
	}

	job := waitForGitHubSyncDone(t, router)
	if job.State != "succeeded" || job.Version != "0.3.9" || job.Source != "latest.json" {
		t.Fatalf("expected succeeded latest.json sync, got %+v", job)
	}
}

func TestApplyGitHubProxyAndValidation(t *testing.T) {
	target := "https://github.com/boooomkoko/BoomFlow/releases/download/v0.3.8/app.exe"
	if got := applyGitHubProxy(target, "https://mirror.example.com/"); got != "https://mirror.example.com/"+target {
		t.Fatalf("unexpected prefix proxy URL: %q", got)
	}
	if got := applyGitHubProxy(target, "https://mirror.example.com/get?url={url}"); got != "https://mirror.example.com/get?url=https%3A%2F%2Fgithub.com%2Fboooomkoko%2FBoomFlow%2Freleases%2Fdownload%2Fv0.3.8%2Fapp.exe" {
		t.Fatalf("unexpected template proxy URL: %q", got)
	}
	if _, err := validateGitHubRepo("bad/repo/extra"); err == nil {
		t.Fatalf("expected invalid repo error")
	}
	if _, err := validateProxyPrefix("ftp://mirror.example.com"); err == nil {
		t.Fatalf("expected invalid proxy scheme error")
	}
}
