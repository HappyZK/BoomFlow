package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"testing"
	"time"
)

func sendTCPRequest(t *testing.T, port int, req map[string]any, badHMAC bool) map[string]any {
	t.Helper()
	conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 2*time.Second)
	if err != nil {
		t.Fatalf("dial %d: %v", port, err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(3 * time.Second))

	reader := bufio.NewReader(conn)
	chLine, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("read challenge: %v", err)
	}
	var ch struct {
		Challenge string `json:"challenge"`
	}
	if err := json.Unmarshal([]byte(chLine), &ch); err != nil || ch.Challenge == "" {
		t.Fatalf("invalid challenge %q: %v", chLine, err)
	}

	if badHMAC {
		req["hmac"] = "00000000"
	} else {
		req["hmac"] = computeHMAC(ch.Challenge)
	}
	raw, _ := json.Marshal(req)
	if _, err := conn.Write(append(raw, '\n')); err != nil {
		t.Fatalf("write request: %v", err)
	}

	respLine, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("read response: %v", err)
	}
	var resp map[string]any
	if err := json.Unmarshal([]byte(respLine), &resp); err != nil {
		t.Fatalf("unmarshal response %q: %v", respLine, err)
	}
	return resp
}

func waitReadyPort(t *testing.T, r *bufio.Reader) int {
	t.Helper()
	line, err := r.ReadString('\n')
	if err != nil {
		t.Fatalf("read READY: %v", err)
	}
	line = strings.TrimSpace(line)
	if !strings.HasPrefix(line, "READY:") {
		t.Fatalf("expected READY:<port>, got %q", line)
	}
	p, err := strconv.Atoi(strings.TrimPrefix(line, "READY:"))
	if err != nil || p <= 0 {
		t.Fatalf("invalid READY port %q", line)
	}
	return p
}

func TestAllegroServerProtocol(t *testing.T) {
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	var stderrBuf bytes.Buffer

	// Reserve a port to verify pool fallback
	blocker, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen blocker: %v", err)
	}
	defer blocker.Close()
	blockedPort := blocker.Addr().(*net.TCPAddr).Port

	cfg := config{
		mode:       "allegro",
		instanceID: "inst-test-1",
		designName: "unnamed.brd",
		portStart:  blockedPort,
		portEnd:    blockedPort + 10,
	}
	srv := newAllegroServer(cfg, stdinR, stdoutW, &stderrBuf)

	done := make(chan error, 1)
	go func() {
		done <- srv.run()
	}()

	outReader := bufio.NewReader(stdoutR)
	port := waitReadyPort(t, outReader)
	if port == blockedPort {
		t.Fatalf("expected fallback off blocked port %d", blockedPort)
	}

	// 1. Bad HMAC rejected
	badResp := sendTCPRequest(t, port, map[string]any{
		"id":      "req-bad",
		"command": "ping",
	}, true)
	if badResp["error"] != "AUTH_FAILED" {
		t.Fatalf("expected AUTH_FAILED, got %v", badResp)
	}

	// 2. Ping returns initial designName
	pingResp := sendTCPRequest(t, port, map[string]any{
		"id":      "req-ping-1",
		"command": "ping",
	}, false)
	resMap := pingResp["result"].(map[string]any)
	if resMap["bridge"] != allegroBridgeSignature || resMap["designName"] != "unnamed.brd" {
		t.Fatalf("unexpected ping result: %v", resMap)
	}

	// 3. NOTIFY:designName updates reported designName
	_, _ = io.WriteString(stdinW, "NOTIFY:designName:board_v2.brd\n")
	time.Sleep(40 * time.Millisecond)
	pingResp2 := sendTCPRequest(t, port, map[string]any{
		"id":      "req-ping-2",
		"command": "ping",
	}, false)
	if pingResp2["result"].(map[string]any)["designName"] != "board_v2.brd" {
		t.Fatalf("designName did not update: %v", pingResp2)
	}

	// 4. Command forwarding + RESPONSE round-trip
	respCh := make(chan map[string]any, 1)
	go func() {
		respCh <- sendTCPRequest(t, port, map[string]any{
			"id":      "req-cmd-1",
			"command": "boomflow_ping()",
			"timeout": 5000,
		}, false)
	}()

	reqLine, err := outReader.ReadString('\n')
	if err != nil {
		t.Fatalf("read REQUEST: %v", err)
	}
	if strings.TrimSpace(reqLine) != "REQUEST:req-cmd-1:boomflow_ping()" {
		t.Fatalf("unexpected REQUEST line: %q", reqLine)
	}
	_, _ = io.WriteString(stdinW, "RESPONSE:req-cmd-1:OK:\"pong:ok\"\n")

	cmdResp := <-respCh
	if cmdResp["status"] != "OK" || cmdResp["result"] != "\"pong:ok\"" {
		t.Fatalf("unexpected cmd response: %v", cmdResp)
	}

	// 5. Closing stdin shuts down cleanly
	_ = stdinW.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("server returned error: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("server did not exit on stdin EOF")
	}
}

func TestCaptureRouterProtocol(t *testing.T) {
	stdinR, stdinW := io.Pipe()
	stdoutR, stdoutW := io.Pipe()
	var stderrBuf bytes.Buffer

	// Pick an ephemeral free port
	probe, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen probe: %v", err)
	}
	freePort := probe.Addr().(*net.TCPAddr).Port
	_ = probe.Close()

	cfg := config{
		mode:       "capture",
		instanceID: "cap-test-1",
		port:       freePort,
	}
	router := newCaptureRouter(cfg, stdinR, stdoutW, &stderrBuf)

	done := make(chan error, 1)
	go func() {
		done <- router.run()
	}()

	outReader := bufio.NewReader(stdoutR)
	port := waitReadyPort(t, outReader)
	if port != freePort {
		t.Fatalf("expected port %d, got %d", freePort, port)
	}

	// 1. Send slow command, verify ping responds immediately with busy=true
	cmdRespCh := make(chan map[string]any, 1)
	go func() {
		cmdRespCh <- sendTCPRequest(t, port, map[string]any{
			"id":      "cap-1",
			"command": "getOpenDesigns",
			"params":  map[string]any{"x": 1},
			"timeout": 5000,
		}, false)
	}()

	reqLine, err := outReader.ReadString('\n')
	if err != nil {
		t.Fatalf("read capture REQUEST: %v", err)
	}
	if !strings.HasPrefix(reqLine, "REQUEST:cap-1:") {
		t.Fatalf("unexpected capture REQUEST: %q", reqLine)
	}

	statusResp := sendTCPRequest(t, port, map[string]any{
		"id":      "cap-ping",
		"command": "status",
	}, false)
	res := statusResp["result"].(map[string]any)
	if res["bridge"] != captureBridgeSignature || res["mode"] != "router" || res["busy"] != true || res["activeCommand"] != "getOpenDesigns" {
		t.Fatalf("unexpected status while busy: %v", res)
	}

	// 2. Complete command
	_, _ = io.WriteString(stdinW, "RESPONSE:cap-1:{\"id\":\"cap-1\",\"status\":\"OK\",\"result\":{\"designs\":[]}}\n")
	cmdResp := <-cmdRespCh
	if cmdResp["status"] != "OK" {
		t.Fatalf("unexpected capture cmd response: %v", cmdResp)
	}

	// 3. Stdin EOF shuts down cleanly
	_ = stdinW.Close()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("router returned error: %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("router did not exit on stdin EOF")
	}
}
