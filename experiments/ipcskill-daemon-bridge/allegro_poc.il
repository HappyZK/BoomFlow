unless(boundp('boomskill_poc_global)
	defvar(boomskill_poc_global ncons(nil))
)

procedure( boomskill_poc_extract_message(@optional a b c)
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

procedure( boomskill_poc_on_stdout(@optional a b c)
let((line)
	line = boomskill_poc_extract_message(a b c)
	when(line && line != ""
		printf(">>[POC] daemon: %s\n" line)
	)
)
)

procedure( boomskill_poc_on_stderr(@optional a b c)
let((line)
	line = boomskill_poc_extract_message(a b c)
	when(line && line != ""
		printf(">>[POC] daemon stderr: %s\n" line)
	)
)
)

procedure( boomskill_poc_on_exit(@optional cid status)
	when(boundp('boomskill_poc_global)
		boomskill_poc_global->ChildId = nil
	)
	printf(">>[POC] daemon exited: %L\n" status)
)

procedure( boomskill_poc_is_alive()
prog((cid ret)
	unless(boundp('boomskill_poc_global)
		return(nil)
	)
	cid = boomskill_poc_global->ChildId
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

procedure( boomskill_poc_start(@optional pipeName)
prog((scriptPath safePipe cmdLine ret cid)
	unless(boundp('boomskill_poc_global)
		defvar(boomskill_poc_global ncons(nil))
	)
	when(boomskill_poc_is_alive()
		printf(">>[POC] daemon already running: %L\n" boomskill_poc_global->ChildId)
		return(boomskill_poc_global->ChildId)
	)
	safePipe = pipeName
	unless(safePipe && safePipe != ""
		safePipe = "boomskill-ipcskill-poc"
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
	ret = errset(ipcSkillProcess(cmdLine "" "boomskill_poc_on_stdout" "boomskill_poc_on_stderr" "boomskill_poc_on_exit") t)
	unless(ret
		ret = errset(ipcSkillProcess(cmdLine "" 'boomskill_poc_on_stdout 'boomskill_poc_on_stderr 'boomskill_poc_on_exit) t)
	)
	cid = nil
	when(ret
		cid = car(ret)
	)
	unless(cid
		printf(">>[POC] daemon start failed.\n")
		return(nil)
	)
	boomskill_poc_global->ChildId = cid
	boomskill_poc_global->PipeName = safePipe
	printf(">>[POC] daemon started: %L pipe=%s\n" cid safePipe)
	cid
)
)

procedure( boomskill_poc_stop()
prog((cid ret)
	unless(boundp('boomskill_poc_global)
		return(nil)
	)
	cid = boomskill_poc_global->ChildId
	unless(cid
		printf(">>[POC] daemon is not running.\n")
		return(nil)
	)
	ret = nil
	when(boundp('ipcKillProcess)
		ret = errset(ipcKillProcess(cid) t)
	)
	boomskill_poc_global->ChildId = nil
	printf(">>[POC] stop requested for %L.\n" cid)
	if(ret then t else nil)
)
)

procedure( boomskill_poc_status()
prog((cid alive pipe)
	unless(boundp('boomskill_poc_global)
		return(list(nil nil nil))
	)
	cid = boomskill_poc_global->ChildId
	alive = boomskill_poc_is_alive()
	pipe = boomskill_poc_global->PipeName
	printf(">>[POC] cid=%L alive=%L pipe=%L\n" cid alive pipe)
	list(cid alive pipe)
)
)

when(boundp('axlCmdRegister)
	unless(boundp('boomskill_poc_cmd_registered)
		axlCmdRegister("BoomSkillPocStart" 'boomskill_poc_start ?cmdType "general")
		axlCmdRegister("BoomSkillPocStop" 'boomskill_poc_stop ?cmdType "general")
		axlCmdRegister("BoomSkillPocStatus" 'boomskill_poc_status ?cmdType "general")
		boomskill_poc_cmd_registered = t
	)
)

