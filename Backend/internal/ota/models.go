package ota

import "time"

type ServiceConfig struct {
	DataDir       string
	PublicBaseURL string
	ChunkSize     int64
	MaxUploadSize int64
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
	UploadIDs []string `json:"uploadIds"`
}

type ReleaseRecord struct {
	Channel     string    `json:"channel"`
	Platform    string    `json:"platform"`
	Arch        string    `json:"arch"`
	Version     string    `json:"version"`
	Files       []string  `json:"files"`
	PublishedAt time.Time `json:"publishedAt"`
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
	Channel      string    `json:"channel"`
	Platform     string    `json:"platform"`
	Arch         string    `json:"arch"`
	Version      string    `json:"version"`
	PublishedAt  time.Time `json:"publishedAt"`
	LatestYmlURL string    `json:"latestYmlUrl"`
	Files        []string  `json:"files"`
}
