// BoomFlow native Cadence TCP bridge server.
//
// Zero-dependency replacement for:
//   - Cadence/allegro/tcp_bridge_server.js   (--mode allegro)
//   - Cadence/capture/capture_router_server.js (--mode capture)
//
// Communicates with Allegro SKILL (ipcBeginProcess) or OrCAD Capture Tcl
// (bidirectional pipe) over stdin/stdout, while exposing an authenticated
// localhost TCP JSON-lines endpoint for BoomFlow Desktop.
package main

import (
	"bufio"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	bridgeHMACKey          = "boomflow-bridge-hmac-v1-9f3a7c2e8d1b"
	allegroBridgeSignature = "boomflow-allegro-bridge"
	captureBridgeSignature = "boomflow-capture-bridge"

	defaultAllegroPortStart = 8331
	defaultAllegroPortEnd   = 8345
	defaultCapturePort      = 8330
	defaultTimeoutMs        = 45000
	minTimeoutMs            = 200
)

type config struct {
	mode       string
	instanceID string
	designName string
	port       int
	portStart  int
	portEnd    int
	verbose    bool
}

type incomingRequest struct {
	ID      string          `json:"id"`
	Command string          `json:"command"`
	Params  json.RawMessage `json:"params"`
	Timeout *float64        `json:"timeout"`
	HMAC    string          `json:"hmac"`
}

type clientConn struct {
	conn net.Conn
	wmu  sync.Mutex
}

func (c *clientConn) writeJSON(v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	b = append(b, '\n')
	return c.writeRawLine(b)
}

func (c *clientConn) writeRawLine(line []byte) error {
	c.wmu.Lock()
	defer c.wmu.Unlock()
	if len(line) == 0 || line[len(line)-1] != '\n' {
		buf := make([]byte, len(line)+1)
		copy(buf, line)
		buf[len(line)] = '\n'
		line = buf
	}
	_, err := c.conn.Write(line)
	return err
}

func (c *clientConn) close() {
	_ = c.conn.Close()
}

func generateChallenge() (string, error) {
	var buf [16]byte
	if _, err := rand.Read(buf[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf[:]), nil
}

func computeHMAC(challenge string) string {
	mac := hmac.New(sha256.New, []byte(bridgeHMACKey))
	_, _ = mac.Write([]byte(challenge))
	return hex.EncodeToString(mac.Sum(nil))
}

func verifyHMAC(challenge, candidate string) bool {
	if candidate == "" {
		return false
	}
	expected := computeHMAC(challenge)
	return hmac.Equal([]byte(strings.ToLower(candidate)), []byte(expected))
}

func resolveTimeout(raw *float64) time.Duration {
	if raw == nil {
		return defaultTimeoutMs * time.Millisecond
	}
	ms := int64(*raw)
	if ms < minTimeoutMs {
		ms = minTimeoutMs
	}
	return time.Duration(ms) * time.Millisecond
}

func envInt(name string, fallback int) int {
	v := strings.TrimSpace(os.Getenv(name))
	if v == "" {
		return fallback
	}
	n, err := strconv.Atoi(v)
	if err != nil || n <= 0 {
		return fallback
	}
	return n
}

func parseFlags(args []string) (config, error) {
	fs := flag.NewFlagSet("boomflow_bridge_server", flag.ContinueOnError)
	fs.SetOutput(io.Discard)

	var cfg config
	fs.StringVar(&cfg.mode, "mode", "allegro", "bridge mode: allegro or capture")
	fs.StringVar(&cfg.instanceID, "instance-id", "", "bridge instance identifier")
	fs.StringVar(&cfg.designName, "design-name", "", "initial Allegro design name")
	fs.IntVar(&cfg.port, "port", 0, "TCP port (capture mode)")
	fs.IntVar(&cfg.portStart, "port-start", 0, "TCP port pool start (allegro mode)")
	fs.IntVar(&cfg.portEnd, "port-end", 0, "TCP port pool end (allegro mode)")
	fs.BoolVar(&cfg.verbose, "verbose", false, "enable verbose stderr logs")

	if err := fs.Parse(args); err != nil {
		return cfg, err
	}

	cfg.mode = strings.ToLower(strings.TrimSpace(cfg.mode))
	if cfg.mode == "" {
		cfg.mode = "allegro"
	}
	if cfg.mode != "allegro" && cfg.mode != "capture" {
		return cfg, fmt.Errorf("unsupported mode %q (expected allegro or capture)", cfg.mode)
	}
	cfg.instanceID = strings.TrimSpace(cfg.instanceID)
	cfg.designName = strings.TrimSpace(cfg.designName)

	if cfg.mode == "allegro" {
		if cfg.instanceID == "" {
			cfg.instanceID = fmt.Sprintf("bridge-instance-%d", os.Getpid())
		}
		if cfg.designName == "" {
			cfg.designName = "unnamed.brd"
		}
		if cfg.portStart <= 0 {
			cfg.portStart = envInt("BOOMFLOW_TCP_PORT_START", defaultAllegroPortStart)
		}
		if cfg.portEnd <= 0 {
			cfg.portEnd = envInt("BOOMFLOW_TCP_PORT_END", defaultAllegroPortEnd)
		}
		if cfg.portEnd < cfg.portStart {
			cfg.portEnd = cfg.portStart
		}
	} else {
		if cfg.instanceID == "" {
			cfg.instanceID = fmt.Sprintf("capture-router-%d", os.Getpid())
		}
		if cfg.port <= 0 {
			cfg.port = envInt("BOOMFLOW_CAPTURE_TCP_PORT", defaultCapturePort)
		}
	}
	return cfg, nil
}

// =============================================================================
// Allegro Mode
// =============================================================================

type allegroPending struct {
	client   *clientConn
	deadline time.Time
}

type allegroServer struct {
	cfg        config
	stdin      io.Reader
	stdout     io.Writer
	stderr     io.Writer
	stdoutMu   sync.Mutex
	listener   net.Listener
	activePort int

	mu                 sync.Mutex
	resolvedDesignName string
	pending            map[string]*allegroPending
	shuttingDown       bool
	stopCh             chan struct{}
	stopOnce           sync.Once
}

func newAllegroServer(cfg config, stdin io.Reader, stdout, stderr io.Writer) *allegroServer {
	return &allegroServer{
		cfg:     cfg,
		stdin:   stdin,
		stdout:  stdout,
		stderr:  stderr,
		pending: make(map[string]*allegroPending),
		stopCh:  make(chan struct{}),
	}
}

func (s *allegroServer) logVerbose(format string, args ...any) {
	if s.cfg.verbose {
		_, _ = fmt.Fprintf(s.stderr, "[tcp-bridge] "+format+"\n", args...)
	}
}

func (s *allegroServer) logError(format string, args ...any) {
	_, _ = fmt.Fprintf(s.stderr, "[tcp-bridge] "+format+"\n", args...)
}

func (s *allegroServer) writeStdout(line string) {
	s.stdoutMu.Lock()
	defer s.stdoutMu.Unlock()
	_, _ = io.WriteString(s.stdout, line)
}

func (s *allegroServer) displayDesignName() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.resolvedDesignName != "" {
		return s.resolvedDesignName
	}
	norm := strings.TrimSpace(s.cfg.designName)
	if norm != "" {
		return norm
	}
	return "unnamed.brd"
}

func (s *allegroServer) bind() error {
	for port := s.cfg.portStart; port <= s.cfg.portEnd; port++ {
		ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
		if err != nil {
			continue
		}
		s.listener = ln
		s.activePort = ln.Addr().(*net.TCPAddr).Port
		return nil
	}
	s.logError("no available port in pool (%d-%d)", s.cfg.portStart, s.cfg.portEnd)
	return errors.New("no available port in pool")
}

func (s *allegroServer) shutdown() {
	s.stopOnce.Do(func() {
		s.mu.Lock()
		s.shuttingDown = true
		conns := make([]*clientConn, 0, len(s.pending))
		for id, p := range s.pending {
			conns = append(conns, p.client)
			delete(s.pending, id)
		}
		s.mu.Unlock()

		close(s.stopCh)
		if s.listener != nil {
			_ = s.listener.Close()
		}
		for _, c := range conns {
			c.close()
		}
	})
}

func (s *allegroServer) run() error {
	if err := s.bind(); err != nil {
		return err
	}

	s.writeStdout(fmt.Sprintf("READY:%d\n", s.activePort))
	s.logVerbose("listening %d", s.activePort)

	go s.timeoutLoop()
	go s.stdinLoop()

	for {
		conn, err := s.listener.Accept()
		if err != nil {
			select {
			case <-s.stopCh:
				return nil
			default:
				s.logError("accept error: %v", err)
				return nil
			}
		}
		go s.handleConn(conn)
	}
}

func (s *allegroServer) handleConn(rawConn net.Conn) {
	client := &clientConn{conn: rawConn}
	defer func() {
		client.close()
		s.cleanupConn(client)
	}()

	challenge, err := generateChallenge()
	if err != nil {
		return
	}
	if err := client.writeJSON(map[string]string{"challenge": challenge}); err != nil {
		return
	}

	authenticated := false
	reader := bufio.NewReaderSize(rawConn, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			if keepOpen := s.handleClientLine(client, challenge, &authenticated, trimmed); !keepOpen {
				return
			}
		}
		if err != nil {
			return
		}
	}
}

func (s *allegroServer) handleClientLine(client *clientConn, challenge string, authenticated *bool, line string) bool {
	var req incomingRequest
	if err := json.Unmarshal([]byte(line), &req); err != nil {
		_ = client.writeJSON(map[string]any{
			"id":      "parse-error",
			"error":   "PARSE_ERROR",
			"message": err.Error(),
		})
		return true
	}

	reqID := strings.TrimSpace(req.ID)
	command := strings.TrimSpace(req.Command)
	if reqID == "" || command == "" {
		idOut := reqID
		if idOut == "" {
			idOut = "unknown"
		}
		_ = client.writeJSON(map[string]any{
			"id":      idOut,
			"error":   "INVALID_REQUEST",
			"message": "Missing id or command",
		})
		return true
	}

	if !*authenticated {
		if !verifyHMAC(challenge, req.HMAC) {
			_ = client.writeJSON(map[string]any{
				"id":      reqID,
				"error":   "AUTH_FAILED",
				"message": "Challenge-response authentication failed",
			})
			return false
		}
		*authenticated = true
		s.logVerbose("client authenticated")
	}

	if strings.EqualFold(command, "ping") {
		_ = client.writeJSON(map[string]any{
			"id":     reqID,
			"status": "OK",
			"result": map[string]any{
				"pong":       true,
				"bridge":     allegroBridgeSignature,
				"port":       s.activePort,
				"instanceId": s.cfg.instanceID,
				"nodePid":    os.Getpid(),
				"designName": s.displayDesignName(),
			},
		})
		return true
	}

	timeout := resolveTimeout(req.Timeout)
	s.mu.Lock()
	if s.shuttingDown {
		s.mu.Unlock()
		return false
	}
	s.pending[reqID] = &allegroPending{
		client:   client,
		deadline: time.Now().Add(timeout),
	}
	s.mu.Unlock()

	s.logVerbose("request %s", reqID)
	s.writeStdout(fmt.Sprintf("REQUEST:%s:%s\n", reqID, command))
	return true
}

func (s *allegroServer) cleanupConn(client *clientConn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, p := range s.pending {
		if p.client == client {
			delete(s.pending, id)
		}
	}
}

func (s *allegroServer) stdinLoop() {
	defer s.shutdown()
	reader := bufio.NewReaderSize(s.stdin, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			s.handleStdinLine(trimmed)
		}
		if err != nil {
			s.logVerbose("stdin closed")
			return
		}
	}
}

func (s *allegroServer) handleStdinLine(line string) {
	if line == "SHUTDOWN" {
		s.shutdown()
		return
	}
	if strings.HasPrefix(line, "NOTIFY:designName:") {
		name := strings.TrimSpace(strings.TrimPrefix(line, "NOTIFY:designName:"))
		if name != "" && !strings.EqualFold(name, "unnamed.brd") {
			s.mu.Lock()
			s.resolvedDesignName = name
			s.mu.Unlock()
			s.logVerbose("design name updated: %s", name)
		}
		return
	}

	if !strings.HasPrefix(line, "RESPONSE:") {
		s.logVerbose("invalid response format %s", line)
		return
	}
	parts := strings.SplitN(line, ":", 4)
	if len(parts) < 4 {
		s.logVerbose("invalid response format %s", line)
		return
	}
	reqID := parts[1]
	status := parts[2]
	result := parts[3]

	s.mu.Lock()
	p, ok := s.pending[reqID]
	if ok {
		delete(s.pending, reqID)
	}
	s.mu.Unlock()

	if !ok {
		s.logVerbose("no pending request %s", reqID)
		return
	}
	_ = p.client.writeJSON(map[string]any{
		"id":     reqID,
		"status": status,
		"result": result,
	})
	s.logVerbose("response %s %s", reqID, strings.TrimSpace(status))
}

func (s *allegroServer) timeoutLoop() {
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-s.stopCh:
			return
		case now := <-ticker.C:
			var expired []struct {
				id     string
				client *clientConn
			}
			s.mu.Lock()
			for id, p := range s.pending {
				if now.After(p.deadline) {
					expired = append(expired, struct {
						id     string
						client *clientConn
					}{id: id, client: p.client})
					delete(s.pending, id)
				}
			}
			s.mu.Unlock()

			for _, item := range expired {
				_ = item.client.writeJSON(map[string]any{
					"id":      item.id,
					"error":   "TIMEOUT",
					"message": "Request timed out",
				})
				s.logVerbose("timeout %s", item.id)
			}
		}
	}
}

// =============================================================================
// Capture Router Mode
// =============================================================================

type capturePending struct {
	client    *clientConn
	requestID string
	command   string
	payload   string
	deadline  time.Time
	active    bool
}

type captureRouter struct {
	cfg        config
	stdin      io.Reader
	stdout     io.Writer
	stderr     io.Writer
	stdoutMu   sync.Mutex
	listener   net.Listener
	activePort int

	mu              sync.Mutex
	activeRequestID string
	activeCommand   string
	pending         map[string]*capturePending
	queue           []string
	shuttingDown    bool
	stopCh          chan struct{}
	stopOnce        sync.Once
}

func newCaptureRouter(cfg config, stdin io.Reader, stdout, stderr io.Writer) *captureRouter {
	return &captureRouter{
		cfg:     cfg,
		stdin:   stdin,
		stdout:  stdout,
		stderr:  stderr,
		pending: make(map[string]*capturePending),
		stopCh:  make(chan struct{}),
	}
}

func (r *captureRouter) logVerbose(format string, args ...any) {
	if r.cfg.verbose {
		_, _ = fmt.Fprintf(r.stderr, "[capture-router] "+format+"\n", args...)
	}
}

func (r *captureRouter) logError(format string, args ...any) {
	_, _ = fmt.Fprintf(r.stderr, "[capture-router] "+format+"\n", args...)
}

func (r *captureRouter) writeStdout(line string) {
	r.stdoutMu.Lock()
	defer r.stdoutMu.Unlock()
	_, _ = io.WriteString(r.stdout, line)
}

func (r *captureRouter) bind() error {
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", r.cfg.port))
	if err != nil {
		r.logError("server error %v", err)
		return err
	}
	r.listener = ln
	r.activePort = ln.Addr().(*net.TCPAddr).Port
	return nil
}

func (r *captureRouter) shutdown() {
	r.stopOnce.Do(func() {
		r.mu.Lock()
		r.shuttingDown = true
		conns := make([]*clientConn, 0, len(r.pending))
		for id, p := range r.pending {
			conns = append(conns, p.client)
			delete(r.pending, id)
		}
		r.queue = nil
		r.mu.Unlock()

		close(r.stopCh)
		if r.listener != nil {
			_ = r.listener.Close()
		}
		for _, c := range conns {
			c.close()
		}
	})
}

func (r *captureRouter) run() error {
	if err := r.bind(); err != nil {
		return err
	}

	r.writeStdout(fmt.Sprintf("READY:%d\n", r.activePort))
	r.logVerbose("listening %d", r.activePort)

	go r.timeoutLoop()
	go r.stdinLoop()

	for {
		conn, err := r.listener.Accept()
		if err != nil {
			select {
			case <-r.stopCh:
				return nil
			default:
				r.logError("accept error: %v", err)
				return nil
			}
		}
		go r.handleConn(conn)
	}
}

func (r *captureRouter) statusResult() map[string]any {
	r.mu.Lock()
	defer r.mu.Unlock()
	busy := r.activeRequestID != ""
	if !busy {
		for _, id := range r.queue {
			if _, ok := r.pending[id]; ok {
				busy = true
				break
			}
		}
	}
	return map[string]any{
		"pong":          true,
		"bridge":        captureBridgeSignature,
		"mode":          "router",
		"port":          r.activePort,
		"instanceId":    r.cfg.instanceID,
		"nodePid":       os.Getpid(),
		"busy":          busy,
		"activeCommand": r.activeCommand,
		"pendingCount":  len(r.pending),
	}
}

func (r *captureRouter) handleConn(rawConn net.Conn) {
	client := &clientConn{conn: rawConn}
	defer func() {
		client.close()
		r.cleanupConn(client)
	}()

	challenge, err := generateChallenge()
	if err != nil {
		return
	}
	if err := client.writeJSON(map[string]string{"challenge": challenge}); err != nil {
		return
	}

	authenticated := false
	reader := bufio.NewReaderSize(rawConn, 64*1024)
	for {
		line, err := reader.ReadString('\n')
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			if keepOpen := r.handleClientLine(client, challenge, &authenticated, trimmed); !keepOpen {
				return
			}
		}
		if err != nil {
			return
		}
	}
}

func normalizeCaptureParams(raw json.RawMessage) json.RawMessage {
	trimmed := strings.TrimSpace(string(raw))
	if trimmed == "" || trimmed == "null" || !strings.HasPrefix(trimmed, "{") {
		return json.RawMessage("{}")
	}
	return json.RawMessage(trimmed)
}

func (r *captureRouter) handleClientLine(client *clientConn, challenge string, authenticated *bool, line string) bool {
	var req incomingRequest
	if err := json.Unmarshal([]byte(line), &req); err != nil {
		_ = client.writeJSON(map[string]any{
			"id":      "parse-error",
			"error":   "PARSE_ERROR",
			"message": err.Error(),
		})
		return true
	}

	reqID := strings.TrimSpace(req.ID)
	command := strings.TrimSpace(req.Command)
	if reqID == "" || command == "" {
		idOut := reqID
		if idOut == "" {
			idOut = "unknown"
		}
		_ = client.writeJSON(map[string]any{
			"id":      idOut,
			"error":   "INVALID_REQUEST",
			"message": "Missing id or command.",
		})
		return true
	}

	if !*authenticated {
		if !verifyHMAC(challenge, req.HMAC) {
			_ = client.writeJSON(map[string]any{
				"id":      reqID,
				"error":   "AUTH_FAILED",
				"message": "Challenge-response authentication failed.",
			})
			return false
		}
		*authenticated = true
	}

	if strings.EqualFold(command, "ping") || strings.EqualFold(command, "status") {
		_ = client.writeJSON(map[string]any{
			"id":     reqID,
			"status": "OK",
			"result": r.statusResult(),
		})
		return true
	}

	payloadBytes, err := json.Marshal(struct {
		ID      string          `json:"id"`
		Command string          `json:"command"`
		Params  json.RawMessage `json:"params"`
	}{
		ID:      reqID,
		Command: command,
		Params:  normalizeCaptureParams(req.Params),
	})
	if err != nil {
		_ = client.writeJSON(map[string]any{
			"id":      reqID,
			"error":   "SERIALIZE_ERROR",
			"message": err.Error(),
		})
		return true
	}

	timeout := resolveTimeout(req.Timeout)
	var dispatchLine string

	r.mu.Lock()
	if r.shuttingDown {
		r.mu.Unlock()
		return false
	}
	if _, dup := r.pending[reqID]; dup {
		r.mu.Unlock()
		_ = client.writeJSON(map[string]any{
			"id":      reqID,
			"error":   "DUPLICATE_REQUEST",
			"message": "Duplicate request id.",
		})
		return true
	}
	r.pending[reqID] = &capturePending{
		client:    client,
		requestID: reqID,
		command:   command,
		payload:   string(payloadBytes),
		deadline:  time.Now().Add(timeout),
		active:    false,
	}
	r.queue = append(r.queue, reqID)
	dispatchLine = r.popNextLocked()
	r.mu.Unlock()

	r.logVerbose("queued %s %s", reqID, command)
	if dispatchLine != "" {
		r.writeStdout(dispatchLine)
	}
	return true
}

func (r *captureRouter) popNextLocked() string {
	if r.shuttingDown || r.activeRequestID != "" {
		return ""
	}
	for len(r.queue) > 0 {
		nextID := r.queue[0]
		r.queue = r.queue[1:]
		p, ok := r.pending[nextID]
		if !ok {
			continue
		}
		p.active = true
		r.activeRequestID = nextID
		r.activeCommand = p.command
		r.logVerbose("forwarded %s %s", nextID, p.command)
		return fmt.Sprintf("REQUEST:%s:%s\n", nextID, p.payload)
	}
	r.activeCommand = ""
	return ""
}

func (r *captureRouter) cleanupConn(client *clientConn) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for id, p := range r.pending {
		if p.client == client && !p.active {
			delete(r.pending, id)
		}
	}
}

func (r *captureRouter) stdinLoop() {
	defer r.shutdown()
	reader := bufio.NewReaderSize(r.stdin, 256*1024)
	for {
		line, err := reader.ReadString('\n')
		trimmed := strings.TrimSpace(line)
		if trimmed != "" {
			r.handleStdinLine(trimmed)
		}
		if err != nil {
			r.logVerbose("stdin closed")
			return
		}
	}
}

func (r *captureRouter) handleStdinLine(line string) {
	if line == "SHUTDOWN" {
		r.shutdown()
		return
	}
	if !strings.HasPrefix(line, "RESPONSE:") {
		r.logVerbose("invalid backend line %s", line)
		return
	}
	parts := strings.SplitN(line, ":", 3)
	if len(parts) < 3 {
		r.logVerbose("invalid backend line %s", line)
		return
	}
	reqID := parts[1]
	responseJSON := parts[2]

	r.mu.Lock()
	if r.activeRequestID == reqID {
		r.activeRequestID = ""
		r.activeCommand = ""
	}
	p, ok := r.pending[reqID]
	if ok {
		delete(r.pending, reqID)
	}
	dispatchLine := r.popNextLocked()
	r.mu.Unlock()

	if ok {
		_ = p.client.writeRawLine([]byte(responseJSON + "\n"))
	}
	r.logVerbose("response %s", reqID)
	if dispatchLine != "" {
		r.writeStdout(dispatchLine)
	}
}

func (r *captureRouter) timeoutLoop() {
	ticker := time.NewTicker(500 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-r.stopCh:
			return
		case now := <-ticker.C:
			var expired []*capturePending
			var dispatchLine string
			r.mu.Lock()
			for id, p := range r.pending {
				if now.After(p.deadline) {
					expired = append(expired, p)
					delete(r.pending, id)
					if !p.active && r.activeRequestID == id {
						r.activeRequestID = ""
						r.activeCommand = ""
						dispatchLine = r.popNextLocked()
					}
				}
			}
			r.mu.Unlock()

			for _, p := range expired {
				_ = p.client.writeJSON(map[string]any{
					"id":      p.requestID,
					"error":   "CAPTURE_BRIDGE_TIMEOUT",
					"message": "Capture bridge request timed out.",
				})
				r.logVerbose("timeout %s", p.requestID)
			}
			if dispatchLine != "" {
				r.writeStdout(dispatchLine)
			}
		}
	}
}

func main() {
	cfg, err := parseFlags(os.Args[1:])
	if err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "[boomflow-bridge] %v\n", err)
		os.Exit(2)
	}

	sigCh := make(chan os.Signal, 2)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	if cfg.mode == "allegro" {
		srv := newAllegroServer(cfg, os.Stdin, os.Stdout, os.Stderr)
		go func() {
			<-sigCh
			srv.shutdown()
		}()
		if err := srv.run(); err != nil {
			os.Exit(1)
		}
		return
	}

	router := newCaptureRouter(cfg, os.Stdin, os.Stdout, os.Stderr)
	go func() {
		<-sigCh
		router.shutdown()
	}()
	if err := router.run(); err != nil {
		os.Exit(1)
	}
}
