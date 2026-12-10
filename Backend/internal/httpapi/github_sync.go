package httpapi

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"boomflow/backend/internal/ota"
)

const (
	defaultGitHubRepoFallback = "boooomkoko/BoomFlow"
	defaultGitHubAPIBase      = "https://api.github.com"
	defaultGitHubWebBase      = "https://github.com"
	maxGitHubJSONBytes        = 4 * 1024 * 1024
	maxGitHubSignatureBytes   = 1 * 1024 * 1024
)

var (
	githubRepoPattern = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)
	githubTagPattern  = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$`)
	allowedGitHubHost = map[string]bool{
		"github.com":                           true,
		"www.github.com":                       true,
		"api.github.com":                       true,
		"objects.githubusercontent.com":        true,
		"release-assets.githubusercontent.com": true,
		"raw.githubusercontent.com":            true,
		"codeload.github.com":                  true,
		"uploads.github.com":                   true,
	}
)

type githubSyncManager struct {
	mu     sync.Mutex
	job    *githubSyncJob
	cancel context.CancelFunc
}

type githubSyncJob struct {
	ID               string `json:"id"`
	State            string `json:"state"` // running | succeeded | failed | canceled
	Stage            string `json:"stage"`
	Message          string `json:"message"`
	Source           string `json:"source,omitempty"`
	Repo             string `json:"repo"`
	Tag              string `json:"tag"`
	Version          string `json:"version,omitempty"`
	Channel          string `json:"channel"`
	Platform         string `json:"platform"`
	Arch             string `json:"arch"`
	ArtifactName     string `json:"artifactName,omitempty"`
	DownloadedBytes  int64  `json:"downloadedBytes"`
	TotalBytes       int64  `json:"totalBytes"`
	SpeedBytesPerSec int64  `json:"speedBytesPerSec"`
	StartedAt        string `json:"startedAt"`
	FinishedAt       string `json:"finishedAt,omitempty"`
	Error            string `json:"error,omitempty"`
}

func (j *githubSyncJob) clone() *githubSyncJob {
	if j == nil {
		return nil
	}
	copyJob := *j
	return &copyJob
}

func (m *githubSyncManager) snapshot() (bool, *githubSyncJob) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.job == nil {
		return false, nil
	}
	return m.job.State == "running", m.job.clone()
}

func (m *githubSyncManager) start(job *githubSyncJob, cancel context.CancelFunc) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.job != nil && m.job.State == "running" {
		return false
	}
	m.job = job.clone()
	m.cancel = cancel
	return true
}

func (m *githubSyncManager) update(jobID string, fn func(job *githubSyncJob)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.job == nil || m.job.ID != jobID {
		return
	}
	fn(m.job)
	if m.job.State != "running" {
		m.cancel = nil
	}
}

func (m *githubSyncManager) cancelActive() (*githubSyncJob, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.job == nil || m.job.State != "running" || m.cancel == nil {
		return m.job.clone(), false
	}
	m.job.Message = "正在取消同步任务..."
	cancel := m.cancel
	cancel()
	return m.job.clone(), true
}

type githubRawAsset struct {
	Name               string `json:"name"`
	Size               int64  `json:"size"`
	BrowserDownloadURL string `json:"browser_download_url"`
	APIURL             string `json:"url"`
}

type githubRawRelease struct {
	ID          int64            `json:"id"`
	TagName     string           `json:"tag_name"`
	Name        string           `json:"name"`
	Body        string           `json:"body"`
	HTMLURL     string           `json:"html_url"`
	PublishedAt string           `json:"published_at"`
	CreatedAt   string           `json:"created_at"`
	Prerelease  bool             `json:"prerelease"`
	Draft       bool             `json:"draft"`
	Assets      []githubRawAsset `json:"assets"`
}

type githubLatestManifest struct {
	Version   string `json:"version"`
	Notes     string `json:"notes"`
	PubDate   string `json:"pub_date"`
	Platforms map[string]struct {
		Signature string `json:"signature"`
		URL       string `json:"url"`
	} `json:"platforms"`
}

type githubReleaseSummary struct {
	ID               int64  `json:"id"`
	TagName          string `json:"tagName"`
	Version          string `json:"version"`
	Name             string `json:"name"`
	Body             string `json:"body"`
	HTMLURL          string `json:"htmlUrl"`
	PublishedAt      string `json:"publishedAt"`
	Prerelease       bool   `json:"prerelease"`
	Draft            bool   `json:"draft"`
	SuggestedChannel string `json:"suggestedChannel"`
	Ready            bool   `json:"ready"`
	ArtifactName     string `json:"artifactName,omitempty"`
	ArtifactSize     int64  `json:"artifactSize,omitempty"`
	SignatureName    string `json:"signatureName,omitempty"`
	SignatureSize    int64  `json:"signatureSize,omitempty"`
	HasLatestJSON    bool   `json:"hasLatestJson"`
	AssetCount       int    `json:"assetCount"`
	Source           string `json:"source"`
	// Internal fields excluded from JSON responses.
	artifactURL     string
	signatureURL    string
	inlineSignature string
}

type githubSyncRequest struct {
	Repo        string  `json:"repo"`
	Tag         string  `json:"tag"`
	Channel     string  `json:"channel"`
	Platform    string  `json:"platform"`
	Arch        string  `json:"arch"`
	Notes       *string `json:"notes,omitempty"`
	ProxyPrefix string  `json:"proxyPrefix,omitempty"`
	Source      string  `json:"source,omitempty"` // auto | api | latest_json
}

func (s *Server) defaultGitHubRepo() string {
	repo := strings.Trim(strings.TrimSpace(s.config.GitHubRepo), "/")
	if repo == "" {
		return defaultGitHubRepoFallback
	}
	return repo
}

func (s *Server) effectiveGitHubAPIBase() string {
	if trimmed := strings.TrimRight(strings.TrimSpace(s.githubAPIBase), "/"); trimmed != "" {
		return trimmed
	}
	return defaultGitHubAPIBase
}

func (s *Server) effectiveGitHubWebBase() string {
	if trimmed := strings.TrimRight(strings.TrimSpace(s.githubWebBase), "/"); trimmed != "" {
		return trimmed
	}
	return defaultGitHubWebBase
}

func validateGitHubRepo(raw string) (string, error) {
	cleaned := strings.Trim(strings.TrimSpace(raw), "/")
	cleaned = strings.TrimSuffix(cleaned, ".git")
	if !githubRepoPattern.MatchString(cleaned) || strings.Contains(cleaned, "..") {
		return "", ota.NewError(ota.ErrCodeValidation, "Invalid GitHub repository format", "expected owner/repo")
	}
	return cleaned, nil
}

func validateGitHubTag(raw string) (string, error) {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" || strings.EqualFold(cleaned, "latest") {
		return "latest", nil
	}
	if !githubTagPattern.MatchString(cleaned) || strings.Contains(cleaned, "..") {
		return "", ota.NewError(ota.ErrCodeValidation, "Invalid GitHub release tag", cleaned)
	}
	return cleaned, nil
}

func validateProxyPrefix(raw string) (string, error) {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" {
		return "", nil
	}
	sample := strings.ReplaceAll(cleaned, "{url}", "https%3A%2F%2Fgithub.com%2F")
	parsed, err := url.Parse(sample)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return "", ota.NewError(ota.ErrCodeValidation, "Invalid GitHub proxy prefix", "must start with http:// or https://")
	}
	return cleaned, nil
}

func applyGitHubProxy(targetURL, proxyPrefix string) string {
	prefix := strings.TrimSpace(proxyPrefix)
	if prefix == "" {
		return targetURL
	}
	if strings.Contains(prefix, "{url}") {
		return strings.ReplaceAll(prefix, "{url}", url.QueryEscape(targetURL))
	}
	return strings.TrimRight(prefix, "/") + "/" + targetURL
}

func (s *Server) isAllowedGitHubDownloadURL(rawURL string) bool {
	parsed, err := url.Parse(strings.TrimSpace(rawURL))
	if err != nil || parsed.Host == "" {
		return false
	}
	host := strings.ToLower(parsed.Hostname())
	if s.githubWebBase != "" {
		if baseParsed, baseErr := url.Parse(s.githubWebBase); baseErr == nil {
			if strings.EqualFold(baseParsed.Hostname(), host) && parsed.Scheme == baseParsed.Scheme {
				return true
			}
		}
	}
	if s.githubAPIBase != "" {
		if baseParsed, baseErr := url.Parse(s.githubAPIBase); baseErr == nil {
			if strings.EqualFold(baseParsed.Hostname(), host) && parsed.Scheme == baseParsed.Scheme {
				return true
			}
		}
	}
	return parsed.Scheme == "https" && allowedGitHubHost[host]
}

func newGitHubHTTPClient(timeout time.Duration) *http.Client {
	transport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          16,
		IdleConnTimeout:       60 * time.Second,
		TLSHandshakeTimeout:   15 * time.Second,
		ResponseHeaderTimeout: 30 * time.Second,
	}
	return &http.Client{
		Timeout:   timeout,
		Transport: transport,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("too many redirects")
			}
			if len(via) > 0 && !strings.EqualFold(req.URL.Host, via[0].URL.Host) {
				req.Header.Del("Authorization")
			}
			req.Header.Set("User-Agent", "BoomFlow-OTA-Server")
			return nil
		},
	}
}

func updaterAssetPriority(name string) int {
	lower := strings.ToLower(strings.TrimSpace(name))
	switch {
	case strings.HasSuffix(lower, ".nsis.zip"):
		return 0
	case strings.HasSuffix(lower, ".msi.zip"):
		return 1
	case strings.HasSuffix(lower, "-setup.exe"):
		return 2
	case strings.HasSuffix(lower, ".exe"):
		return 3
	default:
		return 10
	}
}

func normalizeReleaseVersion(tag string) string {
	trimmed := strings.TrimSpace(tag)
	return strings.TrimLeft(trimmed, "vV")
}

func summarizeGitHubRelease(raw githubRawRelease) githubReleaseSummary {
	byLower := make(map[string]githubRawAsset, len(raw.Assets))
	hasLatest := false
	for _, asset := range raw.Assets {
		lower := strings.ToLower(strings.TrimSpace(asset.Name))
		if lower == "" {
			continue
		}
		if lower == "latest.json" {
			hasLatest = true
		}
		byLower[lower] = asset
	}

	type assetPair struct {
		artifact  githubRawAsset
		signature githubRawAsset
	}
	var pairs []assetPair
	for _, asset := range raw.Assets {
		lower := strings.ToLower(strings.TrimSpace(asset.Name))
		if !strings.HasSuffix(lower, ".sig") {
			continue
		}
		baseLower := strings.TrimSuffix(lower, ".sig")
		artifact, ok := byLower[baseLower]
		if !ok {
			continue
		}
		if updaterAssetPriority(artifact.Name) >= 10 {
			continue
		}
		pairs = append(pairs, assetPair{artifact: artifact, signature: asset})
	}
	sort.Slice(pairs, func(i, j int) bool {
		pi := updaterAssetPriority(pairs[i].artifact.Name)
		pj := updaterAssetPriority(pairs[j].artifact.Name)
		if pi != pj {
			return pi < pj
		}
		return pairs[i].artifact.Name < pairs[j].artifact.Name
	})

	publishedAt := strings.TrimSpace(raw.PublishedAt)
	if publishedAt == "" {
		publishedAt = strings.TrimSpace(raw.CreatedAt)
	}
	suggestedChannel := "stable"
	if raw.Prerelease {
		suggestedChannel = "beta"
	}

	summary := githubReleaseSummary{
		ID:               raw.ID,
		TagName:          strings.TrimSpace(raw.TagName),
		Version:          normalizeReleaseVersion(raw.TagName),
		Name:             strings.TrimSpace(raw.Name),
		Body:             strings.ReplaceAll(strings.TrimSpace(raw.Body), "\r\n", "\n"),
		HTMLURL:          strings.TrimSpace(raw.HTMLURL),
		PublishedAt:      publishedAt,
		Prerelease:       raw.Prerelease,
		Draft:            raw.Draft,
		SuggestedChannel: suggestedChannel,
		HasLatestJSON:    hasLatest,
		AssetCount:       len(raw.Assets),
		Source:           "github-api",
	}
	if len(pairs) > 0 {
		best := pairs[0]
		summary.Ready = best.artifact.BrowserDownloadURL != "" && best.signature.BrowserDownloadURL != "" && summary.Version != ""
		summary.ArtifactName = best.artifact.Name
		summary.ArtifactSize = best.artifact.Size
		summary.SignatureName = best.signature.Name
		summary.SignatureSize = best.signature.Size
		summary.artifactURL = best.artifact.BrowserDownloadURL
		summary.signatureURL = best.signature.BrowserDownloadURL
	}
	return summary
}

func (s *Server) fetchGitHubJSON(ctx context.Context, rawURL string, useToken bool, target any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "BoomFlow-OTA-Server")
	req.Header.Set("Accept", "application/vnd.github+json")
	if useToken && s.config.GitHubToken != "" {
		req.Header.Set("Authorization", "Bearer "+s.config.GitHubToken)
	}

	client := newGitHubHTTPClient(25 * time.Second)
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxGitHubJSONBytes+1))
	if err != nil {
		return err
	}
	if int64(len(body)) > maxGitHubJSONBytes {
		return errors.New("GitHub response exceeds size limit")
	}
	if resp.StatusCode == http.StatusNotFound {
		return ota.NewError(ota.ErrCodeNotFound, "GitHub release not found", rawURL)
	}
	if resp.StatusCode == http.StatusForbidden && resp.Header.Get("X-RateLimit-Remaining") == "0" {
		return errors.New("GitHub API 匿名请求次数已达上限，可配置 OTA_GITHUB_TOKEN 或改用 latest.json 读取")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		snippet := strings.TrimSpace(string(body))
		if len(snippet) > 240 {
			snippet = snippet[:240]
		}
		return fmt.Errorf("GitHub returned HTTP %d: %s", resp.StatusCode, snippet)
	}
	if err := json.Unmarshal(body, target); err != nil {
		return fmt.Errorf("failed to parse GitHub JSON: %w", err)
	}
	return nil
}

func (s *Server) fetchGitHubLatestManifest(ctx context.Context, repo, platform, arch, proxyPrefix string) (githubReleaseSummary, error) {
	directURL := fmt.Sprintf("%s/%s/releases/latest/download/latest.json", s.effectiveGitHubWebBase(), repo)
	candidates := []string{directURL}
	if proxyPrefix != "" {
		candidates = []string{applyGitHubProxy(directURL, proxyPrefix), directURL}
	}

	var manifest githubLatestManifest
	var lastErr error
	for _, candidate := range candidates {
		if err := s.fetchGitHubJSON(ctx, candidate, false, &manifest); err == nil {
			lastErr = nil
			break
		} else {
			lastErr = err
			if ctx.Err() != nil {
				return githubReleaseSummary{}, ctx.Err()
			}
		}
	}
	if lastErr != nil {
		return githubReleaseSummary{}, lastErr
	}

	platformKey := fmt.Sprintf("%s-%s", strings.ToLower(platform), strings.ToLower(arch))
	entry, ok := manifest.Platforms[platformKey]
	if !ok {
		entry, ok = manifest.Platforms["windows-x86_64"]
	}
	if !ok || strings.TrimSpace(entry.URL) == "" || strings.TrimSpace(entry.Signature) == "" {
		return githubReleaseSummary{}, fmt.Errorf("latest.json missing updater entry for %s", platformKey)
	}
	if !s.isAllowedGitHubDownloadURL(entry.URL) {
		return githubReleaseSummary{}, errors.New("latest.json download URL must point to GitHub")
	}

	parsedDL, err := url.Parse(strings.TrimSpace(entry.URL))
	if err != nil {
		return githubReleaseSummary{}, err
	}
	artifactName, err := url.PathUnescape(path.Base(parsedDL.Path))
	if err != nil || strings.TrimSpace(artifactName) == "" || artifactName == "." || artifactName == "/" {
		return githubReleaseSummary{}, errors.New("failed to determine artifact filename from latest.json")
	}

	version := normalizeReleaseVersion(manifest.Version)
	if version == "" {
		return githubReleaseSummary{}, errors.New("latest.json is missing version")
	}
	tag := "v" + version
	sigText := strings.TrimSpace(entry.Signature) + "\n"
	if strings.HasPrefix(strings.TrimSpace(manifest.Version), "v") || strings.HasPrefix(strings.TrimSpace(manifest.Version), "V") {
		tag = strings.TrimSpace(manifest.Version)
	}
	return githubReleaseSummary{
		TagName:          tag,
		Version:          version,
		Name:             "BoomFlow " + tag,
		Body:             strings.ReplaceAll(strings.TrimSpace(manifest.Notes), "\r\n", "\n"),
		HTMLURL:          fmt.Sprintf("%s/%s/releases/tag/%s", s.effectiveGitHubWebBase(), repo, url.PathEscape(tag)),
		PublishedAt:      strings.TrimSpace(manifest.PubDate),
		SuggestedChannel: "stable",
		Ready:            true,
		ArtifactName:     artifactName,
		SignatureName:    artifactName + ".sig",
		SignatureSize:    int64(len(sigText)),
		HasLatestJSON:    true,
		AssetCount:       2,
		Source:           "latest.json",
		artifactURL:      strings.TrimSpace(entry.URL),
		inlineSignature:  sigText,
	}, nil
}

func (s *Server) listGitHubReleases(ctx context.Context, repo string, limit int, source, proxyPrefix string) ([]githubReleaseSummary, string, string, error) {
	if strings.EqualFold(source, "latest_json") {
		item, err := s.fetchGitHubLatestManifest(ctx, repo, "windows", "x86_64", proxyPrefix)
		if err != nil {
			return nil, "", "", err
		}
		return []githubReleaseSummary{item}, "latest.json", "", nil
	}

	apiURL := fmt.Sprintf("%s/repos/%s/releases?per_page=%d", s.effectiveGitHubAPIBase(), repo, limit)
	var rawList []githubRawRelease
	if err := s.fetchGitHubJSON(ctx, apiURL, true, &rawList); err != nil {
		if strings.EqualFold(source, "api") {
			return nil, "", "", err
		}
		fallbackItem, fbErr := s.fetchGitHubLatestManifest(ctx, repo, "windows", "x86_64", proxyPrefix)
		if fbErr != nil {
			return nil, "", "", err
		}
		warning := fmt.Sprintf("GitHub API 读取失败（%s），已自动回退读取 latest.json。", err.Error())
		return []githubReleaseSummary{fallbackItem}, "latest.json", warning, nil
	}

	items := make([]githubReleaseSummary, 0, len(rawList))
	for _, raw := range rawList {
		items = append(items, summarizeGitHubRelease(raw))
	}
	return items, "github-api", "", nil
}

func (s *Server) resolveGitHubReleaseForSync(ctx context.Context, repo, tag, platform, arch, source, proxyPrefix string) (githubReleaseSummary, error) {
	if strings.EqualFold(source, "latest_json") {
		return s.fetchGitHubLatestManifest(ctx, repo, platform, arch, proxyPrefix)
	}

	var apiURL string
	if tag == "latest" {
		apiURL = fmt.Sprintf("%s/repos/%s/releases/latest", s.effectiveGitHubAPIBase(), repo)
	} else {
		apiURL = fmt.Sprintf("%s/repos/%s/releases/tags/%s", s.effectiveGitHubAPIBase(), repo, url.PathEscape(tag))
	}
	var raw githubRawRelease
	if err := s.fetchGitHubJSON(ctx, apiURL, true, &raw); err != nil {
		if !strings.EqualFold(source, "api") && tag == "latest" {
			if manifestItem, fbErr := s.fetchGitHubLatestManifest(ctx, repo, platform, arch, proxyPrefix); fbErr == nil {
				return manifestItem, nil
			}
		}
		return githubReleaseSummary{}, err
	}
	return summarizeGitHubRelease(raw), nil
}

func (s *Server) handleListGitHubReleases(writer http.ResponseWriter, request *http.Request) {
	repoInput := withDefault(request.URL.Query().Get("repo"), s.defaultGitHubRepo())
	repo, err := validateGitHubRepo(repoInput)
	if err != nil {
		writeServiceError(writer, err)
		return
	}
	proxyInput := request.URL.Query().Get("proxyPrefix")
	if strings.TrimSpace(proxyInput) == "" {
		proxyInput = s.config.GitHubProxyPrefix
	}
	proxyPrefix, err := validateProxyPrefix(proxyInput)
	if err != nil {
		writeServiceError(writer, err)
		return
	}
	limit := 10
	if rawLimit := strings.TrimSpace(request.URL.Query().Get("limit")); rawLimit != "" {
		if parsed, parseErr := strconv.Atoi(rawLimit); parseErr == nil && parsed >= 1 && parsed <= 30 {
			limit = parsed
		}
	}
	source := withDefault(request.URL.Query().Get("source"), "auto")

	releases, usedSource, warning, err := s.listGitHubReleases(request.Context(), repo, limit, source, proxyPrefix)
	if err != nil {
		writeServiceError(writer, ota.NewError(ota.ErrCodeInternal, "读取 GitHub Releases 失败", err.Error()))
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{
		"repo":     repo,
		"source":   usedSource,
		"warning":  warning,
		"releases": releases,
	})
}

func (s *Server) handleStartGitHubSync(writer http.ResponseWriter, request *http.Request) {
	var body githubSyncRequest
	if err := decodeJSONBody(request, &body); err != nil {
		writeAPIError(writer, http.StatusBadRequest, ota.NewError(ota.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	repo, err := validateGitHubRepo(withDefault(body.Repo, s.defaultGitHubRepo()))
	if err != nil {
		writeServiceError(writer, err)
		return
	}
	tag, err := validateGitHubTag(body.Tag)
	if err != nil {
		writeServiceError(writer, err)
		return
	}
	proxyInput := strings.TrimSpace(body.ProxyPrefix)
	if proxyInput == "" {
		proxyInput = s.config.GitHubProxyPrefix
	}
	proxyPrefix, err := validateProxyPrefix(proxyInput)
	if err != nil {
		writeServiceError(writer, err)
		return
	}
	channel := withDefault(body.Channel, "stable")
	platform := withDefault(body.Platform, "windows")
	arch := withDefault(body.Arch, "x86_64")
	source := withDefault(body.Source, "auto")

	job := &githubSyncJob{
		ID:        newSyncJobID(),
		State:     "running",
		Stage:     "fetching_meta",
		Message:   fmt.Sprintf("正在获取 %s (%s) 的发布信息...", repo, tag),
		Repo:      repo,
		Tag:       tag,
		Channel:   channel,
		Platform:  platform,
		Arch:      arch,
		StartedAt: time.Now().UTC().Format(time.RFC3339),
	}
	ctx, cancel := context.WithCancel(context.Background())
	if !s.ghSync.start(job, cancel) {
		cancel()
		writeAPIError(writer, http.StatusConflict, ota.NewError(ota.ErrCodeConflict, "已有 GitHub 同步任务正在进行中", ""))
		return
	}

	var notesOverride *string
	if body.Notes != nil {
		copied := strings.TrimSpace(*body.Notes)
		notesOverride = &copied
	}

	go s.runGitHubSyncJob(ctx, job.ID, repo, tag, channel, platform, arch, source, proxyPrefix, notesOverride)

	writeJSON(writer, http.StatusAccepted, map[string]any{
		"active": true,
		"job":    job,
	})
}

func (s *Server) handleGitHubSyncStatus(writer http.ResponseWriter, _ *http.Request) {
	active, job := s.ghSync.snapshot()
	writeJSON(writer, http.StatusOK, map[string]any{
		"active": active,
		"job":    job,
	})
}

func (s *Server) handleCancelGitHubSync(writer http.ResponseWriter, _ *http.Request) {
	job, canceled := s.ghSync.cancelActive()
	writeJSON(writer, http.StatusOK, map[string]any{
		"canceled": canceled,
		"job":      job,
	})
}

func (s *Server) runGitHubSyncJob(
	ctx context.Context,
	jobID, repo, tag, channel, platform, arch, source, proxyPrefix string,
	notesOverride *string,
) {
	fail := func(err error) {
		state := "failed"
		msg := err.Error()
		if errors.Is(err, context.Canceled) || ctx.Err() == context.Canceled {
			state = "canceled"
			msg = "同步任务已取消"
		}
		s.ghSync.update(jobID, func(job *githubSyncJob) {
			job.State = state
			job.Stage = state
			job.Message = msg
			job.Error = msg
			job.SpeedBytesPerSec = 0
			job.FinishedAt = time.Now().UTC().Format(time.RFC3339)
		})
	}

	release, err := s.resolveGitHubReleaseForSync(ctx, repo, tag, platform, arch, source, proxyPrefix)
	if err != nil {
		fail(fmt.Errorf("读取 Release 信息失败：%w", err))
		return
	}
	if !release.Ready || release.ArtifactName == "" || release.artifactURL == "" {
		fail(fmt.Errorf("Release %s 缺少配对的签名安装包（*-setup.exe 与 .sig）", release.TagName))
		return
	}
	if !s.isAllowedGitHubDownloadURL(release.artifactURL) {
		fail(errors.New("安装包下载地址不在允许的 GitHub 域名白名单内"))
		return
	}
	if release.inlineSignature == "" && !s.isAllowedGitHubDownloadURL(release.signatureURL) {
		fail(errors.New("签名文件下载地址不在允许的 GitHub 域名白名单内"))
		return
	}

	s.ghSync.update(jobID, func(job *githubSyncJob) {
		job.Source = release.Source
		job.Tag = release.TagName
		job.Version = release.Version
		job.ArtifactName = release.ArtifactName
		job.TotalBytes = release.ArtifactSize
		job.Stage = "downloading_sig"
		job.Message = fmt.Sprintf("正在拉取签名文件 %s...", release.SignatureName)
	})

	tmpDir, err := os.MkdirTemp("", "boomflow-gh-sync-*")
	if err != nil {
		fail(fmt.Errorf("创建临时目录失败：%w", err))
		return
	}
	defer os.RemoveAll(tmpDir)

	sigPath := filepath.Join(tmpDir, release.SignatureName)
	var sigSize int64
	var sigSHA string
	if release.inlineSignature != "" {
		rawSig := []byte(release.inlineSignature)
		if err := os.WriteFile(sigPath, rawSig, 0o600); err != nil {
			fail(fmt.Errorf("写入签名文件失败：%w", err))
			return
		}
		sum := sha256.Sum256(rawSig)
		sigSize = int64(len(rawSig))
		sigSHA = hex.EncodeToString(sum[:])
	} else {
		sigSize, sigSHA, err = s.downloadGitHubAsset(ctx, jobID, release.signatureURL, proxyPrefix, sigPath, maxGitHubSignatureBytes, false)
		if err != nil {
			fail(fmt.Errorf("下载签名文件失败：%w", err))
			return
		}
	}

	s.ghSync.update(jobID, func(job *githubSyncJob) {
		job.Stage = "downloading_artifact"
		job.Message = fmt.Sprintf("正在下载 %s...", release.ArtifactName)
		job.DownloadedBytes = 0
		job.TotalBytes = release.ArtifactSize
		job.SpeedBytesPerSec = 0
	})

	artifactPath := filepath.Join(tmpDir, release.ArtifactName)
	artifactSize, artifactSHA, err := s.downloadGitHubAsset(ctx, jobID, release.artifactURL, proxyPrefix, artifactPath, s.config.MaxUploadSize, true)
	if err != nil {
		fail(fmt.Errorf("下载安装包失败：%w", err))
		return
	}

	s.ghSync.update(jobID, func(job *githubSyncJob) {
		job.Stage = "importing"
		job.Message = "正在校验分片并写入 OTA 仓库..."
		job.DownloadedBytes = artifactSize
		job.TotalBytes = artifactSize
		job.SpeedBytesPerSec = 0
	})

	artifactUploadID, err := s.ingestLocalFileToOTA(ctx, channel, platform, arch, release.Version, release.ArtifactName, artifactPath, artifactSize, artifactSHA)
	if err != nil {
		fail(fmt.Errorf("导入安装包失败：%w", err))
		return
	}
	sigUploadID, err := s.ingestLocalFileToOTA(ctx, channel, platform, arch, release.Version, release.SignatureName, sigPath, sigSize, sigSHA)
	if err != nil {
		fail(fmt.Errorf("导入签名文件失败：%w", err))
		return
	}

	notes := release.Body
	if notesOverride != nil {
		notes = *notesOverride
	}

	s.ghSync.update(jobID, func(job *githubSyncJob) {
		job.Stage = "publishing"
		job.Message = fmt.Sprintf("正在原子发布 v%s 到 %s/%s/%s...", release.Version, channel, platform, arch)
	})

	published, err := s.ota.PublishRelease(ota.PublishReleaseRequest{
		Channel:   channel,
		Platform:  platform,
		Arch:      arch,
		Version:   release.Version,
		Notes:     notes,
		UploadIDs: []string{artifactUploadID, sigUploadID},
	})
	if err != nil {
		fail(fmt.Errorf("发布失败：%w", err))
		return
	}

	s.ghSync.update(jobID, func(job *githubSyncJob) {
		job.State = "succeeded"
		job.Stage = "done"
		job.Version = published.Version
		job.Message = fmt.Sprintf("已同步并发布 v%s 到 %s/%s/%s", published.Version, published.Channel, published.Platform, published.Arch)
		job.Error = ""
		job.FinishedAt = time.Now().UTC().Format(time.RFC3339)
	})
}

func (s *Server) downloadGitHubAsset(
	ctx context.Context,
	jobID, directURL, proxyPrefix, destPath string,
	maxBytes int64,
	trackProgress bool,
) (int64, string, error) {
	type attempt struct {
		url     string
		proxied bool
	}
	attempts := []attempt{{url: directURL, proxied: false}}
	if proxyPrefix != "" {
		attempts = []attempt{
			{url: applyGitHubProxy(directURL, proxyPrefix), proxied: true},
			{url: directURL, proxied: false},
		}
	}

	var lastErr error
	for idx, item := range attempts {
		if idx > 0 && trackProgress {
			s.ghSync.update(jobID, func(job *githubSyncJob) {
				job.Message = fmt.Sprintf("加速代理下载失败，已回退直连 GitHub 下载 %s...", job.ArtifactName)
				job.DownloadedBytes = 0
				job.SpeedBytesPerSec = 0
			})
		}
		size, sum, err := s.streamDownloadFile(ctx, jobID, item.url, destPath, maxBytes, trackProgress)
		if err == nil {
			return size, sum, nil
		}
		lastErr = err
		if errors.Is(err, context.Canceled) || ctx.Err() != nil {
			return 0, "", err
		}
	}
	return 0, "", lastErr
}

func (s *Server) streamDownloadFile(
	ctx context.Context,
	jobID, rawURL, destPath string,
	maxBytes int64,
	trackProgress bool,
) (int64, string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return 0, "", err
	}
	req.Header.Set("User-Agent", "BoomFlow-OTA-Server")
	req.Header.Set("Accept", "application/octet-stream")

	client := newGitHubHTTPClient(15 * time.Minute)
	resp, err := client.Do(req)
	if err != nil {
		return 0, "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return 0, "", fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	if resp.ContentLength > 0 && resp.ContentLength > maxBytes {
		return 0, "", fmt.Errorf("file size %d exceeds limit %d", resp.ContentLength, maxBytes)
	}

	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return 0, "", err
	}
	defer out.Close()

	hasher := sha256.New()
	reader := io.LimitReader(resp.Body, maxBytes+1)
	buf := make([]byte, 64*1024)
	var written int64
	startedAt := time.Now()
	lastReport := time.Time{}

	if trackProgress && resp.ContentLength > 0 {
		s.ghSync.update(jobID, func(job *githubSyncJob) {
			job.TotalBytes = resp.ContentLength
		})
	}

	for {
		n, readErr := reader.Read(buf)
		if n > 0 {
			written += int64(n)
			if written > maxBytes {
				return 0, "", fmt.Errorf("file exceeds size limit %d", maxBytes)
			}
			chunk := buf[:n]
			if _, writeErr := out.Write(chunk); writeErr != nil {
				return 0, "", writeErr
			}
			_, _ = hasher.Write(chunk)

			if trackProgress && time.Since(lastReport) >= 150*time.Millisecond {
				elapsed := time.Since(startedAt).Seconds()
				if elapsed < 0.05 {
					elapsed = 0.05
				}
				speed := int64(float64(written) / elapsed)
				currentWritten := written
				s.ghSync.update(jobID, func(job *githubSyncJob) {
					job.DownloadedBytes = currentWritten
					job.SpeedBytesPerSec = speed
				})
				lastReport = time.Now()
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return 0, "", readErr
		}
	}

	return written, hex.EncodeToString(hasher.Sum(nil)), nil
}

func (s *Server) ingestLocalFileToOTA(
	ctx context.Context,
	channel, platform, arch, version, filename, filePath string,
	size int64,
	fileSHA string,
) (string, error) {
	initResp, err := s.ota.InitUpload(ota.InitUploadRequest{
		Channel:  channel,
		Platform: platform,
		Arch:     arch,
		Version:  version,
		Filename: filename,
		Size:     size,
		SHA256:   fileSHA,
	})
	if err != nil {
		return "", err
	}

	chunkSize := initResp.ChunkSize
	if chunkSize <= 0 {
		chunkSize = s.config.ChunkSize
	}
	if chunkSize <= 0 {
		chunkSize = 4 * 1024 * 1024
	}

	file, err := os.Open(filePath)
	if err != nil {
		return "", err
	}
	defer file.Close()

	offset := initResp.Offset
	if offset > 0 {
		if _, err := file.Seek(offset, io.SeekStart); err != nil {
			return "", err
		}
	}

	buf := make([]byte, chunkSize)
	for offset < size {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		toRead := chunkSize
		if remaining := size - offset; remaining < toRead {
			toRead = remaining
		}
		n, readErr := io.ReadFull(file, buf[:toRead])
		if readErr != nil && readErr != io.ErrUnexpectedEOF {
			return "", readErr
		}
		if n == 0 {
			break
		}
		chunk := bytes.Clone(buf[:n])
		sum := sha256.Sum256(chunk)
		resp, uploadErr := s.ota.UploadChunk(ota.UploadChunkRequest{
			UploadID:    initResp.UploadID,
			Start:       offset,
			End:         offset + int64(n) - 1,
			Total:       size,
			ChunkSHA256: hex.EncodeToString(sum[:]),
			Data:        chunk,
		})
		if uploadErr != nil {
			return "", uploadErr
		}
		offset = resp.Offset
	}

	if _, err := s.ota.CompleteUpload(initResp.UploadID); err != nil {
		return "", err
	}
	return initResp.UploadID, nil
}

func newSyncJobID() string {
	var raw [8]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return strconv.FormatInt(time.Now().UnixNano(), 16)
	}
	return hex.EncodeToString(raw[:])
}
