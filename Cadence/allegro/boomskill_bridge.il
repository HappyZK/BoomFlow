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

procedure( boomskill_call_runtime(funcName)
prog((ret)
	boomskill_ensure_runtime_loaded()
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
;------????????????--------------
;------??????
procedure( boomskill_calculator_main()
prog((form)
	form = boomskill_calculator_createform()
	when(form
		boomskill_calculator_int_var(form)
		boomskill_calculator_update_form(form)
	)
)
)


;------????form
procedure( boomskill_calculator_createform()
let((file port form)
	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_calculator.form")
	form = nil
	when(boomskill_form_file_exists(file "calculator")
		when(boundp('calculator_form)
			when(axlIsFormType(eval('calculator_form))
				axlFormClose(eval('calculator_form))
			)
		)
		form = axlFormCreate('calculator_form file nil 'boomskill_calculator_CB t)
	)
	form
)
)


;------form?????
procedure( boomskill_calculator_int_var(form)
let(()
	form->var = ncons(nil)
	form->var->mils_input = nil
	form->var->mm_input = nil
)
)

;------form????
procedure( boomskill_calculator_update_form(form)
let((tt)
	
	foreach(n0 form->var->?
		tt = member(n0 form->var)
		axlFormSetField(form symbolToString(car(tt)) cadr(tt))
	)
	axlFormAutoResize(form)
	axlFormDisplay(form)
)
)

;------form????????
procedure( boomskill_calculator_CB(form)
let((tt update)
	update = t
	case(form->curField
		("mils_input"
			if(rexMatchp("[^0-9.]+" form->curValue) then
				axlUIWPrint(form "\312\344\310\353\264\355\316\363")
			else
				tt = evalstring(form->curValue)
				if(tt > 393700787 then
					axlUIWPrint(form "\312\344\310\353\264\355\316\363")
				else
					form->var->mils_input = form->curValue
			  	form->var->mm_input = sprintf(nil "%.3g" axlMKSConvert(tt "MILS" "MM"))
				)
			)
		)
	
    ("mm_input"
	 		if(rexMatchp("[^0-9.]+" form->curValue) then 
				axlUIWPrint(form "\312\344\310\353\264\355\316\363")
			else 
				tt = evalstring(form->curValue)
				println(tt)
				if(tt > 2539999 then
					axlUIWPrint(form "\312\344\310\353\264\355\316\363")
				else
					form->var->mm_input = form->curValue
					
					form->var->mils_input = sprintf(nil "%g" axlMKSConvert(tt "MM" "MILS"))
				)
			)
	  	t
    )
    (t
    	update = nil
    )
	)
	when(update
		boomskill_calculator_update_form(form)
	)
)
)

;---------???????--------
;	2019-09-13?????
; 2019-05-15 maintenance notes
;---------
procedure( boomskill_Export_Symbol()
let((form)

	form = boomskill_Export_Symbol_createform()
	when(form
		boomskill_Export_Symbol_int_var(form)
		boomskill_Export_Symbol_update_form(form)
	)

)
)

procedure( boomskill_Export_Symbol_createform()
let((file form)
	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_Export_Symbol.form")
	form = nil
	when(boomskill_form_file_exists(file "export_symbol")
		when(boundp('exportsymbol_form)
			when(axlIsFormType(eval('exportsymbol_form))
				axlFormClose(eval('exportsymbol_form))
			)
		)
		form = axlFormCreate('exportsymbol_form file nil 'boomskill_Export_Symbol_CB t)
	)
	form

)
)

procedure( boomskill_Export_Symbol_CB(form)
let((tt symdefs OldDir SavePath symdefids)
	case(form->curField
		("export"
			SavePath = axlDMDirectoryBrowse("." t ?title "Pick a directory")
			when(SavePath
				when(length(axlSubclassRoute(?field 'isEtch)) == 2
					axlLayerCreateCrossSection("BOTTOM" "Conductor" "Copper" "GT0")
					axlLayerCreateCrossSection("BOTTOM" "DIELECTRIC" "FR-4" "GT1")
				)
	
				symdefs = nil
				foreach(n0 setof(x0 form->Items (axlFormTreeViewGetSelectState(form "symbols" x0) == 1))
					symdefs = cons(axlFormTreeViewGetLabel(form "symbols" n0) symdefs)
				)
				symdefids = setof(x0 axlDBGetDesign()->symdefs (member(x0->name symdefs) != nil))
				
				foreach(n0 symdefids
					axlWritePackageFile(n0 SavePath)
				)
				when(axlLayerGet("ETCH/GT0")
					axlDeleteObject(axlLayerGet("ETCH/GT0"))
				)
				when(axlLayerGet("ETCH/GT1")
					axlDeleteObject(axlLayerGet("ETCH/GT1"))
				)
			)
		)
	)
)
)


procedure( boomskill_Export_Symbol_int_var(form)
let(()
	tt = setof(x0 axlDBGetDesign()->symdefs (x0->instances != nil))
	form->symbols = sort(tt~>name 'axlStrcmpAlpNum)
)
)

procedure( boomskill_Export_Symbol_update_form(form)
let((tt)
	unless(form->isChanged
		form->Items = nil
		foreach(n0 form->symbols
			tt = axlFormTreeViewAddItem(form "symbols" n0 nil nil t 4 nil nil)
			form->Items = cons(tt form->Items)
		)
	)
	axlFormAutoResize(form)
	axlFormDisplay(form)

)
)


;--------????????--------
; 2019-05-15 maintenance notes

;---------------



procedure( boomskill_create_pad()
let((form)

	form = boomskill_create_pad_createform()
	when(form
		boomskill_create_pad_int_var(form)
		boomskill_create_pad_update_form(form)
	)

)
)


procedure( boomskill_create_pad_createform()
let((file form)
	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_create_pad.form")
	form = nil
	when(boomskill_form_file_exists(file "create_pad")
		when(boundp('createpad_form)
			when(axlIsFormType(eval('createpad_form))
				axlFormClose(eval('createpad_form))
			)
		)
		form = axlFormCreate('createpad_form file nil 'boomskill_create_pad_CB t)
	)
	form
	
)
)

procedure( boomskill_create_pad_int_var(form)
let(()
	
	form->pop = ncons(nil)
	form->pop->padtype = list(
		list("\261\355\314\371" "padtype_smd")
		list("\315\250\277\327" "padtype_hole")
		list("\271\375\277\327" "padtype_via")
	)
	form->var = ncons(nil)
	form->var->padtype = cadar(form->pop->padtype)
	
	form->var->rec_pad = t
	form->var->unitsel = "mil"
	form->var->pad_name = "smd100_80"
	form->var->value_W = 100.
	form->var->value_H = 80.
	form->var->value_D1 = 40.
	form->var->value_D2 = 60.
	form->var->sold_val = 4.
	
	form->var->cir_cir_hole = t
	
	form->vis = ncons(nil)
	form->vis->rec_pad = 1
	form->vis->cir_pad = 1
	form->vis->obl_pad = 1
	form->vis->cir_cir_hole = 0
	form->vis->cir_Rec_hole = 0
	form->vis->cir_oval_hole = 0
	form->vis->oval_oval_hole = 0
	form->vis->nth_hole = 0
	
	form->vis->W_name = 1
	form->vis->value_W = 1
	form->vis->H_name = 1
	form->vis->value_H = 1
	form->vis->D1_name = 0
	form->vis->value_D1 = 0
	form->vis->D2_name = 0
	form->vis->value_D2 = 0
t
)
)


procedure( boomskill_create_pad_CB(form)
let((SavePath tt)
	case(form->curField
		("pad_name" | "value_W" | "value_H" | "value_D1" | "value_D2" | "sold_val"
			evalstring(sprintf(nil "form->var->%s = %L" form->curField form->curValue))
			when(form->curField == "pad_name"
				form->var->pad_name = lowerCase(form->curValue)
			)
		)
		("unitsel"
			form->var->value_W = axlMKSConvert(form->var->value_W form->var->unitsel form->curValue)
			form->var->value_H = axlMKSConvert(form->var->value_H form->var->unitsel form->curValue)
			form->var->value_D1 = axlMKSConvert(form->var->value_D1 form->var->unitsel form->curValue)
			form->var->value_D2 = axlMKSConvert(form->var->value_D2 form->var->unitsel form->curValue)
			form->var->sold_val = axlMKSConvert(form->var->sold_val form->var->unitsel form->curValue)
			form->var->unitsel = form->curValue
		)
		("rec_pad" | "cir_pad" | "obl_pad"
			foreach(n0 list("rec_pad" "cir_pad" "obl_pad")
				evalstring(sprintf(nil "form->var->%s = axlFormGetField(form %L)" n0 n0))
			)
		)
		("cir_cir_hole" | "cir_Rec_hole" | "cir_oval_hole" | "oval_oval_hole" | "nth_hole"
			foreach(n0 list("cir_cir_hole" "cir_Rec_hole" "cir_oval_hole" "oval_oval_hole" "nth_hole")
				evalstring(sprintf(nil "form->var->%s = axlFormGetField(form %L)" n0 n0))
			)
		)
		("cpad"
			SavePath = axlDMDirectoryBrowse("." t ?title "Pick a directory")
			when(SavePath
				tt = boomskill_create_pad_CreateAction(form)
				when(tt
					axlOSFileMove(tt strcat(SavePath "/" tt))
				)
			)
		)
		("padtype"
			form->var->padtype = form->curValue
			form->var->sold_val = 4.
			form->var->rec_pad = t
			form->var->cir_pad = nil
			form->var->obl_pad = nil
			form->var->cir_cir_hole = t
			form->var->cir_Rec_hole = nil
			form->var->cir_oval_hole = nil
			form->var->oval_oval_hole = nil
			form->var->nth_hole = nil
			
			case(form->curValue
				("padtype_smd"
					form->vis->rec_pad = 1
					form->vis->cir_pad = 1
					form->vis->obl_pad = 1
					form->vis->cir_cir_hole = 0
					form->vis->cir_Rec_hole = 0
					form->vis->cir_oval_hole = 0
					form->vis->oval_oval_hole = 0
					form->vis->nth_hole = 0
				)
				("padtype_hole"
					form->vis->rec_pad = 0
					form->vis->cir_pad = 0
					form->vis->obl_pad = 0
					form->vis->cir_cir_hole = 1
					form->vis->cir_Rec_hole = 1
					form->vis->cir_oval_hole = 1
					form->vis->oval_oval_hole = 1
					form->vis->nth_hole = 1
				)
				("padtype_via"
					form->vis->rec_pad = 0
					form->vis->cir_pad = 0
					form->vis->obl_pad = 0
					form->vis->cir_cir_hole = 0
					form->vis->cir_Rec_hole = 0
					form->vis->cir_oval_hole = 0
					form->vis->oval_oval_hole = 0
					form->vis->nth_hole = 0
					form->var->sold_val = 0.
				)
			)
		)
	)
	unless(form->curField == ""
		boomskill_create_pad_update_form(form)
	)
t
)
)


procedure( boomskill_create_pad_update_form(form)
let((tt)
	
	form->var->W_name = "W"
	form->var->H_name = "H"
	case(form->var->padtype
		("padtype_smd"
			form->vis->D1_name = 0
			form->vis->value_D1 = 0
			form->vis->D2_name = 0
			form->vis->value_D2 = 0
			if(form->var->cir_pad then
				form->vis->H_name = 0
				form->vis->value_H = 0
			else
				form->vis->H_name = 1
				form->vis->value_H = 1
			)
		)
		("padtype_hole"
			form->vis->W_name = 1
			form->vis->value_W = 1
			form->vis->H_name = 1
			form->vis->value_H = 1
			form->vis->D1_name = 0
			form->vis->value_D1 = 0
			form->vis->D2_name = 0
			form->vis->value_D2 = 0
			cond(
				(form->var->cir_cir_hole
					form->var->W_name = "D0"
					form->vis->H_name = 0
					form->vis->value_H = 0
					form->vis->D1_name = 1
					form->vis->value_D1 = 1
				)
				(form->var->cir_Rec_hole
					form->vis->H_name = 0
					form->vis->value_H = 0
					form->vis->D1_name = 1
					form->vis->value_D1 = 1
				)
				(form->var->cir_oval_hole
					form->vis->D1_name = 1
					form->vis->value_D1 = 1
				)
				(form->var->oval_oval_hole
					form->vis->D1_name = 1
					form->vis->value_D1 = 1
					form->vis->D2_name = 1
					form->vis->value_D2 = 1
				)
				(form->var->nth_hole
					form->vis->W_name = 0
					form->vis->value_W = 0
					form->var->H_name = "D1"
				)
			)
		)
		("padtype_via"
			form->var->W_name = "D0"
			form->var->H_name = "D1"
		)
	)
	
	boomskill_create_pad_RenamePad(form)
	foreach(n0 form->vis->?
		tt = member(n0 form->vis)
		axlFormSetFieldVisible(form symbolToString(car(tt)) cadr(tt))
	)
	foreach(n0 form->pop->?
		tt = member(n0 form->pop)
		axlFormBuildPopup(form symbolToString(car(tt)) cadr(tt))
	)
	foreach(n0 form->var->?
		tt = member(n0 form->var)
		axlFormSetField(form symbolToString(car(tt)) cadr(tt))
	)
	handle = axlGRPDrwInit(form "pad_view" 'boomskill_create_pad_GrawView)
	handle->form = form
	unless(member(form->curField list("pad_name" "unitsel" "value_W" "value_H" "value_D1" "value_D2" "sold_val" "cpad"))
		axlGRPDrwUpdate(handle)
	)
	axlFormAutoResize(form)
	axlFormDisplay(form)

)
)


procedure( boomskill_create_pad_GrawView(handle)
let((form s_xy xy_l xy_r)
	form = handle->form
	cond(
		(form->var->padtype == "padtype_smd"
			axlGRPDrwMapWindow(handle 200 200)
			putprop(handle "white" 'color)
			putprop(handle "filled" 'fill)
			axlGRPDrwRectangle(handle '(0 0) '(200 200))
			cond(
				(form->var->rec_pad
					putprop(handle "red" 'color)
					axlGRPDrwRectangle(handle 40:60 160:140)
					putprop(handle "black" 'color)
					axlGRPDrwLine(handle list(40:50 40:30))
					axlGRPDrwLine(handle list(160:50 160:30))
					axlGRPDrwText(handle 90:30 "W")
					axlGRPDrwLine(handle list(170:60 190:60))
					axlGRPDrwLine(handle list(170:140 190:140))
					axlGRPDrwText(handle 175:90 "H")
				)
				(form->var->cir_pad
			    putprop(handle "red" 'color)
			    axlGRPDrwCircle(handle 100:100 65)
					putprop(handle "black" 'color)
					axlGRPDrwLine(handle list(35:70 35:10))
					axlGRPDrwLine(handle list(165:70 165:10))
					axlGRPDrwText(handle 90:10 "W")
				)
				(form->var->obl_pad
					putprop(handle "red" 'color)
					axlGRPDrwCircle(handle 70:100 30)
					axlGRPDrwRectangle(handle 70:70 130:130)
					axlGRPDrwCircle(handle 130:100 30)
					putprop(handle "black" 'color)
					axlGRPDrwLine(handle list(40:60 40:30))
					axlGRPDrwLine(handle list(160:60 160:30))
					axlGRPDrwText(handle 90:40 "W")
					axlGRPDrwLine(handle list(170:70 190:70))
					axlGRPDrwLine(handle list(170:130 190:130))
					axlGRPDrwText(handle 175:90 "H")
				)
			)
		)
		(form->var->padtype == "padtype_hole"
			axlGRPDrwMapWindow(handle 200 200)
			putprop(handle "white" 'color)
			putprop(handle "filled" 'fill)
			axlGRPDrwRectangle(handle 0:0 200:200)
			cond(
				(form->var->cir_cir_hole
					putprop(handle "red" 'color)
					axlGRPDrwCircle(handle 100:100 60)
					putprop(handle "black" 'color)
					axlGRPDrwCircle(handle 100:100 30)
					axlGRPDrwLine(handle list(40:60 40:10))
					axlGRPDrwLine(handle list(160:60 160:10))
					axlGRPDrwText(handle 90:10 "D0")
					axlGRPDrwLine(handle list(80:170 80:190))
					axlGRPDrwLine(handle list(120:170 120:190))
					axlGRPDrwText(handle 90:170 "D1")
				)
				(form->var->cir_Rec_hole
					putprop(handle "red" 'color)
					axlGRPDrwRectangle(handle 40:40 160:160)
					putprop(handle "black" 'color)
					axlGRPDrwCircle(handle 100:100 30)
					axlGRPDrwLine(handle list(40:30 40:10))
					axlGRPDrwLine(handle list(160:30 160:10))
					axlGRPDrwText(handle 90:10 "W")
					axlGRPDrwLine(handle list(80:170 80:190))
					axlGRPDrwLine(handle list(120:170 120:190))
					axlGRPDrwText(handle 90:170 "D1")
				)
				(form->var->cir_oval_hole
					putprop(handle "red" 'color)
					axlGRPDrwCircle(handle 60:100 30)
					axlGRPDrwCircle(handle 140:100 30)
					axlGRPDrwRectangle(handle 60:70 140:130)
					putprop(handle "black" 'color)
					axlGRPDrwCircle(handle 100:100 20)
					axlGRPDrwLine(handle list(30:60 30:40))
					axlGRPDrwLine(handle list(170:60 170:40))
					axlGRPDrwText(handle 90:40 "W")
					axlGRPDrwLine(handle list(180:70 200:70))
					axlGRPDrwLine(handle list(180:130 200:130))
					axlGRPDrwText(handle 180:90 "H")
					axlGRPDrwLine(handle list(80:140 80:160))
					axlGRPDrwLine(handle list(120:140 120:160))
					axlGRPDrwText(handle 90:140 "D1")
				)
				(form->var->oval_oval_hole
					putprop(handle "red" 'color)
					axlGRPDrwCircle(handle 60:100 30)
					axlGRPDrwCircle(handle 140:100 30)
					axlGRPDrwRectangle(handle 60:70 140:130)
					putprop(handle "black" 'color)
					axlGRPDrwCircle(handle 80:100 20)
					axlGRPDrwCircle(handle 120:100 20)
					axlGRPDrwRectangle(handle 80:80 120:120)
					axlGRPDrwLine(handle list(30:60 30:40))
					axlGRPDrwLine(handle list(170:60 170:40))
					axlGRPDrwText(handle 90:40 "W")
					axlGRPDrwLine(handle list(180:70 200:70))
					axlGRPDrwLine(handle list(180:130 200:130))
					axlGRPDrwText(handle 180:90 "H")
					axlGRPDrwLine(handle list(20:80 0:80))
					axlGRPDrwLine(handle list(20:120 0:120))
					axlGRPDrwText(handle 0:90 "D1")
					axlGRPDrwLine(handle list(60:140 60:160))
					axlGRPDrwLine(handle list(140:140 140:160))
					axlGRPDrwText(handle 90:140 "D2")
				)
				(form->var->nth_hole
					putprop(handle "black" 'color)
					axlGRPDrwCircle(handle 100:100 30)
					axlGRPDrwLine(handle list(140:70 160:70))
					axlGRPDrwLine(handle list(140:130 160:130))
					axlGRPDrwText(handle 140:90 "D1")
				)
			)
		)
		(form->var->padtype == "padtype_via"
			axlGRPDrwMapWindow(handle 200 200)
			putprop(handle "white" 'color)
			putprop(handle "filled" 'fill)
			axlGRPDrwRectangle(handle 0:0 200:200)
			putprop(handle "blue" 'color)
			axlGRPDrwCircle(handle 100:100 60)
			putprop(handle "black" 'color)
			axlGRPDrwCircle(handle 100:100 30)
			axlGRPDrwLine(handle list(40:60 40:10))
			axlGRPDrwLine(handle list(160:60 160:10))
			axlGRPDrwText(handle 90:10 "D0")
			axlGRPDrwLine(handle list(170:70 190:70))
			axlGRPDrwLine(handle list(170:130 190:130))
			axlGRPDrwText(handle 170:90 "D1")
		)
		
	)
)
)


procedure( boomskill_create_pad_RenamePad(form)
let((ttW ttH ttD1 ttD2)
	case(form->var->padtype
		("padtype_smd"
			if(form->var->unitsel == "mm" then
				ttW = parseString(sprintf(nil "%.2f" form->var->value_W) ".")
				ttH = parseString(sprintf(nil "%.2f" form->var->value_H) ".")
			else
				ttW = parseString(sprintf(nil "%L" form->var->value_W) ".")
				ttH = parseString(sprintf(nil "%L" form->var->value_H) ".")
			)
			cond(
				(form->var->rec_pad
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "smd%sm%s_%sm%s" car(ttW) cadr(ttW) car(ttH) cadr(ttH))
					else
						form->var->pad_name = sprintf(nil "smd%s_%s" car(ttW) car(ttH))
					)
				)
				(form->var->cir_pad
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "ball%sm%s" car(ttW) cadr(ttW))
					else
						form->var->pad_name = sprintf(nil "ball%s" car(ttW))
					)
				)
				(form->var->obl_pad
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "smd%sm%s_%sm%sob" car(ttW) cadr(ttW) car(ttH) cadr(ttH))
					else
						form->var->pad_name = sprintf(nil "smd%s_%sob" car(ttW) car(ttH))
					)
				)
			)
		)
		("padtype_hole"
			if(form->var->unitsel == "mm" then
				ttW = parseString(sprintf(nil "%.2f" form->var->value_W) ".")
				ttH = parseString(sprintf(nil "%.2f" form->var->value_H) ".")
				ttD1 = parseString(sprintf(nil "%.2f" form->var->value_D1) ".")
				ttD2 = parseString(sprintf(nil "%.2f" form->var->value_D2) ".")
			else
				ttW = parseString(sprintf(nil "%L" form->var->value_W) ".")
				ttH = parseString(sprintf(nil "%L" form->var->value_H) ".")
				ttD1 = parseString(sprintf(nil "%.2f" form->var->value_D1) ".")
				ttD2 = parseString(sprintf(nil "%.2f" form->var->value_D2) ".")
			)
			cond(
				(form->var->cir_cir_hole
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "pad%sm%scir%sm%sd" car(ttW) cadr(ttW) car(ttH) cadr(ttH))
					else
						form->var->pad_name = sprintf(nil "pad%scir%sd" car(ttW) car(ttH))
					)
				)
				(form->var->cir_Rec_hole
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "pad%sm%ssq%sm%sd" car(ttW) cadr(ttW) car(ttH) cadr(ttH))
					else
						form->var->pad_name = sprintf(nil "pad%ssq%sd" car(ttW) car(ttH))
					)
				)
				(form->var->cir_oval_hole
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "pad%sm%sx%sm%sob%sm%sd" car(ttW) cadr(ttW) car(ttH) cadr(ttH) car(ttD1) cadr(ttD1))
					else
						form->var->pad_name = sprintf(nil "pad%sx%sob%sd" car(ttW) car(ttH) car(ttD1))
					)
				)
				(form->var->oval_oval_hole
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "pad%sm%sx%sm%sob%sm%sx%sm%sd" car(ttW) cadr(ttW) car(ttH) cadr(ttH) car(ttD1) cadr(ttD1) car(ttD2) cadr(ttD2))
					else
						form->var->pad_name = sprintf(nil "pad%sx%sob%sx%sd" car(ttW) car(ttH) car(ttD1) car(ttD2))
					)
				)
				(form->var->nth_hole
					if(form->var->unitsel == "mm" then
						form->var->pad_name = sprintf(nil "npad%sm%scir" car(ttH) cadr(ttH))
					else
						form->var->pad_name = sprintf(nil "npad%scir" car(ttH))
					)
				)
			)
		)
		("padtype_via"
			if(form->var->unitsel == "mm" then
				ttW = parseString(sprintf(nil "%.2f" form->var->value_W) ".")
				ttH = parseString(sprintf(nil "%.2f" form->var->value_H) ".")
				form->var->pad_name = sprintf(nil "via%sm%s_%sm%s" car(ttW) cadr(ttW) car(ttH) cadr(ttH))
			else
				ttW = parseString(sprintf(nil "%L" form->var->value_W) ".")
				ttH = parseString(sprintf(nil "%L" form->var->value_H) ".")
				form->var->pad_name = sprintf(nil "via%s_%s" car(ttW) car(ttH))
			)
		)
	)
)
)

procedure( boomskill_create_pad_CreateAction(form)
let((ttW ttH ttD1 ttD2 ttS figure file)
	file = nil
	case(form->var->padtype
		("padtype_smd"
			if(form->var->unitsel == "mm" then
				ttW = axlMKS2UU(sprintf(nil "%.2f mm" form->var->value_W))
				ttH = axlMKS2UU(sprintf(nil "%.2f mm" form->var->value_H))
				ttS = axlMKS2UU(sprintf(nil "%.2f mm" form->var->sold_val))
			else
				ttW = axlMKS2UU(sprintf(nil "%L mil" form->var->value_W))
				ttH = axlMKS2UU(sprintf(nil "%L mil" form->var->value_H))
				ttS = axlMKS2UU(sprintf(nil "%L mil" form->var->sold_val))
			)
			cond(
				(form->var->rec_pad
					figure = 'RECTANGLE
					when(ttH == ttW
						figure = 'SQUARE
					)
				)
				(form->var->cir_pad
					figure = 'CIRCLE
					ttH = ttW
				)
				(form->var->obl_pad
					figure = 'OBLONG_X
				)
			)
	    pad_list = cons(make_axlPadStackPad(?layer "TOP" ?type 'REGULAR	
	    	?figure figure ?figureSize (ttW:ttH)) nil
	    )
	    pad_list = cons(make_axlPadStackPad(?layer "SOLDERMASK_TOP" ?type 'REGULAR 
	    	?figure figure ?figureSize (ttW+ttS):(ttH+ttS)) pad_list
	    )
	    pad_list = cons(make_axlPadStackPad(?layer "PASTEMASK_TOP" ?type 'REGULAR	
	    	?figure figure ?figureSize (ttW:ttH)) pad_list
	    )
	    axlDBCreatePadStack(form->var->pad_name nil pad_list t)
			when(axlPadstackToDisk(form->var->pad_name)
				file = strcat(form->var->pad_name ".pad")
			)
		)
		("padtype_hole" | "padtype_via"
			if(form->var->unitsel == "mm" then
				ttW = axlMKS2UU(sprintf(nil "%.2f mm" form->var->value_W))
				ttH = axlMKS2UU(sprintf(nil "%.2f mm" form->var->value_H))
				ttD1 = axlMKS2UU(sprintf(nil "%.2f mm" form->var->value_D1))
				ttD2 = axlMKS2UU(sprintf(nil "%.2f mm" form->var->value_D2))
				ttS = axlMKS2UU(sprintf(nil "%.2f mm" form->var->sold_val))
			else
				ttW = axlMKS2UU(sprintf(nil "%L mil" form->var->value_W))
				ttH = axlMKS2UU(sprintf(nil "%L mil" form->var->value_H))
				ttD1 = axlMKS2UU(sprintf(nil "%L mil" form->var->value_D1))
				ttD2 = axlMKS2UU(sprintf(nil "%L mil" form->var->value_D2))
				ttS = axlMKS2UU(sprintf(nil "%L mil" form->var->sold_val))
			)
			drill_data = make_axlPadStackDrill(?drillDiameter ttD1 ?figure 'CIRCLE 
				?drillChar sprintf(nil "%L" ttD1) ?figureSize ttD1:ttD1 ?plating 'PLATED
			)
			cond(
				(form->var->cir_cir_hole || form->var->padtype == "padtype_via"
					figure = 'CIRCLE
					ttH = ttW
				)
				(form->var->cir_Rec_hole
					figure = 'SQUARE
					ttH = ttW
				)
				(form->var->cir_oval_hole
					figure = 'OBLONG_X
				)
				(form->var->oval_oval_hole
					figure = 'OBLONG_X
			    drill_data = make_axlPadStackDrill(?holeType 'OVAL_SLOT ?slotSize ttD2:ttD1
				    ?figure 'OBLONG_X ?drillChar sprintf(nil "%L" ttD1) ?plating 'PLATED
				  )
				)
				(form->var->nth_hole
					drill_data = make_axlPadStackDrill(?drillDiameter ttD1 ?figure 'CIRCLE 
						?drillChar sprintf(nil "%L" ttD1) ?figureSize ttD1:ttD1 ?plating 'NON_PLATED
					)
					figure = 'CIRCLE
					ttD1 = ttH
					ttW = ttH
				)
			)
			pad_list = cons(make_axlPadStackPad(?layer "TOP" ?type 'REGULAR	
				?figure figure ?figureSize ttW:ttH) nil
			)
			pad_list = cons(make_axlPadStackPad(?layer "DEFAULT INTERNAL" ?type 'REGULAR 
				?figure figure ?figureSize ttW:ttH) pad_list
			)
			pad_list = cons(make_axlPadStackPad(?layer "BOTTOM" ?type 'REGULAR 
				?figure figure ?figureSize ttW:ttH) pad_list
			)
			unless(ttS == 0
				pad_list = cons(make_axlPadStackPad(?layer "SOLDERMASK_TOP" ?type 'REGULAR 
					?figure figure ?figureSize (ttW+ttS):(ttH+ttS)) pad_list
				)
				pad_list = cons(make_axlPadStackPad(?layer "SOLDERMASK_BOTTOM" ?type 'REGULAR	
					?figure figure ?figureSize (ttW+ttS):(ttH+ttS)) pad_list
				)
			)
			axlDBCreatePadStack(form->var->pad_name drill_data pad_list t)
			when(axlPadstackToDisk(form->var->pad_name)
				file = strcat(form->var->pad_name ".pad")
			)
		)
	)
	file
)
)



procedure( boomskill_AutoVia()
let((form)

	form = boomskill_AutoVia_createform()
	when(form
		boomskill_AutoVia_int_var(form)
		boomskill_AutoVia_update_form(form)
	)

)
)



procedure( boomskill_AutoVia_createform()
let((file form)
	
	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_AutoVia.form")
	form = nil
	when(boomskill_form_file_exists(file "auto_via")
		when(boundp('AutoVia_form)
			when(axlIsFormType(eval('AutoVia_form))
				axlFormClose(eval('AutoVia_form))
			)
		)
		form = axlFormCreate('AutoVia_form file nil 'boomskill_AutoVia_CB t)
	)
	form
)
)



procedure( boomskill_AutoVia_CB(form)
prog(()
	when(!axlOKToProceed() 
	  axlUIConfirm("Please Finish current command!") 
	  return(nil)
	)
	case(form->curField
		("viasel" | "via_svalue" | "via_space" ;| "placetype"
			evalstring(sprintf(nil "form->var->%s = %L" form->curField form->curValue))
		)
		("unitsel"
			form->var->via_svalue = axlMKSConvert(form->var->via_svalue form->var->unitsel form->curValue)
			form->var->via_space = axlMKSConvert(form->var->via_space form->var->unitsel form->curValue)
			form->var->unitsel = form->curValue
		)
		("addvias"
			axlDBTransactionMark(form->mark)
			if(form->var->placetype == "matrixSel" then
				axlDBCloak('boomskill_AutoVia_Matrix(form) 'shape)
			else
				boomskill_AutoVia_Side(form)
			)
		)
		("delvia"
			axlDBTransactionOops(form->mark)
		)
		(t
			axlDBTransactionCommit(form->mark)
			return(nil)
		)
	)
	boomskill_AutoVia_update_form(form)
)
)


procedure( boomskill_AutoVia_int_var(form)
let((sels vianame)
	axlClearSelSet()
	axlSetFindFilter(?enabled list("NOALL" "invisible" "VIAS") ?onButtons list("VIAS"))
	axlAddSelectAll()
	vianame = nil
	form->viaids = nil
	foreach(n0 axlGetSelSet()
		unless(member(n0->name vianame)
			vianame = cons(n0->name vianame)
			form->viaids = cons(list(n0->name n0) form->viaids)
		)
	)
	axlClearSelSet()
	form->pop = ncons(nil)
	form->pop->viasel = vianame
	form->pop->unitsel = list("mm" "mil")
	form->pop->placetype = list(list("\276\330\325\363" "matrixSel") list("\260\345\261\337" "sideSel"))
	form->pop->gndname = rexMatchList("GND" axlDBGetDesign()->nets~>name)
	
	form->var = ncons(nil)
	form->var->via_svalue = 10.
	form->var->via_space = 100.
	form->var->viasel = car(vianame)
	form->var->unitsel = "mil"
	form->var->placetype = "matrixSel"
	form->var->gndname = car(form->pop->gndname)
	
	form->mark = axlDBTransactionStart()
)
)


procedure( boomskill_AutoVia_update_form(form)
let((tt)
	
	foreach(n0 form->pop->?
		tt = member(n0 form->pop)
		axlFormBuildPopup(form symbolToString(car(tt)) cadr(tt))
	)
	foreach(n0 form->var->?
		tt = member(n0 form->var)
		axlFormSetField(form symbolToString(car(tt)) cadr(tt))
	)
	axlFormAutoResize(form)
	axlFormDisplay(form)
)
)


procedure( boomskill_AutoVia_Matrix(form)
let((tt sels visfirst keepinshape M_xy ttSP v_x v_xs v_y v_ys via_xys mypath viapoly polysels vias)
	visfirst = axlVisibleGet()
	axlVisibleDesign(nil)	
	axlVisibleLayer("ROUTE KEEPIN/ALL" t)
	axlSetFindFilter(?enabled '("noall" "shapes") ?onButtons '("ALLTYPES"))
	axlAddSelectAll()
	keepinshape = car(axlGetSelSet())
	axlClearSelSet()
	tt = axlMXYAdd(car(keepinshape->bBox) cadr(keepinshape->bBox))
	M_xy = axlMXYMult(tt 0.5)
	if(form->var->unitsel == "mm" then
		ttSP = axlMKS2UU(sprintf(nil "%.2f mm" form->var->via_svalue))
		ttSV = axlMKS2UU(sprintf(nil "%.2f mm" form->var->via_space))
	else
		ttSP = axlMKS2UU(sprintf(nil "%L mil" form->var->via_svalue))
		ttSV = axlMKS2UU(sprintf(nil "%L mil" form->var->via_space))
	)
	v_x = car(M_xy)
	v_xs = list(car(M_xy))
	while(caar(keepinshape->bBox) < v_x
		v_x = v_x - ttSV
		v_xs = cons(v_x v_xs)
	)
	v_xs = reverse(v_xs)
	v_x = car(M_xy)
	while(caadr(keepinshape->bBox) > v_x
		v_x = v_x + ttSV
		v_xs = cons(v_x v_xs)
	)
	v_y = cadr(M_xy)
	v_ys = list(cadr(M_xy))
	while(cadr(car(keepinshape->bBox)) < v_y
		v_y = v_y - ttSV
		v_ys = cons(v_y v_ys)
	)
	v_ys = reverse(v_ys)
	v_y = cadr(M_xy)
	while(cadr(cadr(keepinshape->bBox)) > v_y
		v_y = v_y + ttSV
		v_ys = cons(v_y v_ys)
	)
	
	via_xys = nil
	foreach(n0 v_xs
		foreach(n1 v_ys
			when(axlGeoPointInShape(list(n0 n1) keepinshape)
				via_xys = cons(list(n0 n1) via_xys)
			)
		)
	)
	axlVisibleDesign(nil)	
	foreach(layer axlSubclasses("ETCH")
    axlVisibleLayer(strcat("ETCH/" layer) t)
    axlVisibleLayer(strcat("PIN/" layer) t)
    axlVisibleLayer(strcat("VIA CLASS/" layer) t)
    axlVisibleLayer(strcat("ROUTE KEEPOUT/" layer) t)
    axlVisibleLayer(strcat("VIA KEEPOUT/" layer) t)
	)
	axlVisibleLayer("ROUTE KEEPOUT/ALL" t)
	axlVisibleLayer("VIA KEEPOUT/ALL" t)
	axlSetFindFilter(?enabled '("noall" "vias" "pins" "clinesegs" "shapes") ?onButtons '("ALLTYPES"))
	tt = cadr(assoc(form->var->viasel form->viaids))
	tt = axlMXYSub(cadr(tt->bBox) car(tt->bBox))
	M_xy = axlMXYAdd(axlMXYMult(tt 0.5) ttSP:ttSP)
	foreach(n0 via_xys
		axlSingleSelectBox(list(axlMXYSub(n0 M_xy) axlMXYAdd(n0 M_xy)))
		sels = setof(x0 axlGetSelSet() ((x0->objType == "shape" && x0->net->name == form->var->gndname) == nil))
		axlClearSelSet()
		if(sels then
			tt = list(car(n0)-car(M_xy) cadr(n0))
			mypath = axlPathStart(list(tt))
			mypath = axlPathArcCenter(mypath 0 tt t n0)
			viapoly = axlPolyFromDB(mypath)
			foreach(n1 sels
				polysels = axlPolyFromDB(n1)
				when(n1->net->prop->LINE_TO_THRUVIA_SPACING
					polysels = axlPolyExpand(polysels axlMKS2UU(n1->net->prop->LINE_TO_THRUVIA_SPACING) 'ALL_ARC)
				)
				when(axlPolyOperation(polysels viapoly 'AND)
					via_xys = remd(n0 via_xys)
				)
			)
		)
	)
	vias = nil
	foreach(n0 via_xys
		vias = cons(car(axlDBCreateVia(form->var->viasel n0 form->var->gndname)) vias)
	)
	axlHighlightObject(vias)
	axlVisibleSet(visfirst)
)
)

procedure( boomskill_AutoVia_Side(form)
let((tt)
	t
)
)

axlCmdRegister("boomskill_CutClines_Lines_Shapes" 'boomskill_CutClines_Lines_Shapes ?cmdType "interactive")
procedure( boomskill_CutClines_Lines_Shapes()
let((tt tt0 minleng mypopup sels mypath poly0 linesets poly1 mark selbox lineleng linexy0 linexy1)
	mark = axlDBTransactionStart()
	minleng = expt(0.1 cadr(axlDBGetDesignUnits()))
	mypopup = axlUIPopupDefine(nil;axlUIGetUserData()->popupId
		list(
			list("Done" "axlDBTransactionCommit(mark) axlUIPopupSet(nil) axlFinishEnterFun()")
	    list("Oops" "axlDBTransactionOops(mark)")
	    list("Cancel" "axlDBTransactionRollback(mark) axlUIPopupSet(nil) axlCancelEnterFun()")
		)
	)
	axlSetFindFilter(?enabled '("NOALL" "vias" "CLINESEGS" "shapes" "LINESEGS") ?onButtons '("noall" "vias" "CLINESEGS" "shapes"))
	axlClearSelSet()
	axlUIPopupSet(mypopup)
	while(selbox = axlEnterBox(?prompts list(">>\307\353\312\344\310\353\265\332\322\273\270\366\265\343" ">>\307\353\312\344\310\353\265\332\266\376\270\366\265\343")) ;
		axlUIPopupSet(mypopup)
		axlDBTransactionMark(mark)
	  axlSingleSelectBox(selbox)
	  sels = axlGetSelSet()
		axlClearSelSet()
		foreach(n0 sels
			case(n0->objType
				("line"|"arc"
					mypath = axlMakeDynamicsPath(list(
						list(xCoord(selbox) list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) 0.)
						list(list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) yCoord(selbox) 0.)
						list(yCoord(selbox) list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) 0.)
						list(list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) xCoord(selbox) 0.)
					))
					poly0 = axlPolyFromDB(mypath)
					linesets = nil
					poly1 = axlPolyFromDB(n0)
					foreach(n1 axlPolyOperation(poly1 poly0 'ANDNOT)
						tt = setof(x0 n1->vertices (member(x0 car(poly1)->vertices) == nil))
						tt0 = setof(x0 n1->vertices (member(x0 car(poly1)->vertices) != nil))
						when(tt0
							lineleng = axlDistance(caar(tt) caar(tt0)) - n0->width
							tt = axlMXYSub(car(n0->startEnd) caar(tt0))
							when(abs(car(tt)) + abs(cadr(tt)) <= minleng*2 + n0->width
								linexy0 = car(n0->startEnd)
								linexy1 = axlMUniVector(linexy0 cadr(n0->startEnd) lineleng)
								linesets = cons(list(linexy0 linexy1) linesets)
							)
							tt = axlMXYSub(cadr(n0->startEnd) caar(tt0))
							when(abs(car(tt)) + abs(cadr(tt)) <= minleng*2 + n0->width
								linexy0 = cadr(n0->startEnd)
								linexy1 = axlMUniVector(linexy0 car(n0->startEnd) lineleng)
								linesets = cons(list(linexy0 linexy1) linesets)
							)
						)
					)
					tt = ncons(nil)
					tt->width = n0->width
					tt->layer = n0->layer
					tt->netname = n0->net->name
					axlDeleteObject(n0)
					foreach(n1 linesets
						tt0 = axlDBCreateLine(n1 tt->width tt->layer tt->netname)
						when(caar(tt0)->net->name != tt->netname && tt->netname
							axlDeleteObject(caar(tt0))
						)
					)
				)
				("via"
					axlDeleteObject(n0)
				)
				("shape"
					when(n0->net
						mypath = axlMakeDynamicsPath(list(
							list(xCoord(selbox) list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) 0.)
							list(list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) yCoord(selbox) 0.)
							list(yCoord(selbox) list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) 0.)
							list(list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) xCoord(selbox) 0.)
						))
						poly0 = axlPolyFromDB(mypath)
						
						shapeid = n0
						when(n0->shapeBoundary
							shapeid = n0->shapeBoundary
						)
						poly1 = axlPolyFromDB(shapeid)
						tt = ncons(nil)
						tt->fill = shapeid->fill
						tt->layer = shapeid->layer
						tt->netname = shapeid->net->name
						axlDeleteObject(shapeid)
						foreach(n1 axlPolyOperation(poly1 poly0 'ANDNOT)
							axlDBCreateShape(n1 tt->fill tt->layer tt->netname)
						)
					)
				)
			)
		)
	)
	axlDBRefreshId(nil)
	axlDBTransactionCommit(mark)
	axlUIPopupSet(nil)
)
)

axlCmdRegister("boomskill_Cline_Cross" 'boomskill_Cline_Cross ?cmdType "interactive")
procedure( boomskill_Cline_Cross()
let((selbox mark mypopup sels file port segs cline0 cline1 linex startxy0 startxy1 tt tt0 line0xy line1xy)
	mark = axlDBTransactionStart()
	mypopup = axlUIPopupDefine(nil
		list(
			list("Done" "axlDBTransactionCommit(mark) axlUIPopupSet(nil) axlFinishEnterFun()")
	    list("Oops" "axlDBTransactionOops(mark)")
	    list("Cancel" "axlDBTransactionRollback(mark) axlUIPopupSet(nil) axlCancelEnterFun()")
		)
	)
	axlSetFindFilter(?enabled '("NOALL" "ratsnests") ?onButtons '("all"))
	axlClearSelSet()
	axlUIPopupSet(mypopup)
	while(selbox = axlEnterBox(?prompts list(">>\307\353\312\344\310\353\265\332\322\273\270\366\265\343" ">>\307\353\312\344\310\353\265\332\266\376\270\366\265\343"))
		axlUIPopupSet(mypopup)
		axlDBTransactionMark(mark)
	  axlSingleSelectBox(selbox)
	  sels = axlGetSelSet()
		axlClearSelSet()
		foreach(n0 sels
			file = car(axlShowObjectToFile(n0))
			port = infile(file)
			while(gets(line port)
				when(rexMatchp("end points:+" lowerCase(line))
					gets(line port)
					tt = member("xy" parseString(line " ()\t\n"))
					line0xy = list(atof(cadr(tt)) atof(nth(2 tt)))
					if(member("xy" cdr(tt)) then
						line1xy = list(atof(nth(4 tt)) atof(nth(5 tt)))
					else
						gets(line port)
						tt = member("xy" parseString(line " ()\t\n"))
						line1xy = list(atof(cadr(tt)) atof(nth(2 tt)))
					)
				)
			)
			close(port)
			deleteFile(file)
			segs = '()
			foreach(n1 n0->net->branches~>children
				foreach(n2 setof(x0 n1 ((x0->objType == "path" && x0->segments != nil) || x0->objType == "via" || x0->objType == "pin"))
					when(n2->segments
						segs = append(n2->segments segs)
					)
					when(n2->objType == "via" || n2->objType == "pin"
						segs = cons(n2 segs)
					)
				)
			)
			cline0 = car(setof(x0 segs (member(line0xy x0->startEnd) != nil)))
			via0 = car(setof(x0 segs (line0xy == x0->xy && x0->objType == "via")))
			pin0 = car(setof(x0 segs (line0xy == x0->xy && x0->objType == "pin")))
			cline1 = car(setof(x0 segs (member(line1xy x0->startEnd) != nil)))
			via1 = car(setof(x0 segs (line1xy == x0->xy && x0->objType == "via")))
			pin1 = car(setof(x0 segs (line1xy == x0->xy && x0->objType == "pin")))
			when(cline0 && cline1
				if(axlLineSlope(cline0->startEnd) != axlLineSlope(cline1->startEnd) then
		  		linex = axl_ol_ol2(cline0->startEnd cline1->startEnd)
					startxy0 = car(remd(line0xy cline0->startEnd))
					startxy1 = car(remd(line1xy cline1->startEnd))
					while(car(linex) != cadr(linex)
						tt = list(startxy0 axlMUniVector(startxy0 car(linex) axlDistance(startxy0 car(linex))+nth(2 linex)))
						tt0 = list(startxy1 axlMUniVector(startxy1 cadr(linex) axlDistance(startxy1 cadr(linex))+nth(2 linex)))
						linex = axl_ol_ol2(tt tt0)
					)
					
					tt = ncons(nil)
					tt->width = cline0->width
					tt->layer = cline0->layer
					tt->netname = cline0->net->name
					tt0 = ncons(nil)
					tt0->width = cline1->width
					tt0->layer = cline1->layer
					tt0->netname = cline1->net->name
					axlDeleteObject(cline0)
					axlDeleteObject(cline1)
					axlDBCreateLine(list(car(linex) startxy0) tt->width tt->layer tt->netname)
					axlDBCreateLine(list(car(linex) startxy1) tt0->width tt0->layer tt0->netname)
					when(via0
						axlChangeNet(via0 tt->netname)
					)
					when(via1
						axlChangeNet(via1 tt->netname)
					)
					unless(car(linex) == via0->xy || car(linex) == via1->xy
						when((tt->layer != tt0->layer)
							axlDBCreateVia(car(axlCnsGetViaList("")) car(linex) tt->netname)
						)
					)
				else
					linex = axl_ol_ol2(cline0->startEnd cline1->startEnd)
					when(axlLineSlope(cline0->startEnd) == axlLineSlope(list(car(linex) cadr(linex)))
						axlDBCreateLine(list(car(linex) cadr(linex)) cline0->width cline0->layer cline0->net->name)
						unless(car(linex) == via0->xy || car(linex) == via1->xy
							when(cline0->layer != cline1->layer
								axlDBCreateVia(car(axlCnsGetViaList("")) cadr(linex) cline0->net->name)
							)
						)
					)
				)
			)
;			when(cline0 && pin1 || cline1 && pin0
;				println(axlLineSlope(list(line0xy line1xy)))
;				println(axlLineSlope(cline1->startEnd))
;				println(pin0)
;			)
		)
	)
	axlDBRefreshId(nil)
	axlDBTransactionCommit(mark)
	axlUIPopupSet(nil)
)
)




axlCmdRegister("boomskill_AddDynShape" 'boomskill_AddDynShape ?cmdType "interactive")
procedure( boomskill_AddDynShape()
let((form)

	form = boomskill_AddDynShape_createform()
	when(form
		boomskill_AddDynShape_int_var(form)
		boomskill_AddDynShape_update_form(form)
	)

)
)



procedure( boomskill_AddDynShape_createform()
let((file form)
	
	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_AddDynShape.form")
	form = nil
	when(boomskill_form_file_exists(file "add_dyn_shape")
		when(boundp('AddDynShape_form)
			when(axlIsFormType(eval('AddDynShape_form))
				axlFormClose(eval('AddDynShape_form))
			)
		)
		form = axlFormCreate('AddDynShape_form file nil 'boomskill_AddDynShape_CB t)
	)
	form
)
)


procedure( boomskill_AddDynShape_CB(form)
prog(()
	case(form->curField
		("layersel" | "unitsel" | "netname" | "create_keepout"
			evalstring(sprintf(nil "form->var->%s = %L" form->curField form->curValue))
		)
		("fix_therm_width"
			form->var->fix_therm_width = form->curValue
			boomskill_RunScrFile('fix_therm_width form->curValue)
		)
		("addshape"
			axlDBCloak('boomskill_AddDynShape_action(form) 'shape)
		)
		(t
			return(t)
		)
	)
	boomskill_AddDynShape_update_form(form)
)
)


procedure( boomskill_AddDynShape_int_var(form)
let(()

	form->pop = ncons(nil)
	form->pop->unitsel = list("mm" "mil")
	form->pop->layersel = axlSubclasses("ETCH")
	form->pop->netname = axlDBGetDesign()->nets~>name
	
	form->var = ncons(nil)
	form->var->unitsel = "mil"
	form->var->layersel = car(form->pop->layersel)
	form->var->netname = car(rexMatchList("GND" form->pop->netname))
	form->var->fix_therm_width = 15.
	form->var->create_keepout = t
)
)


procedure( boomskill_AddDynShape_update_form(form)
let((tt)
	
	axlVisibleDesign(nil)
	axlVisibleLayer("BOARD GEOMETRY/OUTLINE" t)
	axlVisibleLayer(strcat("ETCH/" form->var->layersel) t)
	axlVisibleLayer(strcat("VIA CLASS/" form->var->layersel) t)
	axlVisibleLayer(strcat("PIN/" form->var->layersel) t)
	axlVisibleUpdate(t)
	foreach(n0 form->pop->?
		tt = member(n0 form->pop)
		axlFormBuildPopup(form symbolToString(car(tt)) cadr(tt))
	)
	foreach(n0 form->var->?
		tt = member(n0 form->var)
		axlFormSetField(form symbolToString(car(tt)) cadr(tt))
	)
	axlFormAutoResize(form)
	axlFormDisplay(form)
)
)



procedure( boomskill_AddDynShape_action(form)
let((selbox mypath poly0 poly1 sels)
	selbox = axlExtentDB()
	mypath = axlMakeDynamicsPath(list(
		list(xCoord(selbox) list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) 0.)
		list(list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) yCoord(selbox) 0.)
		list(yCoord(selbox) list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) 0.)
		list(list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) xCoord(selbox) 0.)
	))
	poly0 = axlPolyFromDB(mypath)
	axlVisibleDesign(nil)
	axlVisibleLayer(strcat("BOUNDARY/" form->var->layersel) t)
	axlVisibleLayer("ROUTE KEEPIN" t)
	axlSetFindFilter(?enabled '("noall" "shapes") ?onButtons '("ALLTYPES"))
	axlAddSelectAll()
	sels = axlGetSelSet()
	axlClearSelSet()
	foreach(n0 sels
		when(n0->net->name == form->var->netname || index(n0->layer "ROUTE KEEPIN")
			poly1 = axlPolyFromDB(n0)
			when(n0->net->name
				axlDeleteObject(n0)
			)
			poly0 = axlPolyOperation(poly0 poly1 'AND)
		)
	)
	foreach(n1 poly0
		axlDBCreateShape(n1 t strcat("BOUNDARY/" form->var->layersel) form->var->netname)
	)
)
)

procedure( boomskill_RunScrFile(mode @optional setting)
let((cmd port file)
	file = boomskill_temp_file_path("boomskill_scrfile" ".scr")
	when(isFile(file)
		deleteFile(file)
	)
	port = outfile(file)
	fprintf(port "version 16.6\n")
	case(mode
		('fix_therm_width
			when(fixp(setting) setting = float(setting))
			fprintf(port "shape global param\n")
			fprintf(port "setwindow form.dyn_xshape\n")
			fprintf(port "FORM dyn_xshape therm_oversize_value_box YES\n")
			fprintf(port "FORM dyn_xshape therm_fixed_value_box YES\n")
			fprintf(port "FORM dyn_xshape therm_fixed_value %f\n" setting)
			fprintf(port "FORM dyn_xshape done\n")
		)
	)
	close(port)
	sprintf(cmd "replay %L" file)
	axlShell(cmd)
	deleteFile(file)
)
)



axlCmdRegister("boomskill_Logo" 'boomskill_Logo ?cmdType "interactive")
procedure( boomskill_Logo()
let((form)

	axlShell("noappmode")
	form = boomskill_Logo_Createform()
	when(form
		boomskill_Logo_Int_Var(form)
		boomskill_Logo_Update_form(form)
	)
)
)




procedure( boomskill_Logo_Createform()
let((file form)
	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_Logo.form")
	form = nil
	when(boomskill_form_file_exists(file "logo")
		when('boomskill_Logoform && boundp('boomskill_Logoform)
			when(axlIsFormType(eval('boomskill_Logoform))
				axlFormClose(eval('boomskill_Logoform))
			)
		)
		form = axlFormCreate('boomskill_Logoform file nil 'boomskill_Logo_CB t)
	)
	
	form
)
)


procedure( boomskill_Logo_Int_Var(form)
let((_getFontList)
	form->pop = ncons(nil)
	form->pop->layerclass = list("BOARD GEOMETRY" "PACKAGE GEOMETRY" "MANUFACTURING" "ETCH" "DRAWING FORMAT")

	form->var = ncons(nil)
	form->var->layerclass = "BOARD GEOMETRY"
	form->var->layersubclass = "DIMENSION"
	form->var->pic_size = 3.0
	form->var->neg = nil
	form->var->logo_text = "BoomSkill"
	form->var->logo_font = "Arial"
	form->logo_style = "Regular"
	form->auto_bmp_file = nil
	form->preview_bmp_file = nil
)
)
procedure( boomskill_Logo_CB(form)
prog((tt width height pixel_size box pick)
	case(form->curField
		("layerclass"
			form->var->layerclass = form->curValue
			form->var->layersubclass = car(axlSubclasses(form->var->layerclass))
		)
		("layersubclass" | "neg" | "logo_text"
			evalstring(sprintf(nil "form->var->%s = form->curValue" form->curField))
		)
		("pic_size"
			tt = form->curValue
			when(stringp(tt)
				tt = atof(tt)
			)
			if(numberp(tt) && tt > 0 then
				form->var->pic_size = tt
			else
				axlUIWPrint(form "height(mm) invalid")
			)
		)
		("vis"
			if(form->curValue then
				axlVisibleLayer(strcat(form->var->layerclass "/" form->var->layersubclass) t)
			else
				axlVisibleLayer(strcat(form->var->layerclass "/" form->var->layersubclass) nil)
			)
			axlVisibleUpdate(t)
		)
		("font_pick"
			tt = boomskill_Logo_PickFont(form->var->logo_font form->logo_style)
			when(tt
				form->var->logo_font = car(tt)
				when(cadr(tt)
					form->logo_style = cadr(tt)
				)
			)
		)
		("load"
			when(form->auto_bmp_file
				when(isFile(form->auto_bmp_file)
					deleteFile(form->auto_bmp_file)
				)
				when(form->var->bmpinput && equal(form->var->bmpinput form->auto_bmp_file)
					form->var->bmpinput = nil
					form->bmpsize = nil
					form->bmpdate = nil
					axlFormSetField(form "bmp_show" "")
				)
				form->auto_bmp_file = nil
			)
			when(form->preview_bmp_file
				when(isFile(form->preview_bmp_file)
					deleteFile(form->preview_bmp_file)
				)
				form->preview_bmp_file = nil
			)
			tt = axlDMFileBrowse("\321\241\324\361\315\274\306\254" nil ?optFilters "BMP Files(*.bmp)|*.bmp")
			when(tt
				if(isFile(tt) && member(upperCase(lastelem(axlDMFileParts(tt))) list("BMP")) then
					form->var->bmpinput = tt
				else
					printf(">>\262\273\326\247\263\326\315\274\306\254\270\361\312\275\n")
				)
			)
		)
		("txt2bmp"
			when(form->auto_bmp_file
				when(isFile(form->auto_bmp_file)
					deleteFile(form->auto_bmp_file)
				)
				when(form->var->bmpinput && equal(form->var->bmpinput form->auto_bmp_file)
					form->var->bmpinput = nil
					form->bmpsize = nil
					form->bmpdate = nil
					axlFormSetField(form "bmp_show" "")
				)
				form->auto_bmp_file = nil
			)
			when(form->preview_bmp_file
				when(isFile(form->preview_bmp_file)
					deleteFile(form->preview_bmp_file)
				)
				form->preview_bmp_file = nil
			)
			tt = boomskill_Logo_TextToBmp(form)
			when(tt
				form->auto_bmp_file = tt
				form->var->bmpinput = tt
			)
			unless(tt
				printf(">>Text to BMP failed.\n")
			)
		)
		("place"
			when(form->bmpdate
				width = (form->bmpdate[21] << 24) + (form->bmpdate[20] << 16) + (form->bmpdate[19] << 8) + form->bmpdate[18]
				height = (form->bmpdate[25] << 24) + (form->bmpdate[24] << 16) + (form->bmpdate[23] << 8) + form->bmpdate[22]
				tt = form->var->pic_size
				when(stringp(tt)
					tt = atof(tt)
				)
				unless(numberp(tt) && tt > 0
					tt = 1.0
				)
				pixel_size = axlMKS2UU(sprintf(nil "%L mm" tt)) / height
				box = list(list(0 0) list(width*pixel_size height*pixel_size))
				axlClearDynamics()
				axlAddSimpleMoveDynamics(0:0 axlPathStart(box) "box" ?ref_point 0:0)
				pick = axlEnterPoint()
				axlClearDynamics()
				when(pick
					axlDBCloak(boomskill_Logo_addshape(form pick) 'shape)
					when(form->auto_bmp_file && form->var->bmpinput && equal(form->auto_bmp_file form->var->bmpinput)
						when(isFile(form->auto_bmp_file)
							deleteFile(form->auto_bmp_file)
						)
						when(form->preview_bmp_file && isFile(form->preview_bmp_file)
							deleteFile(form->preview_bmp_file)
						)
						form->preview_bmp_file = nil
						form->auto_bmp_file = nil
						form->var->bmpinput = nil
						form->bmpsize = nil
						form->bmpdate = nil
						axlFormSetField(form "bmp_show" "")
					)
				)
			)
		)
		("textset"
			axlShell("define text")
		)
		(t
			return(t)
		)
	)
	boomskill_Logo_Update_form(form)
)
)
procedure( boomskill_Logo_Update_form(form)
let((tt port bmpdate)

	form->pop->layersubclass = nil
	foreach(n0 axlSubclasses(form->var->layerclass)
		when(axlIsLayer(buildString(list(form->var->layerclass n0) "/"))
			form->pop->layersubclass = cons(list(n0 n0 axlLayerGet(buildString(list(form->var->layerclass n0) "/"))->color) form->pop->layersubclass)
		)
	)
	tt = axlLayerGet(strcat(form->var->layerclass "/" form->var->layersubclass))
	if(tt->visible then
		form->var->vis = tt->color
		axlFormSetField(form "vis" t)
	else
		form->var->vis = 0
		axlFormSetField(form "vis" nil)
	)

	foreach(n0 form->pop->?
		tt = member(n0 form->pop)
		axlFormBuildPopup(form symbolToString(car(tt)) cadr(tt))
	)
	foreach(n0 form->var->?
		tt = member(n0 form->var)
		axlFormSetField(form symbolToString(car(tt)) cadr(tt))
	)
	when(member(form->curField list("load" "txt2bmp")) && form->var->bmpinput
		form->bmpsize = fileLength(form->var->bmpinput)
		if(numberp(form->bmpsize) && form->bmpsize > 62 && form->bmpsize <= boomskill_logo_max_bmp_bytes then
			tt = form->var->bmpinput
			when(form->preview_bmp_file && isFile(form->preview_bmp_file)
				tt = form->preview_bmp_file
			)
			axlFormSetField(form "bmp_show" tt)
			port = infile(form->var->bmpinput)
			declare(bmpdate[form->bmpsize])
			for(i 0 form->bmpsize-1
				bmpdate[i] = charToInt(getc(port))
			)
			close(port)
			form->bmpdate = bmpdate
		else
			printf(">>Invalid or too large BMP: %L\n" form->var->bmpinput)
			form->var->bmpinput = nil
			form->bmpsize = nil
			form->bmpdate = nil
			axlFormSetField(form "bmp_show" "")
		)
	)
	if(form->var->bmpinput then
		axlFormSetFieldEditable(form "place" t)
	else
		axlFormSetFieldEditable(form "place" nil)
	)
	axlFormSetFieldEditable(form "logo_font" nil)
	axlFormAutoResize(form)
	axlFormDisplay(form)
)
)
procedure( boomskill_Logo_PickFont(curFont @optional curStyle)
let((tmpRoot tmpTag psfile vbsfile retfile port cmdLine cmdFmt cid runRet okRun tt fontName fontStyle line)
	tmpRoot = boomskill_bridge_get_tempdir()
	unless(boundp('boomskill_logo_tmp_counter)
		boomskill_logo_tmp_counter = 0
	)
	boomskill_logo_tmp_counter = boomskill_logo_tmp_counter + 1
	tmpTag = sprintf(nil "%d" boomskill_logo_tmp_counter)
	psfile = strcat(tmpRoot "/boomskill_fontpick.ps1")
	vbsfile = strcat(tmpRoot "/boomskill_fontpick.vbs")
	retfile = strcat(tmpRoot "/boomskill_fontpick_" tmpTag ".txt")

	when(curFont == nil || curFont == ""
		curFont = "Arial"
	)
	when(curStyle == nil || curStyle == ""
		curStyle = "Regular"
	)

	foreach(n0 list(retfile)
		when(isFile(n0)
			deleteFile(n0)
		)
	)

	; Reuse scripts to reduce IO and startup overhead.
	unless(isFile(psfile)
		port = outfile(psfile)
		fprintf(port "$ErrorActionPreference='Stop'\n")
		fprintf(port "Add-Type -AssemblyName System.Windows.Forms\n")
		fprintf(port "Add-Type -AssemblyName System.Drawing\n")
		fprintf(port "$defaultFont = $args[0]\n")
		fprintf(port "$defaultStyle = $args[1]\n")
		fprintf(port "$outFile = $args[2]\n")
		fprintf(port "$style = [System.Drawing.FontStyle]::Regular\n")
		fprintf(port "switch($defaultStyle){ 'Bold'{$style=[System.Drawing.FontStyle]::Bold}; 'Italic'{$style=[System.Drawing.FontStyle]::Italic}; 'Underline'{$style=[System.Drawing.FontStyle]::Underline}; 'Strikeout'{$style=[System.Drawing.FontStyle]::Strikeout}; 'Bold, Italic'{$style=[System.Drawing.FontStyle]::Bold -bor [System.Drawing.FontStyle]::Italic}; default{$style=[System.Drawing.FontStyle]::Regular} }\n")
		fprintf(port "$dlg = New-Object System.Windows.Forms.FontDialog\n")
		fprintf(port "$dlg.ShowColor = $false\n")
		fprintf(port "$dlg.ShowEffects = $false\n")
		fprintf(port "$dlg.AllowVectorFonts = $true\n")
		fprintf(port "try { $dlg.Font = New-Object System.Drawing.Font($defaultFont,10,$style) } catch {}\n")
		fprintf(port "$ret = $dlg.ShowDialog()\n")
		fprintf(port "if($ret -eq [System.Windows.Forms.DialogResult]::OK){ $v = $dlg.Font.Name + '|' + $dlg.Font.Style.ToString(); [System.IO.File]::WriteAllText($outFile,$v,[System.Text.Encoding]::Default) }\n")
		close(port)
	)

	unless(isFile(vbsfile)
		port = outfile(vbsfile)
		fprintf(port "Set WshShell = CreateObject(%L)\n" "WScript.Shell")
		fprintf(port "q = Chr(34)\n")
		fprintf(port "ps = WScript.Arguments(0)\n")
		fprintf(port "ps1 = WScript.Arguments(1)\n")
		fprintf(port "f = WScript.Arguments(2)\n")
		fprintf(port "s = WScript.Arguments(3)\n")
		fprintf(port "o = WScript.Arguments(4)\n")
		fprintf(port "cmd = q & ps & q & \" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \" & q & ps1 & q & \" \" & q & f & q & \" \" & q & s & q & \" \" & q & o & q\n")
		fprintf(port "rc = WshShell.Run(cmd, 0, True)\n")
		close(port)
	)

	okRun = nil
	cmdLine = sprintf(nil "wscript.exe //B //Nologo %L %L %L %L %L %L" vbsfile "powershell.exe" psfile curFont curStyle retfile)
	if(boomskill_bridge_function_defined('ipcBeginProcess) && boomskill_bridge_function_defined('ipcWait) then
		cid = ipcBeginProcess(cmdLine)
		when(cid
			ipcWait(cid)
			okRun = t
		)
	)
	unless(okRun
		when(boundp('axlRunBatchDBProgram)
			cmdFmt = strcat(cmdLine " \"%s\"")
			runRet = axlRunBatchDBProgram("boomskill_fontpick" cmdFmt)
			when(runRet == t
				okRun = t
			)
		)
	)
	unless(okRun
		; Last fallback for old environments (may flash cmd on some versions).
		if(boundp('sh) then
			sh(cmdLine)
		else
			shell(cmdLine)
		)
		okRun = t
	)

	fontName = nil
	fontStyle = nil
	when(okRun && isFile(retfile)
		port = infile(retfile)
		when(gets(line port)
			tt = parseString(line "|")
			when(tt
				fontName = car(tt)
				fontStyle = cadr(tt)
			)
		)
		close(port)
	)
	when(isFile(retfile)
		deleteFile(retfile)
	)
	if(fontName then
		list(fontName fontStyle)
	else
		nil
	)
)
)
procedure( boomskill_Logo_ReadBmpFile(bmpFile)
let((bmpsize port bmpdate)
	unless(isFile(bmpFile)
		printf(">>BMP file not found: %L\n" bmpFile)
		return(nil)
	)
	bmpsize = fileLength(bmpFile)
	unless(numberp(bmpsize) && bmpsize > 62
		printf(">>Invalid BMP file: %L\n" bmpFile)
		return(nil)
	)
	when(numberp(boomskill_logo_max_bmp_bytes) && bmpsize > boomskill_logo_max_bmp_bytes
		printf(">>BMP file too large (max %L bytes): %L\n" boomskill_logo_max_bmp_bytes bmpFile)
		return(nil)
	)
	port = infile(bmpFile)
	declare(bmpdate[bmpsize])
	for(i 0 bmpsize-1
		bmpdate[i] = charToInt(getc(port))
	)
	close(port)
	list(bmpsize bmpdate)
)
)

procedure( boomskill_Logo_addshape_core(bmpdate bmpsize pic_size neg layerclass layersubclass pickxy)
prog((tt number num i row rowbyte j byteval bit col x y offset width height Grid imagesize path polys symbolid targetLayer processDenom polyDenom rowBase runStart runEnd runWidth max_column)
	offset = (bmpdate[13] << 24) + (bmpdate[12] << 16) + (bmpdate[11] << 8) + bmpdate[10]
	width = (bmpdate[21] << 24) + (bmpdate[20] << 16) + (bmpdate[19] << 8) + bmpdate[18]
	height = (bmpdate[25] << 24) + (bmpdate[24] << 16) + (bmpdate[23] << 8) + bmpdate[22]
	imagesize = bmpsize - offset
	targetLayer = strcat(layerclass "/" layersubclass)
	unless(axlIsLayer(targetLayer)
		printf(">>Layer not found: %L\n" targetLayer)
		return(nil)
	)
	unless(numberp(height) && height > 0
		printf(">>Invalid BMP height.\n")
		return(nil)
	)
	unless(numberp(width) && width > 0
		printf(">>Invalid BMP width.\n")
		return(nil)
	)
	unless(numberp(imagesize) && imagesize > 0
		printf(">>Invalid BMP image data.\n")
		return(nil)
	)
	max_column = (imagesize / height) << 3
	unless(numberp(max_column) && max_column > 0
		printf(">>Invalid BMP row stride.\n")
		return(nil)
	)
	rowbyte = max_column >> 3
	tt = pic_size
	when(stringp(tt)
		tt = atof(tt)
	)
	unless(numberp(tt) && tt > 0
		tt = 1.0
	)
	Grid = axlMKS2UU(sprintf(nil "%L mm" tt)) / height
	polys = '()
	; Create shapes directly on board layer to avoid hidden symbol-container issues.
	symbolid = nil
	axlMeterCreate("\275\370\263\314\326\320" "" t)
	processDenom = max(1 height-1)
	for(row 0 height-1
		tt = fix((50*row) / processDenom)
		when(tt == 12 || tt == 25 || tt == 37 || tt == 50
			axlMeterUpdate(tt sprintf(nil "\315\352\263\311\266\310 :%d / %d" row processDenom))
		)
		y = Grid * row + cadr(pickxy)
		rowBase = offset + row * rowbyte
		runStart = nil
		for(i 0 rowbyte-1
			byteval = bmpdate[rowBase + i]
			for(j 0 7
				col = i * 8 + j
				when(col < width
					bit = bitfield1(byteval (7 - j))
					when(neg
						bit = abs(bit-1)
					)
					if(zerop(bit) then
						unless(runStart
							runStart = col
						)
					else
						when(runStart != nil
							runEnd = col
							x = Grid * runStart + car(pickxy)
							runWidth = Grid * (runEnd - runStart + 0.1)
							path = axlPathStart(list(x:y))
							axlPathLine(path 0.0 x:(y+1.1*Grid))
							axlPathLine(path 0.0 (x+runWidth):(y+1.1*Grid))
							axlPathLine(path 0.0 (x+runWidth):y)
							axlPathLine(path 0.0 x:y)
							polys = append(axlPolyFromDB(path) polys)
							runStart = nil
						)
					)
				)
			)
		)
		when(runStart != nil
			runEnd = width
			x = Grid * runStart + car(pickxy)
			runWidth = Grid * (runEnd - runStart + 0.1)
			path = axlPathStart(list(x:y))
			axlPathLine(path 0.0 x:(y+1.1*Grid))
			axlPathLine(path 0.0 (x+runWidth):(y+1.1*Grid))
			axlPathLine(path 0.0 (x+runWidth):y)
			axlPathLine(path 0.0 x:y)
			polys = append(axlPolyFromDB(path) polys)
		)
	)
	unless(polys
		axlMeterDestroy()
		printf(">>No drawable pixels found in BMP.\n")
		return(nil)
	)
	if(cdr(polys) then
		polys = axlPolyOperation(car(polys) cdr(polys) 'OR)
	else
		polys = list(car(polys))
	)
	num = 1
	polyDenom = max(1 length(polys))
	foreach(n0 polys
		tt = fix((50*num) / polyDenom) + 50
		when(tt == 62 || tt == 75 || tt == 87 || tt == 100
			axlMeterUpdate(tt sprintf(nil "\315\352\263\311\266\310 :%d / %d" num polyDenom))
		)
		tt = axlDBCreateShape(n0 t targetLayer nil symbolid)
		when(tt
			errset(axlCustomColorObject(car(tt) 0) t)
		)
		num++
	)
	axlMeterDestroy()
	axlVisibleUpdate(t)
	t
)
)
procedure( boomskill_Logo_addshape(form pickxy)
	boomskill_Logo_addshape_core(
		form->bmpdate
		form->bmpsize
		form->var->pic_size
		form->var->neg
		form->var->layerclass
		form->var->layersubclass
		pickxy
	)
)




procedure( boomskill_Logo_TextToBmpCore(textval fontname fontstyle size_mm @optional previewMaxW previewMaxH)
let((fontpx txtfile bmpfile previewfile psfile vbsfile port cmdLine cmdFmt cid runRet tmpTag tmpRoot okRun includePreview)
	when(textval == nil || textval == ""
		printf(">>Please input text first.\n")
		return(nil)
	)
	when(fontname == nil || fontname == ""
		fontname = "Arial"
	)
	when(fontstyle == nil || fontstyle == ""
		fontstyle = "Regular"
	)
	when(stringp(size_mm)
		size_mm = atof(size_mm)
	)
	unless(numberp(size_mm) && size_mm > 0
		size_mm = 1.0
	)
	includePreview = (numberp(previewMaxW) && previewMaxW > 0 && numberp(previewMaxH) && previewMaxH > 0)

	; High-res source for placement quality. Preview uses a separate scaled bmp.
	fontpx = fix(min(600 max(120 size_mm * 40)))

	; Keep all temp artifacts under system temp directory.
	tmpRoot = boomskill_bridge_get_tempdir()
	unless(boundp('boomskill_logo_tmp_counter)
		boomskill_logo_tmp_counter = 0
	)
	boomskill_logo_tmp_counter = boomskill_logo_tmp_counter + 1
	tmpTag = sprintf(nil "%d" boomskill_logo_tmp_counter)
	txtfile = strcat(tmpRoot "/boomskill_logo_" tmpTag ".txt")
	bmpfile = strcat(tmpRoot "/boomskill_logo_" tmpTag "_src.bmp")
	previewfile = when(includePreview strcat(tmpRoot "/boomskill_logo_" tmpTag "_preview.bmp"))
	psfile = strcat(tmpRoot "/boomskill_logo_" tmpTag ".ps1")
	vbsfile = strcat(tmpRoot "/boomskill_logo_" tmpTag ".vbs")

	foreach(n0 remove(nil list(txtfile bmpfile previewfile psfile vbsfile))
		when(isFile(n0)
			deleteFile(n0)
		)
	)

	port = outfile(txtfile)
	fprintf(port "%s" textval)
	close(port)

	; Write PowerShell script for text-to-BMP conversion.
	port = outfile(psfile)
	fprintf(port "$ErrorActionPreference='Stop'\n")
	fprintf(port "Add-Type -AssemblyName System.Drawing\n")
	fprintf(port "$textFile = $args[0]\n")
	fprintf(port "$outBmp = $args[1]\n")
	fprintf(port "$fontName = $args[2]\n")
	fprintf(port "[single]$fontSize = [single]$args[3]\n")
	fprintf(port "$fontStyleName = $args[4]\n")
	when(includePreview
		fprintf(port "$previewBmp = $args[5]\n")
		fprintf(port "$previewMaxW = [int]$args[6]\n")
		fprintf(port "$previewMaxH = [int]$args[7]\n")
	)
	fprintf(port "$style = [System.Drawing.FontStyle]::Regular\n")
	fprintf(port "switch($fontStyleName){ 'Bold'{$style=[System.Drawing.FontStyle]::Bold}; 'Italic'{$style=[System.Drawing.FontStyle]::Italic}; 'Underline'{$style=[System.Drawing.FontStyle]::Underline}; 'Strikeout'{$style=[System.Drawing.FontStyle]::Strikeout}; 'Bold, Italic'{$style=[System.Drawing.FontStyle]::Bold -bor [System.Drawing.FontStyle]::Italic}; default{$style=[System.Drawing.FontStyle]::Regular} }\n")
	fprintf(port "$text = [System.IO.File]::ReadAllText($textFile, [System.Text.Encoding]::Default)\n")
	fprintf(port "$bmpMeasure = New-Object System.Drawing.Bitmap 1,1\n")
	fprintf(port "$gMeasure = [System.Drawing.Graphics]::FromImage($bmpMeasure)\n")
	fprintf(port "$font = New-Object System.Drawing.Font($fontName,$fontSize,$style,[System.Drawing.GraphicsUnit]::Pixel)\n")
	fprintf(port "$gMeasure.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit\n")
	fprintf(port "$margin = [Math]::Max(12,[int][Math]::Ceiling($fontSize*0.30))\n")
	fprintf(port "$size = $gMeasure.MeasureString($text,$font)\n")
	fprintf(port "$w = [Math]::Max(1,[int][Math]::Ceiling($size.Width)+$margin*2)\n")
	fprintf(port "$h = [Math]::Max(1,[int][Math]::Ceiling($size.Height)+$margin*2)\n")
	fprintf(port "$fmt24 = [System.Drawing.Imaging.PixelFormat]::Format24bppRgb\n")
	fprintf(port "$bmp24 = New-Object System.Drawing.Bitmap($w,$h,$fmt24)\n")
	fprintf(port "$g = [System.Drawing.Graphics]::FromImage($bmp24)\n")
	fprintf(port "$g.Clear([System.Drawing.Color]::White)\n")
	fprintf(port "$g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::SingleBitPerPixelGridFit\n")
	fprintf(port "$g.DrawString($text,$font,[System.Drawing.Brushes]::Black,[single]$margin,[single]$margin)\n")
	fprintf(port "$rect = New-Object System.Drawing.Rectangle(0,0,$w,$h)\n")
	fprintf(port "$fmt1 = [System.Drawing.Imaging.PixelFormat]::Format1bppIndexed\n")
	fprintf(port "$bmp1 = $bmp24.Clone($rect,$fmt1)\n")
	fprintf(port "$bmp1.Save($outBmp,[System.Drawing.Imaging.ImageFormat]::Bmp)\n")
	when(includePreview
		fprintf(port "if($previewBmp -and $previewMaxW -gt 0 -and $previewMaxH -gt 0){$ratio = [Math]::Min([double]$previewMaxW/[double]$w,[double]$previewMaxH/[double]$h); if($ratio -gt 1){$ratio = 1}; $pw = [Math]::Max(1,[int][Math]::Floor($w*$ratio)); $ph = [Math]::Max(1,[int][Math]::Floor($h*$ratio)); $preview = New-Object System.Drawing.Bitmap($pw,$ph,$fmt24); $gp = [System.Drawing.Graphics]::FromImage($preview); $gp.Clear([System.Drawing.Color]::White); $gp.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor; $gp.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half; $gp.DrawImage($bmp24,0,0,$pw,$ph); $preview.Save($previewBmp,[System.Drawing.Imaging.ImageFormat]::Bmp); $gp.Dispose(); $preview.Dispose()}\n")
	)
	fprintf(port "$bmp1.Dispose(); $g.Dispose(); $bmp24.Dispose(); $gMeasure.Dispose(); $bmpMeasure.Dispose(); $font.Dispose()\n")
	close(port)

	; Write VBS wrapper to run PowerShell without visible console window.
	port = outfile(vbsfile)
	fprintf(port "Set WshShell = CreateObject(%L)\n" "WScript.Shell")
	fprintf(port "q = Chr(34)\n")
	fprintf(port "ps = WScript.Arguments(0)\n")
	fprintf(port "ps1 = WScript.Arguments(1)\n")
	fprintf(port "txt = WScript.Arguments(2)\n")
	fprintf(port "bmp = WScript.Arguments(3)\n")
	fprintf(port "font = WScript.Arguments(4)\n")
	fprintf(port "style = WScript.Arguments(5)\n")
	fprintf(port "px = WScript.Arguments(6)\n")
	if(includePreview then
		fprintf(port "preview = WScript.Arguments(7)\n")
		fprintf(port "maxw = WScript.Arguments(8)\n")
		fprintf(port "maxh = WScript.Arguments(9)\n")
		fprintf(port "cmd = q & ps & q & \" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \" & q & ps1 & q & \" \" & q & txt & q & \" \" & q & bmp & q & \" \" & q & font & q & \" \" & q & px & q & \" \" & q & style & q & \" \" & q & preview & q & \" \" & q & maxw & q & \" \" & q & maxh & q\n")
	else
		fprintf(port "cmd = q & ps & q & \" -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File \" & q & ps1 & q & \" \" & q & txt & q & \" \" & q & bmp & q & \" \" & q & font & q & \" \" & q & px & q & \" \" & q & style & q\n")
	)
	fprintf(port "rc = WshShell.Run(cmd, 0, True)\n")
	close(port)

	; Execute via best available method.
	okRun = nil
	if(includePreview then
		cmdLine = sprintf(nil "wscript.exe //B //Nologo %L %L %L %L %L %L %L %L %L %L %L" vbsfile "powershell.exe" psfile txtfile bmpfile fontname fontstyle sprintf(nil "%d" fontpx) previewfile sprintf(nil "%d" previewMaxW) sprintf(nil "%d" previewMaxH))
	else
		cmdLine = sprintf(nil "wscript.exe //B //Nologo %L %L %L %L %L %L %L %L" vbsfile "powershell.exe" psfile txtfile bmpfile fontname fontstyle sprintf(nil "%d" fontpx))
	)
	if(boomskill_bridge_function_defined('ipcBeginProcess) && boomskill_bridge_function_defined('ipcWait) then
		cid = ipcBeginProcess(cmdLine)
		when(cid
			ipcWait(cid)
			okRun = t
		)
	)
	unless(okRun
		when(boundp('axlRunBatchDBProgram)
			cmdFmt = strcat(cmdLine " \"%s\"")
			runRet = axlRunBatchDBProgram("boomskill_text2bmp" cmdFmt)
			when(runRet == t
				okRun = t
			)
		)
	)
	unless(okRun
		if(boundp('sh) then
			sh(cmdLine)
		else
			shell(cmdLine)
		)
		okRun = t
	)

	; Cleanup temp scripts
	when(isFile(vbsfile)
		deleteFile(vbsfile)
	)
	when(isFile(psfile)
		deleteFile(psfile)
	)
	when(isFile(txtfile)
		deleteFile(txtfile)
	)

	; Return list(bmpfile previewfile) or nil
	if(okRun && isFile(bmpfile) && fileLength(bmpfile) > 62 then
		if(includePreview && previewfile && isFile(previewfile) && fileLength(previewfile) > 62 then
			list(bmpfile previewfile)
		else
			when(previewfile && isFile(previewfile)
				deleteFile(previewfile)
			)
			list(bmpfile nil)
		)
	else
		when(previewfile && isFile(previewfile)
			deleteFile(previewfile)
		)
		when(isFile(bmpfile)
			deleteFile(bmpfile)
		)
		nil
	)
)
)

; Form-based wrapper: extracts params from form, generates BMP with preview.
procedure( boomskill_Logo_TextToBmp(form)
let((result)
	form->preview_bmp_file = nil
	result = boomskill_Logo_TextToBmpCore(
		form->var->logo_text
		form->var->logo_font
		form->logo_style
		form->var->pic_size
		300
		120
	)
	when(result
		when(cadr(result)
			form->preview_bmp_file = cadr(result)
		)
		car(result)
	)
)
)

; Standalone wrapper: direct parameters, no preview.
procedure( boomskill_Logo_TextToBmp_NoForm(textval @optional fontname fontstyle size_mm)
let((result)
	result = boomskill_Logo_TextToBmpCore(textval fontname fontstyle size_mm)
	when(result
		car(result)
	)
)
)

procedure( boomskill_Logo_PickPointFromCursor(bmpdate pic_size_mm)
let((width height tt pixel_size box pick)
	pick = nil
	width = (bmpdate[21] << 24) + (bmpdate[20] << 16) + (bmpdate[19] << 8) + bmpdate[18]
	height = (bmpdate[25] << 24) + (bmpdate[24] << 16) + (bmpdate[23] << 8) + bmpdate[22]
	when(numberp(width) && width > 0 && numberp(height) && height > 0
		tt = pic_size_mm
		when(stringp(tt)
			tt = atof(tt)
		)
		unless(numberp(tt) && tt > 0
			tt = 1.0
		)
		pixel_size = axlMKS2UU(sprintf(nil "%L mm" tt)) / height
		box = list(list(0 0) list(width*pixel_size height*pixel_size))
		axlClearDynamics()
		axlAddSimpleMoveDynamics(0:0 axlPathStart(box) "box" ?ref_point 0:0)
		pick = axlEnterPoint()
		axlClearDynamics()
	)
	pick
)
)

procedure( boomskill_Logo_CleanupFile(filePath)
	when(filePath && filePath != "" && isFile(filePath)
		deleteFile(filePath)
	)
)

procedure( boomskill_Logo_QueueBridgePlace(@optional window timerId elapsedTime)
let((pending ret)
	pending = nil
	when(boundp('boomskill_global)
		pending = boomskill_global->LogoPickPending
	)
	when(pending
		axlShell("noappmode")
		ret = errset(boomskill_Logo_BridgePlace() t)
	)
)
)

procedure( boomskill_Logo_StartPickPlacement(layerclass layersubclass pic_size_mm neg bmpFile @optional cleanupBmpFile)
let((pending result)
	result = "PENDING"
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	if(boomskill_global->LogoPickPending then
		boomskill_Logo_CleanupFile(cleanupBmpFile)
	else
		pending = ncons(nil)
		pending->layerclass = layerclass
		pending->layersubclass = layersubclass
		pending->pic_size_mm = pic_size_mm
		pending->neg = neg
		pending->bmpFile = bmpFile
		pending->cleanupBmpFile = cleanupBmpFile
		boomskill_global->LogoPickPending = pending
		boomskill_global->LogoPickTimerId = axlUIWTimerAdd(nil 80 t 'boomskill_Logo_QueueBridgePlace)
	)
	result
)
)

procedure( boomskill_Logo_BridgePlace()
let((pending tt pickxy ret targetLayer result)
	result = "NO_PENDING"
	when(boundp('boomskill_global)
		pending = boomskill_global->LogoPickPending
		boomskill_global->LogoPickPending = nil
		when(pending
			targetLayer = strcat(pending->layerclass "/" pending->layersubclass)
			if(!axlIsLayer(targetLayer) then
				boomskill_Logo_CleanupFile(pending->cleanupBmpFile)
				result = nil
			else
				axlShell("noappmode")
				axlVisibleLayer(targetLayer t)
				tt = boomskill_Logo_ReadBmpFile(pending->bmpFile)
				if(!tt then
					boomskill_Logo_CleanupFile(pending->cleanupBmpFile)
					result = nil
				else
					pickxy = boomskill_Logo_PickPointFromCursor(cadr(tt) pending->pic_size_mm)
					if(pickxy then
						ret = errset(axlDBCloak(boomskill_Logo_addshape_core(cadr(tt) car(tt) pending->pic_size_mm pending->neg pending->layerclass pending->layersubclass pickxy) 'shape) t)
						boomskill_Logo_CleanupFile(pending->cleanupBmpFile)
						if(ret then
							result = "PLACED"
						else
							result = nil
						)
					else
						boomskill_Logo_CleanupFile(pending->cleanupBmpFile)
						result = "CANCEL"
					)
				)
			)
		)
	)
	result
)
)

procedure( boomskill_Logo_ApplyBmp(layerclass layersubclass pic_size_mm neg x_mm y_mm bmpFile @optional place_mode cleanupBmpFile)
let((tt pickxy targetLayer placeMode ret result)
	result = nil
	when(layerclass == nil || layerclass == ""
		layerclass = "BOARD GEOMETRY"
	)
	when(layersubclass == nil || layersubclass == ""
		layersubclass = "DIMENSION"
	)
	when(stringp(pic_size_mm)
		pic_size_mm = atof(pic_size_mm)
	)
	unless(numberp(pic_size_mm) && pic_size_mm > 0
		pic_size_mm = 1.0
	)
	when(stringp(x_mm)
		x_mm = atof(x_mm)
	)
	unless(numberp(x_mm)
		x_mm = 0.0
	)
	when(stringp(y_mm)
		y_mm = atof(y_mm)
	)
	unless(numberp(y_mm)
		y_mm = 0.0
	)
	when(stringp(neg)
		neg = member(lowerCase(neg) list("t" "true" "1" "yes" "y"))
	)
	placeMode = "pick"
	when(place_mode != nil
		if(stringp(place_mode) then
			placeMode = lowerCase(place_mode)
		else
			placeMode = lowerCase(sprintf(nil "%L" place_mode))
		)
	)
	when(!member(placeMode list("pick" "xy"))
		placeMode = "pick"
	)
	targetLayer = strcat(layerclass "/" layersubclass)
	if(!axlIsLayer(targetLayer) then
		printf(">>Layer not found: %L\n" targetLayer)
		boomskill_Logo_CleanupFile(cleanupBmpFile)
		result = nil
	else
		if(equal(placeMode "pick") then
			result = boomskill_Logo_StartPickPlacement(layerclass layersubclass pic_size_mm neg bmpFile cleanupBmpFile)
		else
			axlShell("noappmode")
			axlVisibleLayer(targetLayer t)
			tt = boomskill_Logo_ReadBmpFile(bmpFile)
			if(!tt then
				boomskill_Logo_CleanupFile(cleanupBmpFile)
				result = nil
			else
				pickxy = list(
					axlMKS2UU(sprintf(nil "%L mm" x_mm))
					axlMKS2UU(sprintf(nil "%L mm" y_mm))
				)
				ret = errset(axlDBCloak(boomskill_Logo_addshape_core(cadr(tt) car(tt) pic_size_mm neg layerclass layersubclass pickxy) 'shape) t)
				boomskill_Logo_CleanupFile(cleanupBmpFile)
				if(ret then
					result = "PLACED"
				else
					result = nil
				)
			)
		)
	)
	result
)
)

procedure( boomskill_Logo_ApplyText(layerclass layersubclass pic_size_mm neg x_mm y_mm logo_text @optional logo_font logo_style place_mode)
let((bmpFile ret)
	ret = nil
	when(logo_font == nil || logo_font == ""
		logo_font = "Arial"
	)
	when(logo_style == nil || logo_style == ""
		logo_style = "Regular"
	)
	bmpFile = boomskill_Logo_TextToBmp_NoForm(logo_text logo_font logo_style pic_size_mm)
	if(!bmpFile then
		printf(">>Text to BMP failed.\n")
		ret = nil
	else
		ret = boomskill_Logo_ApplyBmp(layerclass layersubclass pic_size_mm neg x_mm y_mm bmpFile place_mode bmpFile)
	)
	ret
)
)

; Silk naming aliases for Electron/Desktop flow.
procedure( boomskill_Silk_PlaceBmp(layerclass layersubclass pic_size_mm neg x_mm y_mm bmpFile @optional place_mode cleanupBmpFile)
let((result)
	result = boomskill_Logo_ApplyBmp(layerclass layersubclass pic_size_mm neg x_mm y_mm bmpFile place_mode cleanupBmpFile)
	; "PENDING" is returned by ApplyBmp when pick mode is used via timer.
	; Complete the placement synchronously for bridge callers.
	when(equal(result "PENDING")
		result = boomskill_Logo_BridgePlace()
	)
	result
)
)

procedure( boomskill_Silk_PlaceText(layerclass layersubclass pic_size_mm neg x_mm y_mm logo_text @optional logo_font logo_style place_mode)
	boomskill_Logo_ApplyText(layerclass layersubclass pic_size_mm neg x_mm y_mm logo_text logo_font logo_style place_mode)
)
unless(boundp('boomskill_logo_bridge_cmd_registered)
	axlCmdRegister("boomskill_Logo_BridgePlace" 'boomskill_Logo_BridgePlace ?cmdType "interactive")
	boomskill_logo_bridge_cmd_registered = t
)
unless(boundp('boomskill_silk_bridge_cmd_registered)
	axlCmdRegister("boomskill_Silk_BridgePlace" 'boomskill_Logo_BridgePlace ?cmdType "interactive")
	boomskill_silk_bridge_cmd_registered = t
)
; ============================================================================
; Wrapper functions for Electron Bridge API
; ============================================================================

; Create Pad - Runtime wrapper for Electron/Desktop flow
procedure( boomskill_CreatePad(padType padShape holeShape padName units width height holeDiameter1 holeDiameter2 soldermaskExpansion outputDir)
let((form generatedFile targetFile)
	unless(axlDBGetDesign()
		printf(">>CreatePad failed: no design is open.\n")
		return(nil)
	)

	form = ncons(nil)
	form->var = ncons(nil)

	when(stringp(padType)
		padType = lowerCase(padType)
	)
	when(stringp(padShape)
		padShape = lowerCase(padShape)
	)
	when(stringp(holeShape)
		holeShape = lowerCase(holeShape)
	)
	when(stringp(units)
		units = lowerCase(units)
	)
	when(padName == nil
		padName = ""
	)
	unless(stringp(padName)
		padName = sprintf(nil "%L" padName)
	)

	when(stringp(width)
		width = atof(width)
	)
	when(stringp(height)
		height = atof(height)
	)
	when(stringp(holeDiameter1)
		holeDiameter1 = atof(holeDiameter1)
	)
	when(stringp(holeDiameter2)
		holeDiameter2 = atof(holeDiameter2)
	)
	when(stringp(soldermaskExpansion)
		soldermaskExpansion = atof(soldermaskExpansion)
	)
	unless(numberp(width) && width > 0
		printf(">>CreatePad invalid width: %L\n" width)
		return(nil)
	)
	unless(numberp(height) && height > 0
		printf(">>CreatePad invalid height: %L\n" height)
		return(nil)
	)
	unless(numberp(holeDiameter1) && holeDiameter1 > 0
		holeDiameter1 = 0.0
	)
	unless(numberp(holeDiameter2) && holeDiameter2 > 0
		holeDiameter2 = 0.0
	)
	unless(numberp(soldermaskExpansion) && soldermaskExpansion >= 0
		soldermaskExpansion = 0.0
	)

	unless(units == "mm" || units == "mil"
		units = "mil"
	)
	form->var->unitsel = units
	form->var->value_W = width
	form->var->value_H = height
	form->var->value_D1 = holeDiameter1
	form->var->value_D2 = holeDiameter2
	form->var->sold_val = soldermaskExpansion

	form->var->padtype = "padtype_smd"
	when(padType == "hole"
		form->var->padtype = "padtype_hole"
	)
	when(padType == "via"
		form->var->padtype = "padtype_via"
	)

	form->var->rec_pad = nil
	form->var->cir_pad = nil
	form->var->obl_pad = nil
	form->var->cir_cir_hole = nil
	form->var->cir_Rec_hole = nil
	form->var->cir_oval_hole = nil
	form->var->oval_oval_hole = nil
	form->var->nth_hole = nil

	case(form->var->padtype
		("padtype_smd"
			cond(
				(padShape == "circle"
					form->var->cir_pad = t
				)
				(padShape == "oblong"
					form->var->obl_pad = t
				)
				(t
					form->var->rec_pad = t
				)
			)
		)
		("padtype_hole"
			cond(
				(holeShape == "rectangle"
					form->var->cir_Rec_hole = t
				)
				(holeShape == "oval"
					form->var->cir_oval_hole = t
				)
				(t
					form->var->cir_cir_hole = t
				)
			)
		)
		("padtype_via"
			form->var->cir_cir_hole = t
			form->var->sold_val = 0.0
		)
	)

	when(form->var->padtype == "padtype_smd" && form->var->cir_pad
		form->var->value_H = form->var->value_W
	)
	when(form->var->padtype != "padtype_smd"
		unless(numberp(form->var->value_D1) && form->var->value_D1 > 0
			printf(">>CreatePad invalid hole diameter D1: %L\n" form->var->value_D1)
			return(nil)
		)
	)

	when(padName != ""
		form->var->pad_name = lowerCase(padName)
	)
	when(!form->var->pad_name || form->var->pad_name == ""
		boomskill_create_pad_RenamePad(form)
	)
	unless(form->var->pad_name && form->var->pad_name != ""
		printf(">>CreatePad pad name is empty.\n")
		return(nil)
	)

	unless(outputDir && outputDir != "" && isDir(outputDir)
		printf(">>CreatePad output directory invalid: %L\n" outputDir)
		return(nil)
	)

	targetFile = strcat(outputDir "/" form->var->pad_name ".pad")
	generatedFile = boomskill_create_pad_CreateAction(form)
	unless(generatedFile && isFile(generatedFile)
		when(isFile(targetFile)
			return(strcat("EXISTS:" targetFile))
		)
		printf(">>CreatePad generation failed.\n")
		return(nil)
	)

	when(isFile(targetFile)
		deleteFile(generatedFile)
		return(strcat("EXISTS:" targetFile))
	)
	unless(axlOSFileMove(generatedFile targetFile)
		printf(">>CreatePad move failed: %L -> %L\n" generatedFile targetFile)
		return(nil)
	)
	targetFile
)
)

; Auto Via - Runtime wrapper for Electron/Desktop flow
procedure( boomskill_AutoVia_Run(netName viaName spacingMils gridMils @optional layers)
let((form matchedVia ret)
	unless(axlDBGetDesign()
		printf(">>AutoVia failed: no design is open.\n")
		return(nil)
	)

	form = ncons(nil)
	boomskill_AutoVia_int_var(form)
	unless(form->var && form->pop
		printf(">>AutoVia initialization failed.\n")
		return(nil)
	)

	when(stringp(netName) && netName != ""
		form->var->gndname = netName
	)
	when(stringp(viaName) && viaName != ""
		matchedVia = nil
		foreach(n0 form->pop->viasel
			when(lowerCase(n0) == lowerCase(viaName)
				matchedVia = n0
			)
		)
		when(matchedVia
			form->var->viasel = matchedVia
		)
	)
	unless(form->var->viasel
		printf(">>AutoVia failed: no via definition is available.\n")
		return(nil)
	)

	when(stringp(spacingMils)
		spacingMils = atof(spacingMils)
	)
	when(stringp(gridMils)
		gridMils = atof(gridMils)
	)
	unless(numberp(spacingMils) && spacingMils > 0
		spacingMils = 10.0
	)
	unless(numberp(gridMils) && gridMils > 0
		gridMils = 100.0
	)

	form->var->unitsel = "mil"
	form->var->via_svalue = spacingMils
	form->var->via_space = gridMils
	form->var->placetype = "matrixSel"

	axlDBTransactionMark(form->mark)
	ret = errset(axlDBCloak(boomskill_AutoVia_Matrix(form) 'shape) t)
	if(ret then
		axlDBTransactionCommit(form->mark)
		t
	else
		axlDBTransactionOops(form->mark)
		printf(">>AutoVia execution failed.\n")
		nil
	)
)
)

; Add Dynamic Shape - Runtime wrapper for Electron/Desktop flow
procedure( boomskill_AddDynShape_Run(netName layer thermalReliefWidth @optional fillType shapeType voidSpacingMils thermalReliefGap priority createKeepout)
let((form matchedLayer ret)
	unless(axlDBGetDesign()
		printf(">>AddDynShape failed: no design is open.\n")
		return(nil)
	)

	form = ncons(nil)
	boomskill_AddDynShape_int_var(form)
	unless(form->var && form->pop
		printf(">>AddDynShape initialization failed.\n")
		return(nil)
	)

	when(stringp(netName) && netName != ""
		form->var->netname = netName
	)
	when(stringp(layer) && layer != ""
		matchedLayer = nil
		foreach(n0 form->pop->layersel
			when(lowerCase(n0) == lowerCase(layer)
				matchedLayer = n0
			)
		)
		when(matchedLayer
			form->var->layersel = matchedLayer
		)
	)

	when(stringp(thermalReliefWidth)
		thermalReliefWidth = atof(thermalReliefWidth)
	)
	when(fixp(thermalReliefWidth)
		thermalReliefWidth = float(thermalReliefWidth)
	)
	unless(numberp(thermalReliefWidth) && thermalReliefWidth > 0
		thermalReliefWidth = float(form->var->fix_therm_width)
	)
	form->var->unitsel = "mil"
	form->var->fix_therm_width = thermalReliefWidth

	when(createKeepout != nil
		if(stringp(createKeepout) then
			if(member(lowerCase(createKeepout) list("t" "true" "1" "yes" "y")) then
				form->var->create_keepout = t
			else
				form->var->create_keepout = nil
			)
		else
			form->var->create_keepout = createKeepout
		)
	)

	boomskill_RunScrFile('fix_therm_width form->var->fix_therm_width)
	ret = errset(axlDBCloak(boomskill_AddDynShape_action(form) 'shape) t)
	if(ret then
		t
	else
		printf(">>AddDynShape execution failed.\n")
		nil
	)
)
)

; Export Symbol - Get list of symbols in current design
procedure( boomskill_GetSymbolList()
let((symbolList dbid jsonStr first)
	symbolList = nil

	; Check if design is open
	unless(axlDBGetDesign()
		printf(">>No design is open.\n")
		return("[]")
	)

	; Collect symbol names
	foreach(dbid axlDBGetDesign()->symbols
		when(dbid->name
			symbolList = cons(dbid->name symbolList)
		)
	)
	symbolList = reverse(symbolList)

	; Build JSON array string
	jsonStr = "["
	first = t
	foreach(sym symbolList
		if(first then
			first = nil
		else
			jsonStr = strcat(jsonStr ",")
		)
		jsonStr = strcat(jsonStr "\"" sym "\"")
	)
	jsonStr = strcat(jsonStr "]")
	jsonStr
)  ; end let
)  ; end procedure

; Export Symbol - Export symbols to directory
procedure( boomskill_ExportSymbols(symbolsJson outputDir)
let((symbols symbolList success count i len symbolName)
	symbols = nil
	symbolList = list()
	count = 0

	; Parse JSON array manually (simple parser for ["sym1","sym2"])
	when(symbolsJson && symbolsJson != ""
		; Remove brackets and quotes, split by comma
		symbolsJson = substring(symbolsJson 2 strlen(symbolsJson) - 1)
		symbols = parseString(symbolsJson ",")
		foreach(s symbols
			; Remove quotes and whitespace
			s = substring(s 2 strlen(s) - 1)
			symbolList = append1(symbolList s)
		)
	)

	unless(symbolList
		printf(">>No symbols specified for export.\n")
		return(nil)
	)

	unless(outputDir && outputDir != ""
		printf(">>No output directory specified.\n")
		return(nil)
	)

	unless(isDir(outputDir)
		printf(">>Output directory does not exist: %s\n" outputDir)
		return(nil)
	)

	unless(axlDBGetDesign()
		printf(">>No design is open.\n")
		return(nil)
	)

	; Export each symbol
	foreach(symbolName symbolList
		when(symbolName && symbolName != ""
			success = axlDBExportSymbol(symbolName strcat(outputDir "/" symbolName ".dra"))
			when(success
				count = count + 1
			)
		)
	)
	t
)
)

; Package Manager - Get installed packages (placeholder)
procedure( boomskill_GetInstalledPackages()
let((packages)
	packages = "[]"
	packages
)
)

; Package Manager - Install package (placeholder)
procedure( boomskill_InstallPackage(packageId)
	nil
)

; Package Manager - Uninstall package (placeholder)
procedure( boomskill_UninstallPackage(packageId)
	nil
)

; Package Manager - Update package (placeholder)
procedure( boomskill_UpdatePackage(packageId)
	nil
)
