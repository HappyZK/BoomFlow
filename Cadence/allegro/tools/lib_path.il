; ============================================================================
; BoomFlow Allegro Library Path Manager
; File: Cadence/allegro/tools/lib_path.il
; Ported & hardened from legacy Set_libpath SKILL script.
;
; Improvements over legacy script:
;   - Uses axlGetVariableList() instead of parseString() so paths with spaces
;     are preserved cleanly without fragmentation
;   - Single boomflow_lp_* namespace, zero global variable leaks, zero .form files
;   - Preserves original path casing (case-insensitive dedupe on Windows)
;   - Properly quotes space-containing paths when saving via axlSetVariableFile
;   - NEVER wipes steppath/devpath when updating psmpath/padpath
;   - Respects session vs persistent ENV mode for ALL operations (add/delete/reorder)
;   - Reports live directory existence (exists) for each path entry
;   - Supports session backup & restore (boomflow_LibPath_RestoreBackup)
; ============================================================================

unless(boundp('boomflow_lp_state)
	defvar(boomflow_lp_state ncons(nil))
)

; ── Helpers ──────────────────────────────────────────────────────────────────

procedure( boomflow_lp_json_escape(str)
let((out ch)
	if(!stringp(str) then
		""
	else
		out = ""
		for(i 1 strlen(str)
			ch = substring(str i 1)
			cond(
				(ch == "\\" out = strcat(out "\\\\"))
				(ch == "\"" out = strcat(out "\\\""))
				(ch == "\n" out = strcat(out "\\n"))
				(ch == "\r" out = strcat(out "\\r"))
				(ch == "\t" out = strcat(out "\\t"))
				(t out = strcat(out ch))
			)
		)
		out
	)
)
)

procedure( boomflow_lp_json_str(str)
	sprintf(nil "\"%s\"" boomflow_lp_json_escape(str))
)

procedure( boomflow_lp_valid_var_p(varName)
	and(
		stringp(varName)
		member(lowerCase(varName) '("psmpath" "padpath" "steppath" "devpath")) != nil
	)
)

procedure( boomflow_lp_normalize_path(rawPath)
let((p)
	if(!stringp(rawPath) then
		""
	else
		p = rawPath
		; Trim surrounding whitespace & matching double quotes
		while(strlen(p) > 0 && member(substring(p 1 1) '(" " "\t" "\r" "\n"))
			p = substring(p 2)
		)
		while(strlen(p) > 0 && member(substring(p strlen(p) 1) '(" " "\t" "\r" "\n"))
			p = substring(p 1 strlen(p) - 1)
		)
		when(strlen(p) >= 2 && substring(p 1 1) == "\"" && substring(p strlen(p) 1) == "\""
			p = substring(p 2 strlen(p) - 2)
		)
		when(p != ""
			p = axlOSSlash(p)
		)
		p
	)
)
)

procedure( boomflow_lp_is_token_path(p)
	if(!stringp(p) || p == "" then
		t
	else
		; Anything without a drive root (e.g. C:/) or UNC/POSIX root (/) is a relative/env token path
		!or(
			rexMatchp("^[a-zA-Z]:[/\\\\]" p)
			rexMatchp("^[/\\\\]" p)
		)
	)
)

procedure( boomflow_lp_path_exists(p)
let((designDir candidate)
	cond(
		(!stringp(p) || p == "" nil)
		(rexMatchp("^\\$" p) t)
		(isDir(p) t)
		(t
			designDir = car(errset(getWorkingDir() nil))
			if(stringp(designDir) && designDir != "" then
				candidate = strcat(axlOSSlash(designDir) "/" p)
				isDir(candidate) == t
			else
				nil
			)
		)
	)
)
)

procedure( boomflow_lp_read_list(varName)
let((rawList cleaned)
	rawList = car(errset(axlGetVariableList(varName) nil))
	cleaned = nil
	foreach(item rawList
		when(stringp(item) && item != ""
			cleaned = cons(item cleaned)
		)
	)
	reverse(cleaned)
)
)

procedure( boomflow_lp_dedupe_paths(pathList)
let((seen key result)
	seen = makeTable("bf_lp_seen" nil)
	result = nil
	foreach(p pathList
		when(stringp(p) && p != ""
			key = lowerCase(p)
			; Strip trailing slash only for dedupe comparison (keep drive root like C:/)
			when(strlen(key) > 3 && substring(key strlen(key) 1) == "/"
				key = substring(key 1 strlen(key) - 1)
			)
			unless(seen[key]
				seen[key] = t
				result = cons(p result)
			)
		)
	)
	reverse(result)
)
)

procedure( boomflow_lp_format_env_value(pathList)
let((parts)
	parts = nil
	foreach(p pathList
		when(stringp(p) && p != ""
			if(nindex(p " ") then
				parts = cons(sprintf(nil "\"%s\"" p) parts)
			else
				parts = cons(p parts)
			)
		)
	)
	buildString(reverse(parts) " ")
)
)

procedure( boomflow_lp_save_backup()
	boomflow_lp_state->backup = list(
		list("psmpath" boomflow_lp_read_list("psmpath"))
		list("padpath" boomflow_lp_read_list("padpath"))
		list("steppath" boomflow_lp_read_list("steppath"))
		list("devpath" boomflow_lp_read_list("devpath"))
	)
	t
)

procedure( boomflow_lp_apply_var(varName pathList persistEnv)
let((deduped okSession okEnv formatted)
	deduped = boomflow_lp_dedupe_paths(pathList)
	okSession = if(deduped then
		car(errset(axlSetVariable(varName deduped) nil))
	else
		errset(axlUnsetVariable(varName) nil)
		t
	)
	okEnv = t
	when(persistEnv
		formatted = boomflow_lp_format_env_value(deduped)
		if(deduped then
			okEnv = car(errset(axlSetVariableFile(varName formatted) nil))
		else
			if(getd('axlUnsetVariableFile) then
				errset(axlUnsetVariableFile(varName) nil)
			else
				errset(axlSetVariableFile(varName "") nil)
			)
		)
	)
	and(okSession != nil okEnv != nil)
)
)

procedure( boomflow_lp_entries_json(varName)
let((items jsonItems isRel exists)
	items = boomflow_lp_read_list(varName)
	jsonItems = nil
	foreach(p items
		isRel = boomflow_lp_is_token_path(p)
		exists = boomflow_lp_path_exists(p)
		jsonItems = cons(
			sprintf(nil "{\"path\":%s,\"exists\":%s,\"isRelative\":%s}"
				boomflow_lp_json_str(p)
				if(exists then "true" else "false")
				if(isRel then "true" else "false")
			)
			jsonItems
		)
	)
	sprintf(nil "[%s]" buildString(reverse(jsonItems) ","))
)
)

procedure( boomflow_lp_snapshot_json()
let((localEnv envFile designName hasBackup)
	localEnv = or(car(errset(axlGetVariable("localenv") nil)) "")
	envFile = if(localEnv != "" then strcat(axlOSSlash(localEnv) "/env") else "")
	designName = or(car(errset(axlDBGetDesign()->name nil)) car(errset(axlCurrentDesign() nil)) "")
	hasBackup = boomflow_lp_state->backup != nil
	sprintf(nil
		"{\"ok\":true,\"designName\":%s,\"envFile\":%s,\"hasBackup\":%s,\"paths\":{\"psmpath\":%s,\"padpath\":%s,\"steppath\":%s,\"devpath\":%s}}"
		boomflow_lp_json_str(designName)
		boomflow_lp_json_str(envFile)
		if(hasBackup then "true" else "false")
		boomflow_lp_entries_json("psmpath")
		boomflow_lp_entries_json("padpath")
		boomflow_lp_entries_json("steppath")
		boomflow_lp_entries_json("devpath")
	)
)
)

; ── Public Entry 1: Get All Library Paths ────────────────────────────────────

procedure( boomflow_LibPath_GetAll()
	boomflow_lp_snapshot_json()
)

; ── Public Entry 2: Replace One Path Variable ────────────────────────────────
; pathsEncoded: pipe-separated ("|") list of paths (preserves spaces & case)

procedure( boomflow_LibPath_SetVar(varName pathsEncoded persistEnv)
prog((key rawTokens cleaned doPersist)
	unless(boomflow_lp_valid_var_p(varName)
		return("{\"ok\":false,\"error\":\"Invalid library path variable name.\"}")
	)
	key = lowerCase(varName)
	doPersist = and(persistEnv != nil persistEnv != 0 persistEnv != "false" persistEnv != "0")

	unless(boomflow_lp_state->backup
		boomflow_lp_save_backup()
	)
	boomflow_lp_save_backup()

	cleaned = nil
	when(stringp(pathsEncoded) && pathsEncoded != ""
		rawTokens = parseString(pathsEncoded "|")
		foreach(tok rawTokens
			let((norm)
				norm = boomflow_lp_normalize_path(tok)
				when(norm != ""
					cleaned = cons(norm cleaned)
				)
			)
		)
	)
	cleaned = reverse(cleaned)

	boomflow_lp_apply_var(key cleaned doPersist)
	return(boomflow_lp_snapshot_json())
)
)

; ── Public Entry 3: Batch Add Directory to Selected Variables ────────────────
; varsEncoded: comma-separated subset of "psmpath,padpath,steppath,devpath"
; position: "prepend" (highest priority) or "append"

procedure( boomflow_LibPath_AddToVars(dirPath varsEncoded persistEnv position)
prog((normDir varTokens doPersist isAppend addedVars curList nextList)
	normDir = boomflow_lp_normalize_path(dirPath)
	when(normDir == ""
		return("{\"ok\":false,\"error\":\"Directory path cannot be empty.\"}")
	)

	doPersist = and(persistEnv != nil persistEnv != 0 persistEnv != "false" persistEnv != "0")
	isAppend = and(stringp(position) lowerCase(position) == "append")

	varTokens = if(stringp(varsEncoded) then parseString(varsEncoded ",;| ") else nil)
	addedVars = nil
	foreach(tok varTokens
		when(boomflow_lp_valid_var_p(tok) && !member(lowerCase(tok) addedVars)
			addedVars = cons(lowerCase(tok) addedVars)
		)
	)
	addedVars = reverse(addedVars)
	unless(addedVars
		return("{\"ok\":false,\"error\":\"Please select at least one target path variable.\"}")
	)

	boomflow_lp_save_backup()

	foreach(v addedVars
		curList = boomflow_lp_read_list(v)
		nextList = if(isAppend then
			append(curList list(normDir))
		else
			cons(normDir curList)
		)
		boomflow_lp_apply_var(v nextList doPersist)
	)

	return(boomflow_lp_snapshot_json())
)
)

; ── Public Entry 4: Restore Last Session Backup ──────────────────────────────

procedure( boomflow_LibPath_RestoreBackup(persistEnv)
prog((doPersist)
	unless(boomflow_lp_state->backup
		return("{\"ok\":false,\"error\":\"No library path backup available.\"}")
	)
	doPersist = and(persistEnv != nil persistEnv != 0 persistEnv != "false" persistEnv != "0")
	foreach(pair boomflow_lp_state->backup
		boomflow_lp_apply_var(car(pair) cadr(pair) doPersist)
	)
	return(boomflow_lp_snapshot_json())
)
)
