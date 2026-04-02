package model

import "time"

type Category struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	ParentID *int64 `json:"parentId,omitempty"`
	Sort     int    `json:"sortOrder"`
}

type Component struct {
	ID           int64              `json:"id"`
	PartNumber   string             `json:"partNumber"`
	Description  string             `json:"description"`
	CategoryID   *int64             `json:"categoryId,omitempty"`
	Category     *Category          `json:"category,omitempty"`
	Manufacturer string             `json:"manufacturer"`
	PackageType  string             `json:"packageType"`
	Value        string             `json:"value"`
	DatasheetURL string             `json:"datasheetUrl"`
	Status       string             `json:"status"`
	Files        []ComponentFile    `json:"files,omitempty"`
	Params       map[string]string  `json:"params,omitempty"`
	CreatedAt    time.Time          `json:"createdAt"`
	UpdatedAt    time.Time          `json:"updatedAt"`
}

type ComponentFile struct {
	ID           int64     `json:"id"`
	ComponentID  int64     `json:"componentId"`
	FileType     string    `json:"fileType"`
	OriginalName string    `json:"originalName"`
	StoredPath   string    `json:"-"`
	FileSize     int64     `json:"fileSize"`
	SHA256       string    `json:"sha256"`
	UploadedAt   time.Time `json:"uploadedAt"`
}

type ComponentParam struct {
	ID          int64  `json:"id"`
	ComponentID int64  `json:"componentId"`
	ParamName   string `json:"paramName"`
	ParamValue  string `json:"paramValue"`
}

type SearchParams struct {
	Query        string
	CategoryID   *int64
	Manufacturer string
	Status       string
	Page         int
	PerPage      int
}

type SearchResult struct {
	Items   []Component `json:"items"`
	Total   int64       `json:"total"`
	Page    int         `json:"page"`
	PerPage int         `json:"perPage"`
}
