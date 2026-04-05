package ota

import "time"

const (
	ReleaseKindResource = "resource"
	ReleaseKindApp      = "app"
)

type ServiceConfig struct {
	DataDir         string
	PublicBaseURL   string
	DownloadBaseURL string
	ChunkSize       int64
	MaxUploadSize   int64
}

type InitUploadRequest struct {
	Channel  string `json:"channel"`
	Platform string `json:"platform"`
	Arch     string `json:"arch"`
	Version  string `json:"version"`
	Filename string `json:"filename"`
	Size     int64  `json:"size"`
	SHA256   string `json:"sha256"`
}

type InitUploadResponse struct {
	UploadID  string `json:"uploadId"`
	ChunkSize int64  `json:"chunkSize"`
	Offset    int64  `json:"offset"`
}

type UploadChunkRequest struct {
	UploadID    string
	Start       int64
	End         int64
	Total       int64
	ChunkSHA256 string
	Data        []byte
}

type UploadChunkResponse struct {
	Offset int64 `json:"offset"`
}

type CompleteUploadResponse struct {
	UploadID string `json:"uploadId"`
	Offset   int64  `json:"offset"`
	Complete bool   `json:"complete"`
}

type PublishReleaseRequest struct {
	Channel   string   `json:"channel"`
	Platform  string   `json:"platform"`
	Arch      string   `json:"arch"`
	Version   string   `json:"version"`
	Notes     string   `json:"notes,omitempty"`
	UploadIDs []string `json:"uploadIds"`
}

type ReleaseRecord struct {
	Kind             string    `json:"kind"`
	Channel          string    `json:"channel"`
	Platform         string    `json:"platform"`
	Arch             string    `json:"arch"`
	Version          string    `json:"version"`
	Files            []string  `json:"files"`
	Notes            string    `json:"notes,omitempty"`
	UpdaterArtifact  string    `json:"updaterArtifact,omitempty"`
	UpdaterSignature string    `json:"updaterSignature,omitempty"`
	PublishedAt      time.Time `json:"publishedAt"`
}

type UploadRecord struct {
	ID          string     `json:"id"`
	Channel     string     `json:"channel"`
	Platform    string     `json:"platform"`
	Arch        string     `json:"arch"`
	Version     string     `json:"version"`
	Filename    string     `json:"filename"`
	Size        int64      `json:"size"`
	SHA256      string     `json:"sha256"`
	Offset      int64      `json:"offset"`
	TempPath    string     `json:"tempPath"`
	CreatedAt   time.Time  `json:"createdAt"`
	UpdatedAt   time.Time  `json:"updatedAt"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

type LatestReleaseResponse struct {
	Kind            string    `json:"kind"`
	Channel         string    `json:"channel"`
	Platform        string    `json:"platform"`
	Arch            string    `json:"arch"`
	Version         string    `json:"version"`
	PublishedAt     time.Time `json:"publishedAt"`
	LatestYmlURL    string    `json:"latestYmlUrl,omitempty"`
	FeedURLTemplate string    `json:"feedUrlTemplate,omitempty"`
	Files           []string  `json:"files"`
}

type TauriUpdateResponse struct {
	Version   string `json:"version"`
	URL       string `json:"url"`
	Signature string `json:"signature"`
	Notes     string `json:"notes,omitempty"`
	PubDate   string `json:"pub_date,omitempty"`
}
