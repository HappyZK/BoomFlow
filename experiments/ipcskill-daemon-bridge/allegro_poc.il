unless(boundp('boomflow_poc_global)
	defvar(boomflow_poc_global ncons(nil))
)

procedure( boomflow_poc_extract_message(@optional a b c)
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

procedure( boomflow_poc_on_stdout(@optional a b c)
let((line)
	line = boomflow_poc_extract_message(a b c)
	when(line && line != ""
		printf(">>[POC] daemon: %s\n" line)
	)
)
)

procedure( boomflow_poc_on_stderr(@optional a b c)
let((line)
	line = boomflow_poc_extract_message(a b c)
	when(line && line != ""
		printf(">>[POC] daemon stderr: %s\n" line)
	)
)
)

procedure( boomflow_poc_on_exit(@optional cid status)
	when(boundp('boomflow_poc_global)
		boomflow_poc_global->ChildId = nil
	)
	printf(">>[POC] daemon exited: %L\n" status)
)

procedure( boomflow_poc_is_alive()
prog((cid ret)
	unless(boundp('boomflow_poc_global)
		return(nil)
	)
	cid = boomflow_poc_global->ChildId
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

procedure( boomflow_poc_start(@optional pipeName)
prog((scriptPath safePipe cmdLine ret cid)
	unless(boundp('boomflow_poc_global)
		defvar(boomflow_poc_global ncons(nil))
	)
	when(boomflow_poc_is_alive()
		printf(">>[POC] daemon already running: %L\n" boomflow_poc_global->ChildId)
		return(boomflow_poc_global->ChildId)
	)
	safePipe = pipeName
	unless(safePipe && safePipe != ""
		safePipe = "boomflow-ipcskill-poc"
	)
	scriptPath = strcat(getWorkingDir() "/experiments/ipcskill-daemon-bridge/ipcskill-daemon.js")
	unless(isFile(scriptPath)
		printf(">>[POC] script not found: %s\n" scriptPath)
		return(nil)
	)
	unless(boundp('ipcSkillProcess)
		printf(">>[POC] ipcSkillProcess not found.\n")
		return(nil)
	)
	cmdLine = sprintf(nil "node %L --pipe %L" scriptPath safePipe)
	ret = errset(ipcSkillProcess(cmdLine "" "boomflow_poc_on_stdout" "boomflow_poc_on_stderr" "boomflow_poc_on_exit") t)
	unless(ret
		ret = errset(ipcSkillProcess(cmdLine "" 'boomflow_poc_on_stdout 'boomflow_poc_on_stderr 'boomflow_poc_on_exit) t)
	)
	cid = nil
	when(ret
		cid = car(ret)
	)
	unless(cid
		printf(">>[POC] daemon start failed.\n")
		return(nil)
	)
	boomflow_poc_global->ChildId = cid
	boomflow_poc_global->PipeName = safePipe
	printf(">>[POC] daemon started: %L pipe=%s\n" cid safePipe)
	cid
)
)

procedure( boomflow_poc_stop()
prog((cid ret)
	unless(boundp('boomflow_poc_global)
		return(nil)
	)
	cid = boomflow_poc_global->ChildId
	unless(cid
		printf(">>[POC] daemon is not running.\n")
		return(nil)
	)
	ret = nil
	when(boundp('ipcKillProcess)
		ret = errset(ipcKillProcess(cid) t)
	)
	boomflow_poc_global->ChildId = nil
	printf(">>[POC] stop requested for %L.\n" cid)
	if(ret then t else nil)
)
)

procedure( boomflow_poc_status()
prog((cid alive pipe)
	unless(boundp('boomflow_poc_global)
		return(list(nil nil nil))
	)
	cid = boomflow_poc_global->ChildId
	alive = boomflow_poc_is_alive()
	pipe = boomflow_poc_global->PipeName
	printf(">>[POC] cid=%L alive=%L pipe=%L\n" cid alive pipe)
	list(cid alive pipe)
)
)

when(boundp('axlCmdRegister)
	unless(boundp('boomflow_poc_cmd_registered)
		axlCmdRegister("BoomFlowPocStart" 'boomflow_poc_start ?cmdType "general")
		axlCmdRegister("BoomFlowPocStop" 'boomflow_poc_stop ?cmdType "general")
		axlCmdRegister("BoomFlowPocStatus" 'boomflow_poc_status ?cmdType "general")
		boomflow_poc_cmd_registered = t
	)
)

