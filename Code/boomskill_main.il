procedure( boomskill_ensure_runtime_loaded()
prog((codeFile)
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	unless(boomskill_global->InstallPath
		boomskill_global->InstallPath = getWorkingDir()
	)
	unless(boomskill_global->RuntimeLoaded
		codeFile = strcat(boomskill_global->InstallPath "/Code/boomskill_code.il")
		load(codeFile)
		boomskill_global->RuntimeLoaded = t
		printf(">>BoomSkill runtime loaded: %s\n" codeFile)
	)
	t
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
procedure( boomskill_bridge_poll(@optional window timerId elapsedTime)
prog((cmdFile readyFile port line reqId ackFile cmdExpr ackPort ret status)
	unless(boundp('boomskill_global)
		return(nil)
	)
	cmdFile = boomskill_global->BridgeCmdFile
	readyFile = boomskill_global->BridgeReadyFile
	when(readyFile
		ackPort = outfile(readyFile)
		fprintf(ackPort "ready\n")
		close(ackPort)
	)
	when(cmdFile && isFile(cmdFile)
		reqId = nil
		ackFile = nil
		cmdExpr = nil
		port = infile(cmdFile)
		when(gets(line port)
			reqId = line
		)
		when(gets(line port)
			ackFile = line
		)
		when(gets(line port)
			cmdExpr = line
			while(gets(line port)
				cmdExpr = strcat(cmdExpr "\n" line)
			)
		)
		close(port)
		deleteFile(cmdFile)
		status = "OK"
		unless(cmdExpr && cmdExpr != ""
			status = "ERROR:EMPTY_COMMAND"
		)
		when(equal(status "OK")
			boomskill_ensure_runtime_loaded()
			ret = errset(evalstring(cmdExpr) t)
			unless(ret
				status = "ERROR:EVAL_FAILED"
			)
			when(equal(status "OK")
				status = sprintf(nil "OK:%L" car(ret))
			)
		)
		when(ackFile && ackFile != ""
			ackPort = outfile(ackFile)
			fprintf(ackPort "%s\n" status)
			close(ackPort)
		)
	)
	boomskill_global->BridgeTimerId = axlUIWTimerAdd(nil 1200 t 'boomskill_bridge_poll)
)
)
procedure( boomskill_bridge_init()
prog((tmpRoot bridgeDir bridgeCmd bridgeReady)
	unless(boundp('boomskill_global)
		defvar(boomskill_global ncons(nil))
	)
	when(boomskill_global->BridgeTimerId
		return(t)
	)
	tmpRoot = boomskill_bridge_get_tempdir()
	bridgeDir = strcat(tmpRoot "/boomskill_bridge")
	bridgeCmd = strcat(bridgeDir "/bridge.cmd")
	bridgeReady = strcat(bridgeDir "/bridge.ready")
	shell(sprintf(nil "cmd /c if not exist %L mkdir %L" bridgeDir bridgeDir))
	boomskill_global->BridgeDir = bridgeDir
	boomskill_global->BridgeCmdFile = bridgeCmd
	boomskill_global->BridgeReadyFile = bridgeReady
	boomskill_global->BridgeTimerId = axlUIWTimerAdd(nil 1200 t 'boomskill_bridge_poll)
	printf(">>BoomSkill bridge ready: %s\n" bridgeDir)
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
			when(rexMatchp("load.*boomskill_main.il\")+" n0)
				InstallPath = car(axlDMFileParts(cadr(parseString(n0 " ()\t\n\""))))
				InstallPath = buildString(reverse(cdr(reverse(parseString(InstallPath "/\\")))) "/")
			)
		)
		close(port)
	)
	unless(InstallPath
		InstallPath = getWorkingDir()
	)
	boomskill_global->InstallPath = InstallPath
	boomskill_global->RuntimeLoaded = nil
	boomskill_bridge_init()
	timerId = axlUIWTimerAdd(nil 1000 t 'boomskill_menu_load)
	printf("\n\n>>BoomSkill\262\313\265\245\316\264\274\323\324\330\243\254\307\353\312\344\310\353\243\272BoomSkill\n\n")
	axlCmdRegister("BoomSkill" 'boomskill_menu_load ?cmdType "general")
)
)
procedure( boomskill_install()
let((tt file port)
	tt = setof(x0 getSkillPath() (isFile(strcat(x0 "/allegro.ilinit")) == t))
	when(tt
		file = strcat(axlOSSlash(car(tt)) "/allegro.ilinit")
		port = outfile(file "a")
		fprintf(port "\nload(%L)" strcat(getWorkingDir() "/Code/boomskill_main.il"))
		close(port)
	)
)
)
boomskill_int()