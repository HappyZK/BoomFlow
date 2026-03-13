procedure( boomskill_ensure_runtime_loaded()
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	unless(boomskill_global->InstallPath
		boomskill_global->InstallPath = getWorkingDir()
	)
	unless(boomskill_global->RuntimeLoaded
		boomskill_global->RuntimeLoaded = t
	)
	t
)
unless(boundp('boomskill_logo_max_bmp_bytes)
	boomskill_logo_max_bmp_bytes = 20971520
)
unless(boundp('boomskill_log_verbose)
	boomskill_log_verbose = nil
)

procedure( boomskill_log_info(fmt @optional a b c d e)
	when(boomskill_log_verbose
		if(a == nil then
			printf(fmt)
		else
			printf(fmt a b c d e)
		)
	)
)

procedure( boomskill_log_critical(fmt @optional a b c d e)
	if(a == nil then
		printf(fmt)
	else
		printf(fmt a b c d e)
	)
)

procedure( boomskill_bridge_is_critical_stderr(line)
let((text)
	text = lowerCase(sprintf(nil "%L" line))
	or(
		rexMatchp("error" text)
		rexMatchp("fail" text)
		rexMatchp("exception" text)
		rexMatchp("timeout" text)
	)
)
)

procedure( boomskill_form_file_exists(formFile @optional featureName)
let((ok name)
	ok = isFile(formFile)
	unless(ok
		name = featureName
		when(name == nil || name == ""
			name = "unknown"
		)
		printf(">>BoomSkill form file missing (%L): %L\n" name formFile)
	)
	ok
)
)

procedure( boomskill_tool_file_path(funcName)
let((toolsDir)
	toolsDir = strcat(boomskill_global->InstallPath "/Cadence/allegro/tools/")
	cond(
		(member(funcName '("boomskill_calculator_main"))
			strcat(toolsDir "calculator.il"))
		(member(funcName '("boomskill_Export_Symbol" "boomskill_GetSymbolList" "boomskill_ExportSymbols"))
			strcat(toolsDir "export_symbol.il"))
		(member(funcName '("boomskill_create_pad" "boomskill_CreatePad"))
			strcat(toolsDir "create_pad.il"))
		(member(funcName '("boomskill_AutoVia" "boomskill_AutoVia_Run"))
			strcat(toolsDir "auto_via.il"))
		(member(funcName '("boomskill_AddDynShape" "boomskill_AddDynShape_Run"))
			strcat(toolsDir "add_dyn_shape.il"))
		(member(funcName '("boomskill_CutClines_Lines_Shapes" "boomskill_Cline_Cross"))
			strcat(toolsDir "cut_link.il"))
		(member(funcName '("boomskill_Logo" "boomskill_Logo_BridgePlace" "boomskill_Logo_ApplyBmp" "boomskill_Logo_ApplyText" "boomskill_Silk_PlaceBmp" "boomskill_Silk_PlaceText"))
			strcat(toolsDir "silk.il"))
		(member(funcName '("boomskill_GetInstalledPackages" "boomskill_InstallPackage" "boomskill_UninstallPackage" "boomskill_UpdatePackage"))
			strcat(toolsDir "package_manager.il"))
		(t nil)
	)
)
)
procedure( boomskill_call_runtime(funcName)
prog((ret toolFile)
	boomskill_ensure_runtime_loaded()
	; 懒加载：函数未定义时，查找并加载对应工具文件
	unless(getd(concat(funcName))
		toolFile = boomskill_tool_file_path(funcName)
		when(toolFile && isFile(toolFile)
			load(toolFile)
		)
	)
	ret = errset(evalstring(sprintf(nil "%s()" funcName)) t)
	if(ret then
		car(ret)
	else
		nil
	)
)
)
procedure( boomskill_menu_cut_clines_lines_shapes()
	boomskill_call_runtime("boomskill_CutClines_Lines_Shapes")
)
procedure( boomskill_menu_link_cline()
	boomskill_call_runtime("boomskill_Cline_Cross")
)
procedure( boomskill_menu_create_pad()
	boomskill_call_runtime("boomskill_create_pad")
)
procedure( boomskill_menu_auto_via()
	boomskill_call_runtime("boomskill_AutoVia")
)
procedure( boomskill_menu_add_dyn_shape()
	boomskill_call_runtime("boomskill_AddDynShape")
)
procedure( boomskill_menu_logo()
	boomskill_call_runtime("boomskill_Logo")
)
procedure( boomskill_menu_calculator()
	boomskill_call_runtime("boomskill_calculator_main")
)
procedure( boomskill_menu_export_symbols()
	boomskill_call_runtime("boomskill_Export_Symbol")
)
procedure( boomskill_menu_load(@optional window timerId_lj elapsedTime)
prog((port menuexit menuList tt menuListch chlist file line offset)
	file = axlTempFile()
	axlUIMenuDump(file)
	port = infile(file)
	menuexit = nil
	while(gets(line port)
		when(rexMatchp("https://github.com/whh5118/BoomSkill+" line)
			menuexit = t
		)
	)
	close(port)
	deleteFile(file)
	if(menuexit then
		return(t)
	else
		timerId = axlUIWTimerAdd(nil 5000 t 'boomskill_menu_load)
	)
	menuList = '(
		(popup "&BoomSkill")
			("[Working Directory]" "filemgr")
			("[Clean Directory]" "skill boomskill_Clean")
			(separator)
			(popup "Cut/Link")
			   ("Cut Clines/Lines/Shapes" "skill boomskill_menu_cut_clines_lines_shapes")
			   ("Link Cline" "skill boomskill_menu_link_cline")
			(end)
			(popup "Create")
			   ("Pad" "skill boomskill_menu_create_pad")
			   ("Gnd Vias" "skill boomskill_menu_auto_via")
			   ("Dynamic Shapes" "skill boomskill_menu_add_dyn_shape")
			   ("BMP Logo" "skill boomskill_menu_logo")
			(end)
			(popup "Utility Tools")
			   ("Calculator" "skill boomskill_menu_calculator")
			   ("Export Symbols" "skill boomskill_menu_export_symbols")
			(end)
			(separator)
			("[Tool About]" "http https://github.com/whh5118/BoomSkill")
		(end)
	)
	chlist = '(
		"&BoomSkill" "\274\270\302\245\277\306\274\274"
		"[Working Directory]" "[\344\257\300\300\304\277\302\274]"
		"[Clean Directory]" "[\307\345\300\355\304\277\302\274]"
		"[Tool About]" "[\271\330\323\332]"
		"Cut/Link" "\307\320\270\356/\301\254\317\337"
		"Cut Clines/Lines/Shapes" "\307\320\270\356\317\337\266\316/\315\255\306\244"
		"Link Cline" "\327\324\266\257\301\254\317\337"
		"Create" "\264\264\275\250"
		"Pad" "\264\264\275\250\272\270\305\314"
		"Gnd Vias" "\264\264\275\250Gnd\271\375\277\327"
		"Dynamic Shapes" "\266\257\314\254\315\255\306\244"
		"BMP Logo" "BMP\315\274\261\352"
		"Utility Tools" "\312\265\323\303\271\244\276\337"
		"Calculator" "\274\306\313\343\306\367"
		"Export Symbols" "\265\274\263\366\267\342\327\260"
	)
	offset = "-1"
	when(axlVersion('version) < 17
		menuListch = nil
		foreach(n0 menuList
			tt = member(car(n0) chlist)
			tt0 = member(cadr(n0) chlist)
			if(tt then
				menuListch = cons(list(cadr(tt) cadr(n0)) menuListch)
			else
				if(tt0 then
					menuListch = cons(list(car(n0) cadr(tt0)) menuListch)
				else
					menuListch = cons(n0 menuListch)
				)
			)
		)
		menuList = reverse(menuListch)
		offset = "100"
		file = axlTempFile()
		axlUIMenuDump(file)
		axlUIMenuLoad(file)
		deleteFile(file)
	)
	axlUIMenuFind(nil readstring(offset))
	axlUIMenuInsert(nil menuList)
)
)
procedure( boomskill_Clean()
	shell("
		del /f /s /q  *.log
		del /f /s /q  *.dbk
		del /f /s /q  *.opj
		del /f /s /q  *.jrl
		del /f /s /q  *.cnv
		del /f /s /q  *.sav
		del /f /s /q  *.ldf
		del /f /s /q  *.csv
		del /f /s /q  *.scr
		del /f /s /q  *.xml
		del /f /s /q  *.dml
		del /f /s /q  *.dml,1
		del /f /s /q  *.XRF
		del /f /s /q  *.bdf
		del /f /s /q  *.tag
		del /f /s /q  *.form
		rd /s /q Indesign
		rd /s /q signoise.run
	")
)
procedure( boomskill_bridge_get_tempdir()
let((tt)
	tt = getShellEnvVar("TEMP")
	unless(tt && tt != ""
		tt = getWorkingDir()
	)
	axlOSSlash(tt)
)
)
procedure( boomskill_temp_file_path(prefix suffix)
let((tmpRoot tag)
	tmpRoot = boomskill_bridge_get_tempdir()
	unless(boundp('boomskill_tmp_counter)
		boomskill_tmp_counter = 0
	)
	boomskill_tmp_counter = boomskill_tmp_counter + 1
	tag = sprintf(nil "%d" boomskill_tmp_counter)
	strcat(tmpRoot "/" prefix "_" tag suffix)
)
)

procedure( boomskill_bridge_function_defined(sym)
let((fn)
	fn = nil
	when(sym
		fn = getd(sym)
	)
	if(fn then t else nil)
)
)
procedure( boomskill_bridge_ipc_available()
	and(boomskill_bridge_function_defined('ipcBeginProcess) boomskill_bridge_function_defined('ipcIsAliveProcess))
)
procedure( boomskill_bridge_is_tcp_server_alive()
prog((cid ret)
	unless(boundp('boomskill_global)
		return(nil)
	)
	cid = boomskill_global->BridgeTcpServerCid
	unless(cid
		return(nil)
	)
	unless(boundp('ipcIsAliveProcess)
		return(t)
	)
	ret = errset(ipcIsAliveProcess(cid) t)
	if(ret then
		car(ret)
	else
		nil
	)
)
)
procedure( boomskill_bridge_extract_message(@optional a b c)
let((msg)
	msg = nil
	when(stringp(c)
		msg = c
	)
	unless(msg
		when(stringp(b)
			msg = b
		)
	)
	unless(msg
		when(stringp(a)
			msg = a
		)
	)
	when(msg
		msg = car(parseString(msg "\r\n"))
	)
	msg
)
)
procedure( boomskill_bridge_process_drain_cb(@optional window timerId elapsedTime)
	when(boundp('boomskill_global)
		boomskill_global->BridgeDrainTimerId = nil
		boomskill_bridge_process_pending()
	)
)
procedure( boomskill_bridge_schedule_drain()
	when(boundp('boomskill_global)
		unless(boomskill_global->BridgeDrainTimerId
			boomskill_global->BridgeDrainTimerId = axlUIWTimerAdd(nil 10 t 'boomskill_bridge_process_drain_cb)
		)
	)
)
procedure( boomskill_bridge_is_command_allowed(cmdExpr)
	; 允许 boomskill_ 前缀、progn() 包裹、load() 加载
	cond(
		(rexMatchp("^boomskill_" cmdExpr) t)
		(rexMatchp("^progn(" cmdExpr) t)
		(rexMatchp("^load(" cmdExpr) t)
		(t nil)
	)
)
procedure( boomskill_bridge_process_once()
prog((reqId cmdExpr ret status cid response)
	unless(boundp('boomskill_global)
		return(nil)
	)
	reqId = boomskill_global->BridgeCurrentRequestId
	cmdExpr = boomskill_global->BridgeCurrentCommand
	cid = boomskill_global->BridgeTcpServerCid
	unless(reqId && cmdExpr && cid
		return(nil)
	)
	status = "OK"
	boomskill_ensure_runtime_loaded()
	; 验证命令是否在允许的白名单内（errset 保护，防止异常锁死桥接）
	ret = errset(boomskill_bridge_is_command_allowed(cmdExpr) t)
	unless(ret && car(ret)
		when(ret
			; 白名单检查正常执行但返回 nil：命令被拒绝
			status = "ERROR:COMMAND_NOT_ALLOWED"
			boomskill_log_critical(">>BoomSkill TCP bridge: command rejected (not in allowed list): %s\n" cmdExpr)
		)
		unless(ret
			; 白名单检查本身出错：记录错误但放行命令以避免桥接锁死
			boomskill_log_critical(">>BoomSkill TCP bridge: whitelist check error, allowing command: %s\n" cmdExpr)
		)
		when(ret
			response = sprintf(nil "RESPONSE:%s:%s\n" reqId status)
			errset(ipcWriteProcess(cid response) t)
			boomskill_global->BridgeCurrentRequestId = nil
			boomskill_global->BridgeCurrentCommand = nil
			return(t)
		)
	)
	ret = errset(evalstring(cmdExpr) t)
	unless(ret
		status = "ERROR:EVAL_FAILED"
	)
	when(equal(status "OK")
		status = sprintf(nil "OK:%L" car(ret))
	)
	; 通过 stdin 发送响应给 TCP Server
	; 格式: RESPONSE:requestId:status:result
	response = sprintf(nil "RESPONSE:%s:%s\n" reqId status)
	ret = errset(ipcWriteProcess(cid response) t)
	unless(ret
		boomskill_log_critical(">>BoomSkill TCP bridge: failed to send response for request %s\n" reqId)
	)
	when(ret
		boomskill_log_info(">>BoomSkill TCP bridge: sent response for request %s\n" reqId)
	)
	boomskill_global->BridgeCurrentRequestId = nil
	boomskill_global->BridgeCurrentCommand = nil
	t
)
)
procedure( boomskill_bridge_process_pending()
prog((processed ret)
	unless(boundp('boomskill_global)
		return(nil)
	)
	when(boomskill_global->BridgeProcessing
		boomskill_global->BridgePending = t
		return(nil)
	)
	boomskill_global->BridgeProcessing = t
	processed = nil
	boomskill_global->BridgePending = nil
	; errset 保护：确保 BridgeProcessing 在异常时也能复位
	ret = errset(
		while(boomskill_bridge_process_once()
			processed = t
		)
	t)
	unless(ret
		boomskill_log_critical(">>BoomSkill TCP bridge: error in process_once loop, resetting state.\n")
		boomskill_global->BridgeCurrentRequestId = nil
		boomskill_global->BridgeCurrentCommand = nil
	)
	boomskill_global->BridgeProcessing = nil
	when(boomskill_global->BridgePending
		boomskill_global->BridgePending = nil
		ret = errset(
			while(boomskill_bridge_process_once()
				processed = t
			)
		t)
		unless(ret
			boomskill_log_critical(">>BoomSkill TCP bridge: error in pending process loop, resetting state.\n")
			boomskill_global->BridgeCurrentRequestId = nil
			boomskill_global->BridgeCurrentCommand = nil
		)
	)
	processed
)
)
procedure( boomskill_bridge_on_stdout(@optional a b c)
let((line port tokens requestId command status result)
	line = boomskill_bridge_extract_message(a b c)
	when(line && line != ""
		; TCP Server 启动完成，格式: READY:port
		when(rexMatchp("^READY:" line)
			tokens = parseString(line ":")
			when(length(tokens) >= 2
				port = atoi(cadr(tokens))
				when(boundp('boomskill_global)
					boomskill_global->BridgeTcpPort = port
					boomskill_global->BridgeMode = "tcp"
				)
				boomskill_log_info(">>BoomSkill TCP bridge ready on port: %d\n" port)
			)
		)
		; TCP Server 收到请求，格式: REQUEST:requestId:command
		when(rexMatchp("^REQUEST:" line)
			tokens = parseString(line ":")
			when(length(tokens) >= 3
				requestId = cadr(tokens)
				command = buildString(cddr(tokens) ":")
				when(boundp('boomskill_global)
					boomskill_global->BridgeCurrentRequestId = requestId
					boomskill_global->BridgeCurrentCommand = command
					boomskill_global->BridgePending = t
				)
				boomskill_log_info(">>BoomSkill TCP bridge: received request %s\n" requestId)
				boomskill_bridge_schedule_drain()
			)
		)
	)
)
)
procedure( boomskill_bridge_on_stderr(@optional a b c)
let((line)
	line = boomskill_bridge_extract_message(a b c)
	when(line && line != ""
		when(boomskill_log_verbose || boomskill_bridge_is_critical_stderr(line)
			boomskill_log_critical(">>BoomSkill bridge stderr: %s\n" line)
		)
	)
)
)
procedure( boomskill_bridge_restart_watcher_cb(@optional window timerId elapsedTime)
	when(boundp('boomskill_global)
		boomskill_global->BridgeRestartTimerId = nil
		if(boomskill_bridge_start_tcp_server() then
			boomskill_log_info(">>BoomSkill TCP bridge restarted.\n")
		else
			boomskill_log_critical(">>BoomSkill TCP bridge restart failed, retrying.\n")
			unless(boomskill_global->BridgeRestartTimerId
				boomskill_global->BridgeRestartTimerId = axlUIWTimerAdd(nil 1000 t 'boomskill_bridge_restart_watcher_cb)
			)
		)
	)
)
procedure( boomskill_bridge_on_exit(@optional a b c)
	when(boundp('boomskill_global)
		boomskill_global->BridgeTcpServerCid = nil
		boomskill_global->BridgeTcpPort = nil
		boomskill_global->BridgeMode = nil
		unless(boomskill_global->BridgeRestartTimerId
			boomskill_global->BridgeRestartTimerId = axlUIWTimerAdd(nil 500 t 'boomskill_bridge_restart_watcher_cb)
		)
	)
	boomskill_log_critical(">>BoomSkill TCP bridge exited.\n")
)
procedure( boomskill_bridge_start_tcp_server()
prog((cmdLine ret cid scriptPath)
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	when(boomskill_bridge_is_tcp_server_alive()
		return(t)
	)
	when(boomskill_global->BridgeTcpServerCid
		boomskill_global->BridgeTcpServerCid = nil
	)
	unless(boomskill_bridge_ipc_available()
		boomskill_log_critical(">>BoomSkill TCP bridge unavailable (ipcBeginProcess/ipcIsAliveProcess missing). Verify cdsServIpc is installed and in PATH.\n")
		return(nil)
	)
	scriptPath = strcat(boomskill_global->InstallPath "/Cadence/allegro/tcp_bridge_server.js")
	unless(isFile(scriptPath)
		boomskill_log_critical(">>BoomSkill TCP bridge server script not found: %s\n" scriptPath)
		return(nil)
	)
	cmdLine = sprintf(nil "node %L" scriptPath)
	ret = errset(ipcBeginProcess(cmdLine "" "boomskill_bridge_on_stdout" "boomskill_bridge_on_stderr" "boomskill_bridge_on_exit") t)
	unless(ret
		ret = errset(ipcBeginProcess(cmdLine "" 'boomskill_bridge_on_stdout 'boomskill_bridge_on_stderr 'boomskill_bridge_on_exit) t)
	)
	cid = nil
	when(ret
		cid = car(ret)
	)
	boomskill_global->BridgeTcpServerCid = cid
	when(cid
		boomskill_global->BridgeRestartTimerId = nil
		boomskill_log_info(">>BoomSkill TCP bridge server started: %L\n" cid)
		return(t)
	)
	boomskill_log_critical(">>BoomSkill TCP bridge server start failed.\n")
	nil
)
)
procedure( boomskill_bridge_init()
prog((tmpRoot bridgeDir)
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	when(boomskill_bridge_is_tcp_server_alive()
		return(t)
	)
	when(boomskill_global->BridgeTcpServerCid
		boomskill_global->BridgeTcpServerCid = nil
	)
	tmpRoot = boomskill_bridge_get_tempdir()
	bridgeDir = strcat(tmpRoot "/boomskill_bridge")
	shell(sprintf(nil "cmd /c if not exist %L mkdir %L" bridgeDir bridgeDir))
	boomskill_global->BridgeDir = bridgeDir
	boomskill_global->BridgeProcessing = nil
	boomskill_global->BridgePending = nil
	boomskill_global->BridgeDrainTimerId = nil
	boomskill_global->BridgeRestartTimerId = nil
	boomskill_global->BridgeMode = nil
	boomskill_global->BridgeTcpPort = nil
	boomskill_global->BridgeTcpServerCid = nil
	if(boomskill_bridge_start_tcp_server() then
		boomskill_log_info(">>BoomSkill TCP bridge ready: %s\n" bridgeDir)
	else
		boomskill_log_critical(">>BoomSkill TCP bridge start failed, waiting for retry.\n")
		unless(boomskill_global->BridgeRestartTimerId
			boomskill_global->BridgeRestartTimerId = axlUIWTimerAdd(nil 1000 t 'boomskill_bridge_restart_watcher_cb)
		)
	)
)
)
procedure( boomskill_int()
prog((file port InstallPath tt)
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	InstallPath = nil
	tt = setof(x0 getSkillPath() (isFile(strcat(x0 "/allegro.ilinit")) == t))
	when(tt
			file = strcat(axlOSSlash(car(tt)) "/allegro.ilinit")
			port = infile(file)
			while(gets(n0 port)
				when(rexMatchp("load.*boomskill_bridge.il\")+" n0)
					InstallPath = axlOSSlash(cadr(parseString(n0 " ()\t\n\"")))
					if(rexMatchp("/Cadence/allegro/boomskill_bridge.il$" InstallPath) then
						InstallPath = buildString(reverse(cdddr(reverse(parseString(InstallPath "/\\")))) "/")
					else
						if(rexMatchp("/Cadence/boomskill_bridge.il$" InstallPath) then
							InstallPath = buildString(reverse(cddr(reverse(parseString(InstallPath "/\\")))) "/")
						else
							InstallPath = car(axlDMFileParts(InstallPath))
							InstallPath = buildString(reverse(cdr(reverse(parseString(InstallPath "/\\")))) "/")
						)
					)
				)
			)
			close(port)
	)
	unless(InstallPath
		InstallPath = getWorkingDir()
	)
	boomskill_global->InstallPath = InstallPath
	boomskill_global->RuntimeLoaded = t
	boomskill_bridge_init()
	axlCmdRegister("BoomSkill" 'boomskill_menu_load ?cmdType "general")
	boomskill_menu_load()
	printf("\n\n>>BoomSkill loaded. If menu is not visible, run command: BoomSkill\n\n")
)
)
procedure( boomskill_install()
let((tt file port)
		tt = setof(x0 getSkillPath() (isFile(strcat(x0 "/allegro.ilinit")) == t))
		when(tt
			file = strcat(axlOSSlash(car(tt)) "/allegro.ilinit")
			port = outfile(file "a")
			fprintf(port "\nload(%L)" strcat(getWorkingDir() "/Cadence/allegro/boomskill_bridge.il"))
			close(port)
		)
	)
)
boomskill_int()
