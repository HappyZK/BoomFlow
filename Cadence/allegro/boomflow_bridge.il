procedure( boomflow_ensure_runtime_loaded()
	unless(boundp('boomflow_global)
		defvar(boomflow_global ncons(nil))
	)
	unless(boomflow_global->InstallPath
		boomflow_global->InstallPath = getWorkingDir()
	)
	unless(boomflow_global->RuntimeLoaded
		boomflow_global->RuntimeLoaded = t
	)
	t
)
unless(boundp('boomflow_logo_max_bmp_bytes)
	boomflow_logo_max_bmp_bytes = 20971520
)
unless(boundp('boomflow_log_verbose)
	boomflow_log_verbose = nil
)

procedure( boomflow_log_info(fmt @optional a b c d e)
	when(boomflow_log_verbose
		if(a == nil then
			printf(fmt)
		else
			printf(fmt a b c d e)
		)
	)
)

procedure( boomflow_log_critical(fmt @optional a b c d e)
	if(a == nil then
		printf(fmt)
	else
		printf(fmt a b c d e)
	)
)

procedure( boomflow_bridge_is_critical_stderr(line)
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

procedure( boomflow_form_file_exists(formFile @optional featureName)
let((ok name)
	ok = isFile(formFile)
	unless(ok
		name = featureName
		when(name == nil || name == ""
			name = "unknown"
		)
		printf(">>BoomFlow form file missing (%L): %L\n" name formFile)
	)
	ok
)
)

procedure( boomflow_tool_file_path(funcName)
let((toolsDir)
	toolsDir = strcat(boomflow_global->InstallPath "/Cadence/allegro/tools/")
	cond(
		(member(funcName '("boomflow_calculator_main"))
			strcat(toolsDir "calculator.il"))
		(member(funcName '("boomflow_Export_Symbol" "boomflow_GetSymbolList" "boomflow_ExportSymbols"))
			strcat(toolsDir "export_symbol.il"))
		(member(funcName '("boomflow_create_pad" "boomflow_CreatePad"))
			strcat(toolsDir "create_pad.il"))
		(member(funcName '("boomflow_AutoVia" "boomflow_AutoVia_Run"))
			strcat(toolsDir "auto_via.il"))
		(member(funcName '("boomflow_AddDynShape" "boomflow_AddDynShape_Run"))
			strcat(toolsDir "add_dyn_shape.il"))
		(member(funcName '("boomflow_CutClines_Lines_Shapes" "boomflow_Cline_Cross"))
			strcat(toolsDir "cut_link.il"))
		(member(funcName '("boomflow_Logo" "boomflow_Logo_BridgePlace" "boomflow_Logo_ApplyBmp" "boomflow_Logo_ApplyText" "boomflow_Silk_PlaceBmp" "boomflow_Silk_PlaceText"))
			strcat(toolsDir "silk.il"))
		(member(funcName '("boomflow_CreateFootprint"))
			strcat(toolsDir "create_library.il"))
		(member(funcName '("boomflow_GetInstalledPackages" "boomflow_InstallPackage" "boomflow_UninstallPackage" "boomflow_UpdatePackage"))
			strcat(toolsDir "package_manager.il"))
		(t nil)
	)
)
)
procedure( boomflow_load_skill_file(filePath)
let((encryptedPath password lowerPath)
	unless(filePath
		return(nil)
	)
	lowerPath = lowerCase(filePath)
	when(or(rexMatchp("\\.ile$" lowerPath) rexMatchp("\\.eil$" lowerPath))
		when(isFile(filePath)
			when(boundp('boomflow_skill_password)
				password = boomflow_skill_password
			)
			if(password && password != "" then
				return(load(filePath password))
			else
				return(load(filePath))
			)
		)
	)
	when(isFile(filePath)
		return(load(filePath))
	)
	encryptedPath = rexReplace("\\.il$" filePath ".ile" 0)
	when(encryptedPath && isFile(encryptedPath)
		when(boundp('boomflow_skill_password)
			password = boomflow_skill_password
		)
		if(password && password != "" then
			return(load(encryptedPath password))
		else
			return(load(encryptedPath))
		)
	)
	encryptedPath = rexReplace("\\.il$" filePath ".eil" 0)
	when(encryptedPath && isFile(encryptedPath)
		when(boundp('boomflow_skill_password)
			password = boomflow_skill_password
		)
		if(password && password != "" then
			return(load(encryptedPath password))
		else
			return(load(encryptedPath))
		)
	)
	nil
)
)
procedure( boomflow_call_runtime(funcName)
prog((ret toolFile)
	boomflow_ensure_runtime_loaded()
	; 懒加载：函数未定义时，查找并加载对应工具文件
	unless(getd(concat(funcName))
		toolFile = boomflow_tool_file_path(funcName)
		when(toolFile
			boomflow_load_skill_file(toolFile)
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
procedure( boomflow_menu_cut_clines_lines_shapes()
	boomflow_call_runtime("boomflow_CutClines_Lines_Shapes")
)
procedure( boomflow_menu_link_cline()
	boomflow_call_runtime("boomflow_Cline_Cross")
)
procedure( boomflow_menu_create_pad()
	boomflow_call_runtime("boomflow_create_pad")
)
procedure( boomflow_menu_auto_via()
	boomflow_call_runtime("boomflow_AutoVia")
)
procedure( boomflow_menu_add_dyn_shape()
	boomflow_call_runtime("boomflow_AddDynShape")
)
procedure( boomflow_menu_logo()
	boomflow_call_runtime("boomflow_Logo")
)
procedure( boomflow_menu_calculator()
	boomflow_call_runtime("boomflow_calculator_main")
)
procedure( boomflow_menu_export_symbols()
	boomflow_call_runtime("boomflow_Export_Symbol")
)
procedure( boomflow_menu_load(@optional window timerId_lj elapsedTime)
prog((port menuexit menuList tt menuListch chlist file line offset)
	file = axlTempFile()
	axlUIMenuDump(file)
	port = infile(file)
	menuexit = nil
	while(gets(line port)
		when(rexMatchp("https://github.com/whh5118/BoomFlow+" line)
			menuexit = t
		)
	)
	close(port)
	deleteFile(file)
	if(menuexit then
		return(t)
	else
		timerId = axlUIWTimerAdd(nil 5000 t 'boomflow_menu_load)
	)
	menuList = '(
		(popup "&BoomFlow")
			("[Working Directory]" "filemgr")
			("[Clean Directory]" "skill boomflow_Clean")
			(separator)
			(popup "Cut/Link")
			   ("Cut Clines/Lines/Shapes" "skill boomflow_menu_cut_clines_lines_shapes")
			   ("Link Cline" "skill boomflow_menu_link_cline")
			(end)
			(popup "Create")
			   ("Pad" "skill boomflow_menu_create_pad")
			   ("Gnd Vias" "skill boomflow_menu_auto_via")
			   ("Dynamic Shapes" "skill boomflow_menu_add_dyn_shape")
			   ("BMP Logo" "skill boomflow_menu_logo")
			(end)
			(popup "Utility Tools")
			   ("Calculator" "skill boomflow_menu_calculator")
			   ("Export Symbols" "skill boomflow_menu_export_symbols")
			(end)
			(separator)
			("[Tool About]" "http https://github.com/whh5118/BoomFlow")
		(end)
	)
	chlist = '(
		"&BoomFlow" "\274\270\302\245\277\306\274\274"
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
procedure( boomflow_Clean()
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
procedure( boomflow_bridge_get_tempdir()
let((tt)
	tt = getShellEnvVar("TEMP")
	unless(tt && tt != ""
		tt = getWorkingDir()
	)
	axlOSSlash(tt)
)
)
procedure( boomflow_temp_file_path(prefix suffix)
let((tmpRoot tag)
	tmpRoot = boomflow_bridge_get_tempdir()
	unless(boundp('boomflow_tmp_counter)
		boomflow_tmp_counter = 0
	)
	boomflow_tmp_counter = boomflow_tmp_counter + 1
	tag = sprintf(nil "%d" boomflow_tmp_counter)
	strcat(tmpRoot "/" prefix "_" tag suffix)
)
)

procedure( boomflow_bridge_function_defined(sym)
let((fn)
	fn = nil
	when(sym
		fn = getd(sym)
	)
	if(fn then t else nil)
)
)
procedure( boomflow_bridge_current_design_name()
let((ret name candidate parts)
	name = ""
	when(boomflow_bridge_function_defined('axlCurrentDesign)
		ret = errset(axlCurrentDesign() t)
		when(ret && stringp(car(ret))
			candidate = buildString(parseString(car(ret) "\r\n") " ")
			when(candidate != "" && candidate != "nil"
				name = candidate
			)
		)
	)
	when(name == ""
		when(boomflow_bridge_function_defined('axlDBGetDesign)
			ret = errset(axlDBGetDesign()->name t)
			when(ret && stringp(car(ret))
				candidate = buildString(parseString(car(ret) "\r\n") " ")
				when(candidate != "" && candidate != "nil"
					name = candidate
				)
			)
		)
	)
	when(name == ""
		ret = errset(axlOSSlash(getWorkingDir()) t)
		when(ret && stringp(car(ret))
			parts = axlDMFileParts(car(ret))
			when(parts
				candidate = car(last(parts))
				when(candidate && candidate != "" && candidate != "nil"
					name = candidate
				)
			)
		)
	)
	when(name != ""
		when(nindex(name "/")
			parts = axlDMFileParts(name)
			when(parts
				candidate = car(last(parts))
				when(candidate && candidate != ""
					name = candidate
				)
			)
		)
	)
	name = buildString(parseString(name "\r\n") " ")
	when(name == "nil" || name == "\"\"" || name == ""
		name = "unnamed.brd"
	)
	name
)
)
procedure( boomflow_bridge_ipc_available()
	and(boomflow_bridge_function_defined('ipcBeginProcess) boomflow_bridge_function_defined('ipcIsAliveProcess))
)
procedure( boomflow_bridge_is_tcp_server_alive()
prog((cid ret)
	unless(boundp('boomflow_global)
		return(nil)
	)
	cid = boomflow_global->BridgeTcpServerCid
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
procedure( boomflow_bridge_extract_message(@optional a b c)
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
procedure( boomflow_bridge_process_drain_cb(@optional window timerId elapsedTime)
	when(boundp('boomflow_global)
		boomflow_global->BridgeDrainTimerId = nil
		boomflow_bridge_process_pending()
	)
)
procedure( boomflow_bridge_schedule_drain()
	when(boundp('boomflow_global)
		unless(boomflow_global->BridgeDrainTimerId
			boomflow_global->BridgeDrainTimerId = axlUIWTimerAdd(nil 10 t 'boomflow_bridge_process_drain_cb)
		)
	)
)
procedure( boomflow_bridge_is_command_allowed(cmdExpr)
	; 允许 boomflow_ 前缀、progn() 包裹、load() 加载
	cond(
		(rexMatchp("^boomflow_" cmdExpr) t)
		(rexMatchp("^progn(" cmdExpr) t)
		(rexMatchp("^load(" cmdExpr) t)
		(t nil)
	)
)
procedure( boomflow_bridge_process_once()
prog((reqId cmdExpr ret status cid response)
	unless(boundp('boomflow_global)
		return(nil)
	)
	reqId = boomflow_global->BridgeCurrentRequestId
	cmdExpr = boomflow_global->BridgeCurrentCommand
	cid = boomflow_global->BridgeTcpServerCid
	unless(reqId && cmdExpr && cid
		return(nil)
	)
	status = "OK"
	boomflow_ensure_runtime_loaded()
	; 验证命令是否在允许的白名单内（errset 保护，防止异常锁死桥接）
	ret = errset(boomflow_bridge_is_command_allowed(cmdExpr) t)
	unless(ret && car(ret)
		when(ret
			; 白名单检查正常执行但返回 nil：命令被拒绝
			status = "ERROR:COMMAND_NOT_ALLOWED"
			boomflow_log_critical(">>BoomFlow TCP bridge: command rejected (not in allowed list): %s\n" cmdExpr)
		)
		unless(ret
			; 白名单检查本身出错：记录错误但放行命令以避免桥接锁死
			boomflow_log_critical(">>BoomFlow TCP bridge: whitelist check error, allowing command: %s\n" cmdExpr)
		)
		when(ret
			response = sprintf(nil "RESPONSE:%s:%s\n" reqId status)
			errset(ipcWriteProcess(cid response) t)
			boomflow_global->BridgeCurrentRequestId = nil
			boomflow_global->BridgeCurrentCommand = nil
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
		boomflow_log_critical(">>BoomFlow TCP bridge: failed to send response for request %s\n" reqId)
	)
	when(ret
		boomflow_log_info(">>BoomFlow TCP bridge: sent response for request %s\n" reqId)
	)
	boomflow_global->BridgeCurrentRequestId = nil
	boomflow_global->BridgeCurrentCommand = nil
	t
)
)
procedure( boomflow_bridge_process_pending()
prog((processed ret)
	unless(boundp('boomflow_global)
		return(nil)
	)
	when(boomflow_global->BridgeProcessing
		boomflow_global->BridgePending = t
		return(nil)
	)
	boomflow_global->BridgeProcessing = t
	processed = nil
	boomflow_global->BridgePending = nil
	; errset 保护：确保 BridgeProcessing 在异常时也能复位
	ret = errset(
		while(boomflow_bridge_process_once()
			processed = t
		)
	t)
	unless(ret
		boomflow_log_critical(">>BoomFlow TCP bridge: error in process_once loop, resetting state.\n")
		boomflow_global->BridgeCurrentRequestId = nil
		boomflow_global->BridgeCurrentCommand = nil
	)
	boomflow_global->BridgeProcessing = nil
	when(boomflow_global->BridgePending
		boomflow_global->BridgePending = nil
		ret = errset(
			while(boomflow_bridge_process_once()
				processed = t
			)
		t)
		unless(ret
			boomflow_log_critical(">>BoomFlow TCP bridge: error in pending process loop, resetting state.\n")
			boomflow_global->BridgeCurrentRequestId = nil
			boomflow_global->BridgeCurrentCommand = nil
		)
	)
	processed
)
)
procedure( boomflow_bridge_push_design_name(@optional window timerId elapsedTime)
let((name cid)
	when(boundp('boomflow_global)
		cid = boomflow_global->BridgeTcpServerCid
		when(cid
			name = boomflow_bridge_current_design_name()
			when(name && name != "" && name != "unnamed.brd"
				errset(ipcWriteProcess(cid sprintf(nil "NOTIFY:designName:%s\n" name)) t)
			)
		)
	)
)
)
procedure( boomflow_bridge_on_stdout(@optional a b c)
let((line port tokens requestId command status result)
	line = boomflow_bridge_extract_message(a b c)
	when(line && line != ""
		; TCP Server 启动完成，格式: READY:port
		when(rexMatchp("^READY:" line)
			tokens = parseString(line ":")
			when(length(tokens) >= 2
				port = atoi(cadr(tokens))
				when(boundp('boomflow_global)
					boomflow_global->BridgeTcpPort = port
					boomflow_global->BridgeMode = "tcp"
				)
				boomflow_log_info(">>BoomFlow TCP bridge ready on port: %d\n" port)
					axlUIWTimerAdd(nil 3000 nil 'boomflow_bridge_push_design_name)
			)
		)
		; TCP Server 收到请求，格式: REQUEST:requestId:command
		when(rexMatchp("^REQUEST:" line)
			tokens = parseString(line ":")
			when(length(tokens) >= 3
				requestId = cadr(tokens)
				command = buildString(cddr(tokens) ":")
				when(boundp('boomflow_global)
					boomflow_global->BridgeCurrentRequestId = requestId
					boomflow_global->BridgeCurrentCommand = command
					boomflow_global->BridgePending = t
				)
				boomflow_log_info(">>BoomFlow TCP bridge: received request %s\n" requestId)
				boomflow_bridge_schedule_drain()
			)
		)
	)
)
)
procedure( boomflow_bridge_on_stderr(@optional a b c)
let((line)
	line = boomflow_bridge_extract_message(a b c)
	when(line && line != ""
		when(boomflow_log_verbose || boomflow_bridge_is_critical_stderr(line)
			boomflow_log_critical(">>BoomFlow bridge stderr: %s\n" line)
		)
	)
)
)
procedure( boomflow_bridge_restart_watcher_cb(@optional window timerId elapsedTime)
	when(boundp('boomflow_global)
		boomflow_global->BridgeRestartTimerId = nil
		if(boomflow_bridge_start_tcp_server() then
			boomflow_log_info(">>BoomFlow TCP bridge restarted.\n")
		else
			boomflow_log_critical(">>BoomFlow TCP bridge restart failed, retrying.\n")
			unless(boomflow_global->BridgeRestartTimerId
				boomflow_global->BridgeRestartTimerId = axlUIWTimerAdd(nil 1000 t 'boomflow_bridge_restart_watcher_cb)
			)
		)
	)
)
procedure( boomflow_bridge_on_exit(@optional a b c)
	when(boundp('boomflow_global)
		boomflow_global->BridgeTcpServerCid = nil
		boomflow_global->BridgeTcpPort = nil
		boomflow_global->BridgeMode = nil
		unless(boomflow_global->BridgeRestartTimerId
			boomflow_global->BridgeRestartTimerId = axlUIWTimerAdd(nil 500 t 'boomflow_bridge_restart_watcher_cb)
		)
	)
	boomflow_log_critical(">>BoomFlow TCP bridge exited.\n")
)
procedure( boomflow_bridge_start_tcp_server()
prog((cmdLine ret cid scriptPath designName)
	unless(boundp('boomflow_global)
		defvar(boomflow_global ncons(nil))
	)
	when(boomflow_bridge_is_tcp_server_alive()
		return(t)
	)
	when(boomflow_global->BridgeTcpServerCid
		boomflow_global->BridgeTcpServerCid = nil
	)
	unless(boomflow_bridge_ipc_available()
		boomflow_log_critical(">>BoomFlow TCP bridge unavailable (ipcBeginProcess/ipcIsAliveProcess missing). Verify cdsServIpc is installed and in PATH.\n")
		return(nil)
	)
	scriptPath = strcat(boomflow_global->InstallPath "/Cadence/allegro/tcp_bridge_server.js")
	unless(isFile(scriptPath)
		boomflow_log_critical(">>BoomFlow TCP bridge server script not found: %s\n" scriptPath)
		return(nil)
	)
	unless(boomflow_global->BridgeInstanceId
		boomflow_global->BridgeInstanceId = axlTempFile()
	)
	designName = boomflow_bridge_current_design_name()
	cmdLine = sprintf(
		nil
		"node \"%s\" --instance-id \"%s\" --design-name \"%s\""
		scriptPath
		boomflow_global->BridgeInstanceId
		designName
	)
	ret = errset(ipcBeginProcess(cmdLine "" "boomflow_bridge_on_stdout" "boomflow_bridge_on_stderr" "boomflow_bridge_on_exit") t)
	unless(ret
		ret = errset(ipcBeginProcess(cmdLine "" 'boomflow_bridge_on_stdout 'boomflow_bridge_on_stderr 'boomflow_bridge_on_exit) t)
	)
	cid = nil
	when(ret
		cid = car(ret)
	)
	boomflow_global->BridgeTcpServerCid = cid
	when(cid
		boomflow_global->BridgeRestartTimerId = nil
		boomflow_log_info(">>BoomFlow TCP bridge server started: %L\n" cid)
		return(t)
	)
	boomflow_log_critical(">>BoomFlow TCP bridge server start failed.\n")
	nil
)
)
procedure( boomflow_bridge_init()
prog((tmpRoot bridgeDir)
	unless(boundp('boomflow_global)
		defvar(boomflow_global ncons(nil))
	)
	when(boomflow_bridge_is_tcp_server_alive()
		return(t)
	)
	when(boomflow_global->BridgeTcpServerCid
		boomflow_global->BridgeTcpServerCid = nil
	)
	tmpRoot = boomflow_bridge_get_tempdir()
	bridgeDir = strcat(tmpRoot "/boomflow_bridge")
	shell(sprintf(nil "cmd /c if not exist %L mkdir %L" bridgeDir bridgeDir))
	boomflow_global->BridgeDir = bridgeDir
	boomflow_global->BridgeProcessing = nil
	boomflow_global->BridgePending = nil
	boomflow_global->BridgeDrainTimerId = nil
	boomflow_global->BridgeRestartTimerId = nil
	boomflow_global->BridgeMode = nil
	boomflow_global->BridgeTcpPort = nil
	boomflow_global->BridgeTcpServerCid = nil
	unless(boomflow_global->BridgeInstanceId
		boomflow_global->BridgeInstanceId = axlTempFile()
	)
	if(boomflow_bridge_start_tcp_server() then
		boomflow_log_info(">>BoomFlow TCP bridge ready: %s\n" bridgeDir)
	else
		boomflow_log_critical(">>BoomFlow TCP bridge start failed, waiting for retry.\n")
		unless(boomflow_global->BridgeRestartTimerId
			boomflow_global->BridgeRestartTimerId = axlUIWTimerAdd(nil 1000 t 'boomflow_bridge_restart_watcher_cb)
		)
	)
)
)
procedure( boomflow_int()
prog((file port InstallPath tt)
	unless(boundp('boomflow_global)
		defvar(boomflow_global ncons(nil))
	)
	InstallPath = nil
	tt = setof(x0 getSkillPath() (isFile(strcat(x0 "/allegro.ilinit")) == t))
	when(tt
			file = strcat(axlOSSlash(car(tt)) "/allegro.ilinit")
			port = infile(file)
			while(gets(n0 port)
				when(rexMatchp("load.*boomflow_bridge.il\")+" n0)
					InstallPath = axlOSSlash(cadr(parseString(n0 " ()\t\n\"")))
					if(rexMatchp("/Cadence/allegro/boomflow_bridge.il$" InstallPath) then
						InstallPath = buildString(reverse(cdddr(reverse(parseString(InstallPath "/\\")))) "/")
					else
						if(rexMatchp("/Cadence/boomflow_bridge.il$" InstallPath) then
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
	boomflow_global->InstallPath = InstallPath
	boomflow_global->RuntimeLoaded = t
	boomflow_bridge_init()
	axlCmdRegister("BoomFlow" 'boomflow_menu_load ?cmdType "general")
	boomflow_menu_load()
	printf("\n\n>>BoomFlow loaded. If menu is not visible, run command: BoomFlow\n\n")
)
)
procedure( boomflow_install()
let((tt file port)
		tt = setof(x0 getSkillPath() (isFile(strcat(x0 "/allegro.ilinit")) == t))
		when(tt
			file = strcat(axlOSSlash(car(tt)) "/allegro.ilinit")
			port = outfile(file "a")
			fprintf(port "\nload(%L)" strcat(getWorkingDir() "/Cadence/allegro/boomflow_bridge.il"))
			close(port)
		)
	)
)
boomflow_int()
