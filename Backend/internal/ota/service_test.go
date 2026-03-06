package ota

import (
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestUploadChunkResumeAndOrdering(t *testing.T) {
	service := newTestService(t)
	content := []byte("hello-world")
	fileSHA := shaHex(content)

	initResponse, err := service.InitUpload(InitUploadRequest{
		Channel:  "stable",
		Platform: "win32",
		Arch:     "x64",
		Version:  "0.1.0",
		Filename: "app.exe",
		Size:     int64(len(content)),
		SHA256:   fileSHA,
	})
	if err != nil {
		t.Fatalf("InitUpload failed: %v", err)
	}

	firstChunk := content[:5]
	firstResponse, err := service.UploadChunk(UploadChunkRequest{
		UploadID:    initResponse.UploadID,
		Start:       0,
		End:         int64(len(firstChunk) - 1),
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(firstChunk),
		Data:        firstChunk,
	})
	if err != nil {
		t.Fatalf("UploadChunk first chunk failed: %v", err)
	}
	if firstResponse.Offset != 5 {
		t.Fatalf("unexpected offset after first chunk: %d", firstResponse.Offset)
	}

	_, err = service.UploadChunk(UploadChunkRequest{
		UploadID:    initResponse.UploadID,
		Start:       4,
		End:         7,
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(content[4:8]),
		Data:        content[4:8],
	})
	if err == nil {
		t.Fatalf("expected offset mismatch error")
	}
	apiError, ok := err.(*Error)
	if !ok || apiError.Code != ErrCodeOffsetMismatch {
		t.Fatalf("expected ErrCodeOffsetMismatch, got %v", err)
	}

	secondChunk := content[5:]
	secondResponse, err := service.UploadChunk(UploadChunkRequest{
		UploadID:    initResponse.UploadID,
		Start:       5,
		End:         int64(len(content) - 1),
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(secondChunk),
		Data:        secondChunk,
	})
	if err != nil {
		t.Fatalf("UploadChunk second chunk failed: %v", err)
	}
	if secondResponse.Offset != int64(len(content)) {
		t.Fatalf("unexpected offset after second chunk: %d", secondResponse.Offset)
	}

	if _, err := service.CompleteUpload(initResponse.UploadID); err != nil {
		t.Fatalf("CompleteUpload failed: %v", err)
	}
}

func TestCompleteUploadChecksumMismatch(t *testing.T) {
	service := newTestService(t)
	content := []byte("bad-checksum")

	initResponse, err := service.InitUpload(InitUploadRequest{
		Channel:  "stable",
		Platform: "win32",
		Arch:     "x64",
		Version:  "0.1.0",
		Filename: "app.exe",
		Size:     int64(len(content)),
		SHA256:   strings.Repeat("a", 64),
	})
	if err != nil {
		t.Fatalf("InitUpload failed: %v", err)
	}

	if _, err := service.UploadChunk(UploadChunkRequest{
		UploadID:    initResponse.UploadID,
		Start:       0,
		End:         int64(len(content) - 1),
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(content),
		Data:        content,
	}); err != nil {
		t.Fatalf("UploadChunk failed: %v", err)
	}

	_, err = service.CompleteUpload(initResponse.UploadID)
	if err == nil {
		t.Fatalf("expected checksum mismatch")
	}
	apiError, ok := err.(*Error)
	if !ok || apiError.Code != ErrCodeChecksumFailed {
		t.Fatalf("expected ErrCodeChecksumFailed, got %v", err)
	}
}

func TestPublishReleaseValidatesLatestDependencies(t *testing.T) {
	service := newTestService(t)

	latestYML := []byte("version: 0.1.0\npath: app.exe\nfiles:\n  - url: app.exe\n  - url: app.exe.blockmap\n")
	latestID := uploadAndComplete(t, service, "latest.yml", latestYML)
	appID := uploadAndComplete(t, service, "app.exe", []byte("binary-content"))

	_, err := service.PublishRelease(PublishReleaseRequest{
		Channel:   "stable",
		Platform:  "win32",
		Arch:      "x64",
		Version:   "0.1.0",
		UploadIDs: []string{latestID, appID},
	})
	if err == nil {
		t.Fatalf("expected missing dependency error")
	}
	apiError, ok := err.(*Error)
	if !ok || apiError.Code != ErrCodeValidation {
		t.Fatalf("expected validation error, got %v", err)
	}
}

func TestPublishReleaseValidatesLatestPackageDependencies(t *testing.T) {
	service := newTestService(t)

	latestYML := []byte(
		"version: 0.1.0\npath: app.exe\nfiles:\n  - url: app.exe\npackages:\n  x64:\n    path: app-package.nsis.7z\n",
	)
	latestID := uploadAndComplete(t, service, "latest.yml", latestYML)
	appID := uploadAndComplete(t, service, "app.exe", []byte("binary-content"))

	_, err := service.PublishRelease(PublishReleaseRequest{
		Channel:   "stable",
		Platform:  "win32",
		Arch:      "x64",
		Version:   "0.1.0",
		UploadIDs: []string{latestID, appID},
	})
	if err == nil {
		t.Fatalf("expected missing package dependency error")
	}
	apiError, ok := err.(*Error)
	if !ok || apiError.Code != ErrCodeValidation {
		t.Fatalf("expected validation error, got %v", err)
	}
}

func TestPublishReleaseReplacesLiveDirectory(t *testing.T) {
	service := newTestService(t)

	releaseOne := publishReleaseFixture(t, service, "0.1.0", "app-v1")
	if releaseOne.Version != "0.1.0" {
		t.Fatalf("unexpected version: %s", releaseOne.Version)
	}

	targetDir := filepath.Join(service.liveRoot(), "stable", "win32", "x64")
	if _, err := os.Stat(filepath.Join(targetDir, "app.exe")); err != nil {
		t.Fatalf("expected app.exe in live directory: %v", err)
	}

	releaseTwo := publishReleaseFixture(t, service, "0.1.1", "app-v2")
	if releaseTwo.Version != "0.1.1" {
		t.Fatalf("unexpected version: %s", releaseTwo.Version)
	}
	bytes, err := os.ReadFile(filepath.Join(targetDir, "app.exe"))
	if err != nil {
		t.Fatalf("failed to read live app.exe: %v", err)
	}
	if string(bytes) != "app-v2" {
		t.Fatalf("expected latest app content, got %q", string(bytes))
	}
}

func publishReleaseFixture(t *testing.T, service *Service, version, appContent string) *ReleaseRecord {
	t.Helper()
	latestYML := []byte("version: " + version + "\npath: app.exe\nfiles:\n  - url: app.exe\n  - url: app.exe.blockmap\n")
	latestID := uploadAndCompleteWithVersion(t, service, version, "latest.yml", latestYML)
	appID := uploadAndCompleteWithVersion(t, service, version, "app.exe", []byte(appContent))
	blockMapID := uploadAndCompleteWithVersion(t, service, version, "app.exe.blockmap", []byte("blockmap-"+version))
	release, err := service.PublishRelease(PublishReleaseRequest{
		Channel:   "stable",
		Platform:  "win32",
		Arch:      "x64",
		Version:   version,
		UploadIDs: []string{latestID, appID, blockMapID},
	})
	if err != nil {
		t.Fatalf("PublishRelease failed: %v", err)
	}
	return release
}

func uploadAndComplete(t *testing.T, service *Service, filename string, content []byte) string {
	t.Helper()
	return uploadAndCompleteWithVersion(t, service, "0.1.0", filename, content)
}

func uploadAndCompleteWithVersion(t *testing.T, service *Service, version, filename string, content []byte) string {
	t.Helper()
	initResponse, err := service.InitUpload(InitUploadRequest{
		Channel:  "stable",
		Platform: "win32",
		Arch:     "x64",
		Version:  version,
		Filename: filename,
		Size:     int64(len(content)),
		SHA256:   shaHex(content),
	})
	if err != nil {
		t.Fatalf("InitUpload(%s) failed: %v", filename, err)
	}
	if _, err := service.UploadChunk(UploadChunkRequest{
		UploadID:    initResponse.UploadID,
		Start:       0,
		End:         int64(len(content) - 1),
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(content),
		Data:        content,
	}); err != nil {
		t.Fatalf("UploadChunk(%s) failed: %v", filename, err)
	}
	if _, err := service.CompleteUpload(initResponse.UploadID); err != nil {
		t.Fatalf("CompleteUpload(%s) failed: %v", filename, err)
	}
	return initResponse.UploadID
}

func TestNewServiceValidation(t *testing.T) {
	tests := []struct {
		name   string
		config ServiceConfig
	}{
		{"empty DataDir", ServiceConfig{DataDir: "", ChunkSize: 1024, MaxUploadSize: 1024}},
		{"zero ChunkSize", ServiceConfig{DataDir: t.TempDir(), ChunkSize: 0, MaxUploadSize: 1024}},
		{"negative MaxUploadSize", ServiceConfig{DataDir: t.TempDir(), ChunkSize: 1024, MaxUploadSize: -1}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := NewService(tc.config)
			if err == nil {
				t.Fatalf("expected validation error for %s", tc.name)
			}
		})
	}
}

func TestLatestReleaseAfterPublish(t *testing.T) {
	service := newTestService(t)
	publishReleaseFixture(t, service, "1.0.0", "binary-v1")

	resp, found := service.LatestRelease("stable", "win32", "x64")
	if !found {
		t.Fatalf("expected release to be found")
	}
	if resp.Version != "1.0.0" {
		t.Fatalf("unexpected version: %s", resp.Version)
	}
	if resp.LatestYmlURL == "" {
		t.Fatalf("expected latestYmlUrl to be set")
	}
}

func TestLatestReleaseNotFound(t *testing.T) {
	service := newTestService(t)
	_, found := service.LatestRelease("stable", "win32", "x64")
	if found {
		t.Fatalf("expected release not found")
	}
}

func TestLatestReleaseEmptyParams(t *testing.T) {
	service := newTestService(t)
	_, found := service.LatestRelease("", "win32", "x64")
	if found {
		t.Fatalf("expected release not found for empty channel")
	}
}

func TestResolveArtifactPath(t *testing.T) {
	service := newTestService(t)
	publishReleaseFixture(t, service, "1.0.0", "binary-v1")

	artifactPath, err := service.ResolveArtifactPath("stable", "win32", "x64", "app.exe")
	if err != nil {
		t.Fatalf("expected artifact to be found: %v", err)
	}
	if artifactPath == "" {
		t.Fatalf("expected non-empty artifact path")
	}

	content, err := os.ReadFile(artifactPath)
	if err != nil {
		t.Fatalf("failed to read artifact: %v", err)
	}
	if string(content) != "binary-v1" {
		t.Fatalf("unexpected artifact content: %q", string(content))
	}
}

func TestResolveArtifactPathNotFound(t *testing.T) {
	service := newTestService(t)
	_, err := service.ResolveArtifactPath("stable", "win32", "x64", "missing.exe")
	if err == nil {
		t.Fatalf("expected not found error")
	}
}

func TestResolveArtifactPathEmptyParams(t *testing.T) {
	service := newTestService(t)
	_, err := service.ResolveArtifactPath("", "win32", "x64", "app.exe")
	if err == nil {
		t.Fatalf("expected validation error for empty channel")
	}
}

func TestUploadChunkEndExceedsTotal(t *testing.T) {
	service := newTestService(t)
	content := []byte("tiny")
	fileSHA := shaHex(content)

	initResp, err := service.InitUpload(InitUploadRequest{
		Channel: "stable", Platform: "win32", Arch: "x64",
		Version: "0.1.0", Filename: "app.exe",
		Size: int64(len(content)), SHA256: fileSHA,
	})
	if err != nil {
		t.Fatalf("InitUpload failed: %v", err)
	}

	_, err = service.UploadChunk(UploadChunkRequest{
		UploadID:    initResp.UploadID,
		Start:       0,
		End:         int64(len(content)),
		Total:       int64(len(content)),
		ChunkSHA256: shaHex(content),
		Data:        content,
	})
	if err == nil {
		t.Fatalf("expected validation error for End >= Total")
	}
}

func TestCompleteUploadIdempotent(t *testing.T) {
	service := newTestService(t)
	content := []byte("idempotent-test")
	uploadID := uploadAndComplete(t, service, "app.exe", content)

	resp, err := service.CompleteUpload(uploadID)
	if err != nil {
		t.Fatalf("second CompleteUpload should succeed idempotently: %v", err)
	}
	if !resp.Complete {
		t.Fatalf("expected complete=true on second call")
	}
}

func newTestService(t *testing.T) *Service {
	t.Helper()
	tempDir := t.TempDir()
	service, err := NewService(ServiceConfig{
		DataDir:       filepath.Join(tempDir, "ota"),
		PublicBaseURL: "https://updates.example.com",
		ChunkSize:     4 * 1024 * 1024,
		MaxUploadSize: 2 * 1024 * 1024 * 1024,
	})
	if err != nil {
		t.Fatalf("NewService failed: %v", err)
	}
	return service
}

func shaHex(input []byte) string {
	hash := sha256.Sum256(input)
	return hex.EncodeToString(hash[:])
}
