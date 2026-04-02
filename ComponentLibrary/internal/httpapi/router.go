package httpapi

import (
	"crypto/subtle"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"

	"boomflow/component-library/internal/config"
	"boomflow/component-library/internal/model"
	"boomflow/component-library/internal/service"
)

type Server struct {
	config  config.Config
	service *service.ComponentService
}

func NewRouter(cfg config.Config, svc *service.ComponentService) http.Handler {
	s := &Server{config: cfg, service: svc}
	r := chi.NewRouter()
	r.Use(middleware.Recoverer)
	r.Use(s.corsMiddleware)

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	})

	// Public API
	r.Get("/api/components", s.handleSearchComponents)
	r.Get("/api/components/{id}", s.handleGetComponent)
	r.Get("/api/files/{fileId}/download", s.handleDownloadFile)
	r.Get("/api/categories", s.handleListCategories)

	// Admin dashboard
	r.Get("/admin", s.handleAdminDashboard)

	// Admin API
	r.Route("/api/admin", func(r chi.Router) {
		r.Use(s.adminAuthMiddleware)

		r.Post("/components", s.handleCreateComponent)
		r.Put("/components/{id}", s.handleUpdateComponent)
		r.Delete("/components/{id}", s.handleDeleteComponent)

		r.Post("/components/{id}/files", s.handleUploadFile)
		r.Delete("/files/{fileId}", s.handleDeleteFile)

		r.Post("/components/{id}/params", s.handleSetParams)

		r.Post("/import/csv", s.handleImportCSV)

		r.Post("/categories", s.handleCreateCategory)
		r.Put("/categories/{id}", s.handleUpdateCategory)
		r.Delete("/categories/{id}", s.handleDeleteCategory)
	})

	return r
}

func (s *Server) corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		if r.Method == "OPTIONS" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) adminAuthMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader := strings.TrimSpace(r.Header.Get("Authorization"))
		const bearerPrefix = "Bearer "
		if !strings.HasPrefix(strings.ToLower(authHeader), strings.ToLower(bearerPrefix)) {
			writeAPIError(w, http.StatusUnauthorized, model.NewError(model.ErrCodeUnauthorized, "Missing admin token", ""))
			return
		}
		token := strings.TrimSpace(authHeader[len(bearerPrefix):])
		if token == "" || subtle.ConstantTimeCompare([]byte(token), []byte(s.config.AdminToken)) != 1 {
			writeAPIError(w, http.StatusUnauthorized, model.NewError(model.ErrCodeUnauthorized, "Invalid admin token", ""))
			return
		}
		next.ServeHTTP(w, r)
	})
}

// --- Public handlers ---

func (s *Server) handleSearchComponents(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	params := model.SearchParams{
		Query:        strings.TrimSpace(q.Get("q")),
		Manufacturer: strings.TrimSpace(q.Get("manufacturer")),
		Status:       strings.TrimSpace(q.Get("status")),
		Page:         intParam(q.Get("page"), 1),
		PerPage:      intParam(q.Get("per_page"), 20),
	}
	if catID := strings.TrimSpace(q.Get("category_id")); catID != "" {
		if id, err := strconv.ParseInt(catID, 10, 64); err == nil {
			params.CategoryID = &id
		}
	}

	result, err := s.service.Search(params)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleGetComponent(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid component ID", ""))
		return
	}
	comp, err := s.service.GetByID(id)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, comp)
}

func (s *Server) handleDownloadFile(w http.ResponseWriter, r *http.Request) {
	fileID, err := strconv.ParseInt(chi.URLParam(r, "fileId"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid file ID", ""))
		return
	}
	f, absPath, err := s.service.GetFile(fileID)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	file, err := os.Open(absPath)
	if err != nil {
		writeAPIError(w, http.StatusInternalServerError, model.NewError(model.ErrCodeInternal, "Failed to open file", err.Error()))
		return
	}
	defer file.Close()

	w.Header().Set("Content-Disposition", "attachment; filename=\""+f.OriginalName+"\"")
	w.Header().Set("X-File-SHA256", f.SHA256)
	stat, _ := file.Stat()
	http.ServeContent(w, r, f.OriginalName, stat.ModTime(), file)
}

func (s *Server) handleListCategories(w http.ResponseWriter, _ *http.Request) {
	cats, err := s.service.ListCategories()
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"categories": cats})
}

// --- Admin handlers ---

func (s *Server) handleCreateComponent(w http.ResponseWriter, r *http.Request) {
	var comp model.Component
	if err := decodeJSONBody(r, &comp); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	if err := s.service.Create(&comp); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, comp)
}

func (s *Server) handleUpdateComponent(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid component ID", ""))
		return
	}
	var comp model.Component
	if err := decodeJSONBody(r, &comp); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	comp.ID = id
	if err := s.service.Update(&comp); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, comp)
}

func (s *Server) handleDeleteComponent(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid component ID", ""))
		return
	}
	if err := s.service.Delete(id); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleUploadFile(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid component ID", ""))
		return
	}
	if err := r.ParseMultipartForm(s.config.MaxUploadSize); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Failed to parse form", err.Error()))
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Missing file field", err.Error()))
		return
	}
	defer file.Close()

	fileType := strings.TrimSpace(r.FormValue("file_type"))
	if fileType == "" {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeValidation, "Missing file_type field", ""))
		return
	}

	result, err := s.service.UploadFile(id, fileType, header.Filename, file)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, result)
}

func (s *Server) handleDeleteFile(w http.ResponseWriter, r *http.Request) {
	fileID, err := strconv.ParseInt(chi.URLParam(r, "fileId"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid file ID", ""))
		return
	}
	if err := s.service.DeleteFile(fileID); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleSetParams(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid component ID", ""))
		return
	}
	var params map[string]string
	if err := decodeJSONBody(r, &params); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	if err := s.service.SetParams(id, params); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleImportCSV(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(s.config.MaxUploadSize); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Failed to parse form", err.Error()))
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Missing file field", err.Error()))
		return
	}
	defer file.Close()

	result, err := s.service.ImportCSV(file)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func (s *Server) handleCreateCategory(w http.ResponseWriter, r *http.Request) {
	var cat model.Category
	if err := decodeJSONBody(r, &cat); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	if err := s.service.CreateCategory(&cat); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, cat)
}

func (s *Server) handleUpdateCategory(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid category ID", ""))
		return
	}
	var cat model.Category
	if err := decodeJSONBody(r, &cat); err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	cat.ID = id
	if err := s.service.UpdateCategory(&cat); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, cat)
}

func (s *Server) handleDeleteCategory(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil {
		writeAPIError(w, http.StatusBadRequest, model.NewError(model.ErrCodeBadRequest, "Invalid category ID", ""))
		return
	}
	if err := s.service.DeleteCategory(id); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// --- Helpers ---

func decodeJSONBody(r *http.Request, target any) error {
	defer r.Body.Close()
	decoder := json.NewDecoder(io.LimitReader(r.Body, 8*1024*1024))
	return decoder.Decode(target)
}

func writeServiceError(w http.ResponseWriter, err error) {
	if apiErr, ok := err.(*model.Error); ok {
		statusCode := http.StatusInternalServerError
		switch apiErr.Code {
		case model.ErrCodeValidation, model.ErrCodeBadRequest:
			statusCode = http.StatusBadRequest
		case model.ErrCodeUnauthorized:
			statusCode = http.StatusUnauthorized
		case model.ErrCodeNotFound:
			statusCode = http.StatusNotFound
		case model.ErrCodeConflict:
			statusCode = http.StatusConflict
		}
		writeAPIError(w, statusCode, apiErr)
		return
	}
	writeAPIError(w, http.StatusInternalServerError, model.NewError(model.ErrCodeInternal, "Internal server error", err.Error()))
}

func writeAPIError(w http.ResponseWriter, statusCode int, apiErr *model.Error) {
	writeJSON(w, statusCode, map[string]any{"ok": false, "error": apiErr})
}

func writeJSON(w http.ResponseWriter, statusCode int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(statusCode)
	_ = json.NewEncoder(w).Encode(payload)
}

func intParam(value string, fallback int) int {
	if v, err := strconv.Atoi(strings.TrimSpace(value)); err == nil && v > 0 {
		return v
	}
	return fallback
}
