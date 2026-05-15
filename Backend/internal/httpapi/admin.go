package httpapi

import (
	_ "embed"
	"net/http"

	"boomflow/backend/internal/ota"
)

//go:embed admin.html
var adminHTML []byte

func (s *Server) handleAdminDashboard(writer http.ResponseWriter, _ *http.Request) {
	writer.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = writer.Write(adminHTML)
}

func (s *Server) handleListReleases(writer http.ResponseWriter, _ *http.Request) {
	releases := s.ota.ListReleases()
	writeJSON(writer, http.StatusOK, map[string]any{
		"releases": releases,
	})
}

func (s *Server) handleTelemetrySummary(writer http.ResponseWriter, _ *http.Request) {
	writeJSON(writer, http.StatusOK, s.ota.TelemetrySummary())
}

type updateVersionRequest struct {
	Channel    string `json:"channel"`
	Platform   string `json:"platform"`
	Arch       string `json:"arch"`
	NewVersion string `json:"newVersion"`
}

type deleteReleaseRequest struct {
	Channel  string `json:"channel"`
	Platform string `json:"platform"`
	Arch     string `json:"arch"`
}

func (s *Server) handleDeleteRelease(writer http.ResponseWriter, request *http.Request) {
	var body deleteReleaseRequest
	if err := decodeJSONBody(request, &body); err != nil {
		writeAPIError(writer, http.StatusBadRequest, ota.NewError(ota.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	if err := s.ota.DeleteRelease(body.Channel, body.Platform, body.Arch); err != nil {
		writeServiceError(writer, err)
		return
	}
	writeJSON(writer, http.StatusOK, map[string]any{"ok": true})
}

func (s *Server) handleUpdateReleaseVersion(writer http.ResponseWriter, request *http.Request) {
	var body updateVersionRequest
	if err := decodeJSONBody(request, &body); err != nil {
		writeAPIError(writer, http.StatusBadRequest, ota.NewError(ota.ErrCodeBadRequest, "Invalid request body", err.Error()))
		return
	}
	release, err := s.ota.UpdateReleaseVersion(body.Channel, body.Platform, body.Arch, body.NewVersion)
	if err != nil {
		writeServiceError(writer, err)
		return
	}
	writeJSON(writer, http.StatusOK, release)
}
