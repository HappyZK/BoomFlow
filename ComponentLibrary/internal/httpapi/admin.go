package httpapi

import (
	_ "embed"
	"net/http"
)

//go:embed admin.html
var adminHTML []byte

func (s *Server) handleAdminDashboard(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write(adminHTML)
}
