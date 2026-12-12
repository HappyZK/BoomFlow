/* BoomFlow Quick Export tool (V2 Atomic Engine + Legacy Compatibility).
 *
 * Industrial-grade manufacturing-output engine for Cadence Allegro PCB Editor
 * (SPB 16.6 / 17.2 / 17.4 / 22.1 / 23.1 / 24.1):
 *   - Non-destructive board & DFM pre-flight inspection (boomflow_QTE_GetContext)
 *   - Atomic per-step execution orchestrated by BoomFlow Rust backend for live
 *     step-by-step progress, log parsing, fab renaming, and ZIP packaging:
 *       * boomflow_QTE_Step_UpdateShapes
 *       * boomflow_QTE_Step_AddDrill (deterministic sentinel completion)
 *       * boomflow_QTE_Step_SetGerber (RS-274X art_param + configurable films)
 *       * boomflow_QTE_Step_SaveDesign
 *       * boomflow_QTE_Step_ExportGerber (artwork + nctape + ncroute + dbdoctor)
 *       * boomflow_QTE_Step_ExportAsm (ADT / ADB assembly Gerber)
 *       * boomflow_QTE_Step_ExportSmt (paste + plctxt + cbm + exact JSON dump)
 *       * boomflow_QTE_Step_ExportPdf (dual-side Top & Bottom filled-pad PDFs)
 *       * boomflow_QTE_Step_ExportDxf (tracked hole outlines + fixed oval slots + cutout/place_bound)
 *       * boomflow_QTE_Step_ExportIpc (IPC-356 bare-board test netlist)
 *   - Preserves legacy boomflow_QuickExport_Run entry point for backward compat.
 */

; =============================================================================
; JSON & Type Coercion Helpers
; =============================================================================

procedure( boomflow_QTE_JsonEscape(str)
let((s out i len ch)
	if(!stringp(str) then
		""
	else
		s = str
		len = strlen(s)
		out = ""
		for(i 1 len
			ch = substring(s i 1)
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

procedure( boomflow_QTE_JsonStr(str)
	sprintf(nil "\"%s\"" boomflow_QTE_JsonEscape(if(stringp(str) then str else "")))
)

procedure( boomflow_QTE_JsonBool(val)
	if(val then "true" else "false")
)

procedure( boomflow_QTE_JsonInt(val)
	if(numberp(val) then sprintf(nil "%d" fix(val)) else "0")
)

procedure( boomflow_QTE_JsonNum(val)
let((fv s)
	fv = if(numberp(val) then float(val) else 0.0)
	when(abs(fv) < 1e-9 fv = 0.0)
	s = sprintf(nil "%.4f" fv)
	rexCompile("0+$")
	s = rexReplace(s "" 1)
	rexCompile("\\.$")
	s = rexReplace(s "" 1)
	if(s == "" || s == "-0" then "0" else s)
)
)

procedure( boomflow_QTE_JsonStrList(items)
let((parts)
	parts = '()
	foreach(item or(items nil)
		when(stringp(item)
			parts = append1(parts boomflow_QTE_JsonStr(item))
		)
	)
	strcat("[" buildString(parts ",") "]")
)
)

procedure( boomflow_QTE_JsonErr(msg)
	strcat("{\"ok\":false,\"error\":" boomflow_QTE_JsonStr(msg) "}")
)

procedure( boomflow_QTE_ToBool(val)
	cond(
		(val == t t)
		(val == nil nil)
		(numberp(val) val != 0)
		(stringp(val)
			member(lowerCase(val) '("t" "true" "1" "yes" "on")) != nil
		)
		(t nil)
	)
)

procedure( boomflow_QTE_ToFloat(val fallback)
let((parsed)
	cond(
		(numberp(val) float(val))
		(stringp(val)
			parsed = errset(atof(val) nil)
			if(parsed && numberp(car(parsed)) then float(car(parsed)) else float(fallback))
		)
		(t float(fallback))
	)
)
)

procedure( boomflow_QTE_ToInt(val fallback)
	fix(round(boomflow_QTE_ToFloat(val fallback)))
)

procedure( boomflow_QTE_ToMmScale()
let((u name)
	u = car(errset(axlDBGetDesignUnits() nil))
	name = lowerCase(or(car(u) "mils"))
	cond(
		(name == "millimeters" 1.0)
		(name == "mils" 0.0254)
		(name == "inches" 25.4)
		(name == "microns" 0.001)
		(name == "centimeters" 10.0)
		(t 0.0254)
	)
)
)

procedure( boomflow_QTE_ParseThicknessMm(raw)
let((s uu scale parsed)
	scale = boomflow_QTE_ToMmScale()
	cond(
		(numberp(raw)
			float(raw) * scale
		)
		(stringp(raw)
			s = car(parseString(raw "\r\n"))
			if(!s || s == "" then
				0.0
			else
				uu = car(errset(axlMKS2UU(s) nil))
				if(numberp(uu) then
					float(uu) * scale
				else
					parsed = car(errset(atof(s) nil))
					if(numberp(parsed) then float(parsed) * scale else 0.0)
				)
			)
		)
		(t 0.0)
	)
)
)

; =============================================================================
; Path, Directory & Layer Helpers
; =============================================================================

procedure( boomflow_QTE_WorkDir()
let((wd)
	wd = errset(axlOSSlash(getWorkingDir()) t)
	if(wd && stringp(car(wd)) then car(wd) else ".")
)
)

procedure( boomflow_QTE_StripTrailingSlash(p)
let((s)
	s = if(stringp(p) then axlOSSlash(p) else "")
	while(strlen(s) > 1 && substring(s strlen(s) 1) == "/" && !(strlen(s) == 3 && substring(s 2 1) == ":")
		s = substring(s 1 (strlen(s) - 1))
	)
	s
)
)

procedure( boomflow_QTE_HasBoardExt(pathStr)
let((low)
	low = lowerCase(if(stringp(pathStr) then pathStr else ""))
	or(
		rexMatchp("\\.brd$" low)
		rexMatchp("\\.mcm$" low)
		rexMatchp("\\.sip$" low)
		rexMatchp("\\.mdd$" low)
	)
)
)

procedure( boomflow_QTE_DesignPath()
prog((raw ret name dir)
	raw = nil
	ret = errset(axlGetDrawingName() nil)
	when(ret && stringp(car(ret)) && car(ret) != ""
		raw = car(ret)
	)
	unless(raw
		ret = errset(axlDBGetDesign()->name nil)
		when(ret && stringp(car(ret)) && car(ret) != ""
			raw = car(ret)
		)
	)
	unless(raw
		ret = errset(axlCurrentDesign() nil)
		when(ret && stringp(car(ret)) && car(ret) != ""
			raw = car(ret)
		)
	)
	unless(raw
		return(nil)
	)
	raw = car(parseString(raw "\r\n"))
	name = axlOSSlash(raw)
	unless(rexMatchp("/" name)
		dir = boomflow_QTE_WorkDir()
		name = strcat(boomflow_QTE_StripTrailingSlash(dir) "/" name)
	)
	unless(boomflow_QTE_HasBoardExt(name)
		name = strcat(name ".brd")
	)
	return(name)
)
)

procedure( boomflow_QTE_DirOf(path)
let((s parts dirParts)
	s = boomflow_QTE_StripTrailingSlash(path)
	if(!rexMatchp("/" s) then
		boomflow_QTE_WorkDir()
	else
		parts = parseString(s "/")
		if(length(parts) <= 1 then
			boomflow_QTE_WorkDir()
		else
			dirParts = reverse(cdr(reverse(parts)))
			if(substring(s 1 1) == "/" then
				strcat("/" buildString(dirParts "/"))
			else
				buildString(dirParts "/")
			)
		)
	)
)
)

procedure( boomflow_QTE_BaseName(path)
let((s base)
	s = if(stringp(path) then car(parseString(path "\r\n")) else "")
	s = axlOSSlash(s)
	base = if(rexMatchp("/" s) then car(last(parseString(s "/"))) else s)
	when(boomflow_QTE_HasBoardExt(base) && strlen(base) > 4
		base = substring(base 1 (strlen(base) - 4))
	)
	base
)
)

procedure( boomflow_QTE_EnsureDir(dirPath)
let((norm parts acc isFirst)
	norm = boomflow_QTE_StripTrailingSlash(dirPath)
	when(norm != "" && !isDir(norm)
		parts = parseString(norm "/")
		acc = if(substring(norm 1 1) == "/" then "/" else "")
		isFirst = t
		foreach(part parts
			if(isFirst && acc == "" then
				acc = part
			else
				if(acc == "/" then
					acc = strcat("/" part)
				else
					acc = strcat(acc "/" part)
				)
			)
			isFirst = nil
			; Skip bare Windows drive letter like "E:"
			unless(rexMatchp("^[A-Za-z]:$" acc)
				unless(isDir(acc)
					errset(createDir(acc) nil)
				)
			)
		)
	)
	isDir(norm)
)
)

procedure( boomflow_QTE_CleanDirFiles(dirPath)
let((norm full)
	norm = boomflow_QTE_StripTrailingSlash(dirPath)
	when(isDir(norm)
		foreach(fname or(getDirFiles(norm) nil)
			unless(fname == "." || fname == ".."
				full = strcat(norm "/" fname)
				when(isFile(full) && isWritable(full)
					errset(deleteFile(full) nil)
				)
			)
		)
	)
	t
)
)

procedure( boomflow_QTE_LayerExists(layerStr)
let((ret)
	if(!stringp(layerStr) || layerStr == "" then
		nil
	else
		ret = errset(axlIsLayer(layerStr) nil)
		if(ret && car(ret) then t else nil)
	)
)
)

procedure( boomflow_QTE_FilterExistingLayers(layerList)
let((seen out)
	seen = makeTable("qteSeenLayer" nil)
	out = '()
	foreach(ly or(layerList nil)
		when(stringp(ly) && ly != "" && !seen[upperCase(ly)]
			when(boomflow_QTE_LayerExists(ly)
				seen[upperCase(ly)] = t
				out = append1(out ly)
			)
		)
	)
	out
)
)

procedure( boomflow_QTE_SetArtworkDir(dir)
	errset(axlUnsetVariable("ads_sdart") nil)
	errset(axlSetVariable("ads_sdart" dir) t)
)

procedure( boomflow_QTE_ClearArtworkDir()
	errset(axlSetVariable("ads_sdart" "") nil)
	errset(axlUnsetVariable("ads_sdart") nil)
	t
)

procedure( boomflow_QTE_WriteOutputDirReplay(port outDir)
	fprintf(port "setwindow pcb\n")
	fprintf(port "generaledit\n")
	fprintf(port "enved\n")
	fprintf(port "setwindow form.prfedit\n")
	fprintf(port "FORM prfedit ads_sdart %s\n" outDir)
	fprintf(port "FORM prfedit done \n")
	t
)

procedure( boomflow_QTE_UserEnvPath()
let((ep firstDir candidate homeDir)
	candidate = ""
	ep = car(errset(axlGetVariable("envpath") nil))
	when(stringp(ep) && ep != ""
		firstDir = car(parseString(ep " \t"))
		when(stringp(firstDir) && firstDir != ""
			firstDir = boomflow_QTE_StripTrailingSlash(firstDir)
			when(isFile(strcat(firstDir "/env"))
				candidate = strcat(firstDir "/env")
			)
		)
	)
	when(candidate == ""
		homeDir = car(errset(getShellEnvVar("HOME") nil))
		when(stringp(homeDir) && homeDir != ""
			homeDir = boomflow_QTE_StripTrailingSlash(homeDir)
			when(isFile(strcat(homeDir "/pcbenv/env"))
				candidate = strcat(homeDir "/pcbenv/env")
			)
		)
	)
	candidate
)
)

procedure( boomflow_QTE_CopyTextFile(src dst)
let((inP outP line)
	when(isFile(src)
		inP = car(errset(infile(src) nil))
		when(inP
			outP = car(errset(outfile(dst) nil))
			when(outP
				while(gets(line inP)
					fprintf(outP "%s" line)
				)
				close(outP)
			)
			close(inP)
		)
	)
	t
)
)

procedure( boomflow_QTE_CleanTempParams(dirPath)
let((norm)
	norm = boomflow_QTE_StripTrailingSlash(dirPath)
	foreach(fn '("art_param.txt" "nc_param.txt" "nc_tools_auto.txt")
		when(isFile(strcat(norm "/" fn))
			errset(deleteFile(strcat(norm "/" fn)) nil)
		)
	)
	boomflow_QTE_DeleteOutputs(norm list(",[0-9]+$"))
	t
)
)

procedure( boomflow_QTE_RunBatch(prog cmdString logfile)
let((ret rc)
	; Always pass ?noLogview t ?silent t so Allegro never blocks the pipeline
	; with a modal ViewLog / "log does not exist" dialog.
	; Return code semantics in Allegro: t = exit 0 (clean), 1 = completed with
	; warnings (outputs still created; warnings are parsed by Rust from log files),
	; 0 / nil / >=2 = error.
	ret = errset(axlRunBatchDBProgram(prog cmdString ?noUnload t ?noLogview t ?silent t) t)
	if(ret then
		rc = car(ret)
		if(rc == t || rc == 1 then
			t
		else
			axlUIWPrint(nil sprintf(nil "------------batch %s returned %L (failed)------------" prog rc))
			nil
		)
	else
		axlUIWPrint(nil sprintf(nil "------------batch %s raised an error------------" prog))
		nil
	)
)
)

procedure( boomflow_QTE_MoveOutputs(srcDir destDir patterns)
let((srcNorm dstNorm src dst)
	srcNorm = boomflow_QTE_StripTrailingSlash(srcDir)
	dstNorm = boomflow_QTE_StripTrailingSlash(destDir)
	when(isDir(srcNorm) && isDir(dstNorm) && lowerCase(srcNorm) != lowerCase(dstNorm)
		foreach(pat patterns
			foreach(fname setof(x or(getDirFiles(srcNorm) nil) rexMatchp(pat x))
				src = strcat(srcNorm "/" fname)
				dst = strcat(dstNorm "/" fname)
				when(isFile(src)
					when(isFile(dst) errset(deleteFile(dst) nil))
					errset(renameFile(src dst) nil)
				)
			)
		)
	)
	t
)
)

procedure( boomflow_QTE_DeleteOutputs(dir patterns)
let((norm path)
	norm = boomflow_QTE_StripTrailingSlash(dir)
	when(isDir(norm)
		foreach(pat patterns
			foreach(fname setof(x or(getDirFiles(norm) nil) rexMatchp(pat x))
				path = strcat(norm "/" fname)
				when(isFile(path) && isWritable(path)
					errset(deleteFile(path) nil)
				)
			)
		)
	)
	t
)
)

procedure( boomflow_QTE_ClearLogFile()
let((logDir path)
	logDir = strcat(boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir()) "/LogFile")
	boomflow_QTE_EnsureDir(logDir)
	when(isDir(logDir)
		foreach(fname or(getDirFiles(logDir) nil)
			unless(fname == "." || fname == ".."
				path = strcat(logDir "/" fname)
				when(isFile(path) && isWritable(path)
					errset(deleteFile(path) nil)
				)
			)
		)
	)
	logDir
)
)

procedure( boomflow_QTE_FilmBySuffix(suffix)
let((members found pattern)
	members = car(errset(axlGetParam("artwork")->groupMembers nil))
	found = nil
	foreach(film or(members nil)
		when(upperCase(film) == upperCase(suffix)
			found = film
		)
	)
	unless(found
		pattern = strcat("^[0-9][0-9]_" suffix "$")
		foreach(film or(members nil)
			when(!found && rexMatchp(pattern film)
				found = film
			)
		)
	)
	found
)
)

procedure( boomflow_QTE_WriteSentinel(sentinelPath statusText)
let((norm port)
	norm = axlOSSlash(sentinelPath)
	port = car(errset(outfile(norm) nil))
	when(port
		fprintf(port "%s\n" if(stringp(statusText) then statusText else "OK"))
		close(port)
	)
	t
)
)

; =============================================================================
; art_param.txt & nc_param.txt Generators (RS-274X & Enhanced Excellon)
; =============================================================================

procedure( boomflow_QTE_WriteArtParam(workDir gerberUnits intPlaces decPlaces)
let((norm path port unitsOut iPl dPl targetInt capInt safeInt scaleDec filmLimit)
	norm = boomflow_QTE_StripTrailingSlash(workDir)
	path = strcat(norm "/art_param.txt")
	; Allegro art_param.txt expects "INCHES" or "MM" (NOT "MILLIMETERS")!
	unitsOut = if(upperCase(gerberUnits) == "INCHES" then "INCHES" else "MM")
	iPl = boomflow_QTE_ToInt(intPlaces 4)
	dPl = boomflow_QTE_ToInt(decPlaces 4)
	when(iPl < 2 iPl = 2)
	when(dPl < 2 dPl = 2)
	; Compute generous FILM-SIZE (~2000mm x 2000mm or ~80in x 80in) in 10^(-decPlaces) units,
	; clamped to both format integer width and 32-bit SKILL fixnum safety.
	targetInt = if(unitsOut == "INCHES" then 80 else 2000)
	capInt = if(iPl <= 2 then 90 else if(iPl == 3 then 900 else 9000))
	safeInt = if(targetInt < capInt then targetInt else capInt)
	scaleDec = fix(expt(10 if(dPl > 5 then 5 else dPl)))
	filmLimit = safeInt * scaleDec
	port = car(errset(outfile(path) nil))
	when(port
		fprintf(port "DEVICE-TYPE           GERBER_RS274X\n")
		fprintf(port "OUTPUT-UNITS          %s\n" unitsOut)
		fprintf(port "FILM-SIZE             %d %d\n" filmLimit filmLimit)
		fprintf(port "FORMAT                %d.%d\n" iPl dPl)
		fprintf(port "ABORT-ON-ERROR        NO\n")
		fprintf(port "SCALE                 1\n")
		fprintf(port "OUTPUT-TYPE           POSITIVE\n")
		fprintf(port "SUPPRESS-LEAD-ZEROES  YES\n")
		fprintf(port "SUPPRESS-TRAIL-ZEROES NO\n")
		fprintf(port "SUPPRESS-EQUAL        YES\n")
		fprintf(port "UNDEF-APT-CONT        NO\n")
		close(port)
	)
	path
)
)

procedure( boomflow_QTE_WriteNcParam(workDir gerberUnits intPlaces decPlaces separatePthNpth)
let((norm path port unitsOut sepStr)
	norm = boomflow_QTE_StripTrailingSlash(workDir)
	path = strcat(norm "/nc_param.txt")
	unitsOut = if(upperCase(gerberUnits) == "INCHES" then "ENGLISH" else "METRIC")
	sepStr = if(separatePthNpth then "YES" else "NO")
	port = car(errset(outfile(path) nil))
	when(port
		fprintf(port "INTEGER-PLACES         %d\n" intPlaces)
		fprintf(port "DECIMAL-PLACES         %d\n" decPlaces)
		fprintf(port "X-OFFSET               0.000000\n")
		fprintf(port "Y-OFFSET               0.000000\n")
		fprintf(port "FEEDRATE               1\n")
		fprintf(port "COORDINATES            ABSOLUTE\n")
		fprintf(port "OUTPUT-UNITS           %s\n" unitsOut)
		fprintf(port "TOOL-ORDER             INCREASING\n")
		fprintf(port "REPEAT-CODES           YES\n")
		fprintf(port "SUPPRESS-LEAD-ZEROES   NO\n")
		fprintf(port "SUPPRESS-TRAIL-ZEROES  NO\n")
		fprintf(port "SUPPRESS-EQUAL         NO\n")
		fprintf(port "TOOL-SELECT            YES\n")
		fprintf(port "OPTIMIZE_DRILLING      YES\n")
		fprintf(port "ENHANCED_EXCELLON      YES\n")
		fprintf(port "TAPE-FILE              \n")
		fprintf(port "HEADER                 none\n")
		fprintf(port "LEADER                 12\n")
		fprintf(port "CODE                   ASCII\n")
		fprintf(port "SEPARATE               %s\n" sepStr)
		fprintf(port "SEPARATE-ROUTING       NO\n")
		fprintf(port "DRILLING               LAYER-PAIR\n")
		fprintf(port "BACKDRILL              NO\n")
		fprintf(port "CAVITY                 NO\n")
		fprintf(port "COUNTER                NO\n")
		fprintf(port "TOLERANCE_DRILL        YES\n")
		fprintf(port "TOLERANCE_TRAVEL       YES\n")
		fprintf(port "TOOL_SIZE              YES\n")
		fprintf(port "ROTATION               YES\n")
		fprintf(port "NON_STANDARD           YES\n")
		fprintf(port "TOTAL_DRILL            YES\n")
		fprintf(port "SEPARATE_SLOT          NO\n")
		fprintf(port "SUPPRESS_TOLERANCE     YES\n")
		fprintf(port "SUPPRESS_TOOLSIZE      YES\n")
		fprintf(port "SUPPRESS_ROTATION      YES\n")
		close(port)
	)
	path
)
)

procedure( boomflow_QTE_ReadArtParamInfo(workDir)
let((path port line devType fmt tokens)
	devType = "UNKNOWN"
	fmt = ""
	path = strcat(boomflow_QTE_StripTrailingSlash(workDir) "/art_param.txt")
	when(isFile(path)
		port = car(errset(infile(path) nil))
		when(port
			while(gets(line port)
				tokens = parseString(line " \t\r\n")
				when(length(tokens) >= 2
					when(upperCase(car(tokens)) == "DEVICE-TYPE"
						devType = cadr(tokens)
					)
					when(upperCase(car(tokens)) == "FORMAT"
						fmt = cadr(tokens)
					)
				)
			)
			close(port)
		)
	)
	list(devType fmt)
)
)

; =============================================================================
; Context & Pre-flight DFM Inspection (Read-Only, Non-Destructive)
; =============================================================================

procedure( boomflow_QTE_CountSubclassObjs(layerStr)
let((shapes cnt vis objs)
	cnt = 0
	when(boomflow_QTE_LayerExists(layerStr)
		shapes = car(errset(axlDBGetShapes(layerStr) nil))
		cnt = length(or(shapes nil))
		when(cnt == 0
			vis = car(errset(axlVisibleGet() nil))
			errset(progn(
				axlVisibleDesign(nil)
				axlVisibleLayer(layerStr t)
				axlClearSelSet()
				axlSetFindFilter(?enabled '("NOALL" "LINES" "SHAPES" "TEXT" "FIGURES") ?onButtons '("ALLTYPES"))
				objs = axlGetSelSet(axlAddSelectAll())
				axlClearSelSet()
				cnt = length(or(objs nil))
			) nil)
			when(vis
				errset(axlVisibleSet(vis) nil)
				errset(axlVisibleUpdate(nil) nil)
			)
		)
	)
	cnt
)
)

procedure( boomflow_QTE_GetBoardExtents(dsn outlineClass)
let((shapes ext primary secondary)
	ext = nil
	primary = strcat("BOARD GEOMETRY/" outlineClass)
	secondary = if(outlineClass == "DESIGN_OUTLINE" then "BOARD GEOMETRY/OUTLINE" else "BOARD GEOMETRY/DESIGN_OUTLINE")
	when(outlineClass == "DESIGN_OUTLINE" && dsn->designOutline
		ext = car(errset(dsn->designOutline->bBox nil))
	)
	unless(ext
		shapes = car(errset(axlDBGetShapes(primary) nil))
		when(shapes
			ext = car(errset(axlDBGetExtents(shapes nil) nil))
		)
	)
	unless(ext
		shapes = car(errset(axlDBGetShapes(secondary) nil))
		when(shapes
			ext = car(errset(axlDBGetExtents(shapes nil) nil))
		)
	)
	unless(ext
		ext = car(errset(axlExtentDB() nil))
	)
	unless(ext
		ext = car(errset(dsn->bBox nil))
	)
	ext
)
)

procedure( boomflow_QTE_SelectAllVias()
let((savedVis savedEn savedOn vias)
	vias = nil
	savedVis = car(errset(axlVisibleGet() nil))
	savedEn = car(errset(axlGetFindFilter(nil) nil))
	savedOn = car(errset(axlGetFindFilter(t) nil))
	errset(
		progn(
			axlClearSelSet()
			axlVisibleDesign(t)
			axlSetFindFilter(?enabled '("NOALL" "VIAS") ?onButtons '("NOALL" "VIAS"))
			axlAddSelectAll()
			vias = axlGetSelSet()
		)
		nil
	)
	errset(axlClearSelSet() nil)
	when(savedVis
		errset(axlVisibleSet(savedVis) nil)
		errset(axlVisibleUpdate(nil) nil)
	)
	when(listp(savedEn)
		errset(
			axlSetFindFilter(
				?enabled cons("NOALL" savedEn)
				?onButtons cons("NOALL" if(listp(savedOn) then savedOn else nil))
			)
			nil
		)
	)
	vias
)
)

procedure( boomflow_QTE_GetContext()
prog((dsn verStr designPath designDir designName workDir unitsPair designUnits accuracy scale
      outlineShapes designOutlineShapes cutoutShapes outlineCnt designOutlineCnt cutoutCnt recommended
      extents boardW boardH isDirty dirtyRes
      etchSubs xs stackupParts copperParts idx copperTypeMap totalThickMm
      row rName rKind rMat rThickMm rNeg
      artParam filmNames filmParts fParam fNeg fLayers
      hasAsmTop hasAsmBot hasRefAsmTop hasRefAsmBot hasRefSilkTop hasRefSilkBot
      hasViaSmTop hasViaSmBot hasBoardPasteTop hasBoardPasteBot hasPlaceTop hasPlaceBot hasNcRoute hasDrillLeg
      firstEtch lastEtch seenObjs platedCnt nonPlatedCnt slotCnt bbViaCnt holeTbl holeParts
      allSyms allNets holeInfo hDia hPlated hType hKey curEntry
      drcCnt outOfDateCnt unroutedCnt unplacedCnt compCnt smdCnt thCnt
      seenDynShapes bndShapes etchShapes rCountRes
      artInfo artDevType artFmt)

	dsn = car(errset(axlDBGetDesign() nil))
	unless(dsn
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	verStr = sprintf(nil "%.1f" boomflow_QTE_ToFloat(car(errset(axlVersion('version) nil)) 17.4))
	designPath = boomflow_QTE_DesignPath()
	unless(designPath
		return(boomflow_QTE_JsonErr("Unable to resolve current design path."))
	)
	designDir = boomflow_QTE_DirOf(designPath)
	designName = boomflow_QTE_BaseName(designPath)
	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())

	unitsPair = car(errset(axlDBGetDesignUnits() nil))
	designUnits = or(car(unitsPair) "mils")
	accuracy = boomflow_QTE_ToInt(car(errset(axlGetParam("paramDesign")->accuracy nil)) 2)
	scale = boomflow_QTE_ToMmScale()

	; Dirty flag
	isDirty = nil
	dirtyRes = errset(axlDBIsDesignModified() nil)
	if(dirtyRes then
		isDirty = if(car(dirtyRes) then t else nil)
	else
		isDirty = if(car(errset(dsn->modified nil)) then t else nil)
	)

	; Outline detection
	outlineShapes = car(errset(axlDBGetShapes("BOARD GEOMETRY/OUTLINE") nil))
	designOutlineShapes = car(errset(axlDBGetShapes("BOARD GEOMETRY/DESIGN_OUTLINE") nil))
	cutoutShapes = car(errset(axlDBGetShapes("BOARD GEOMETRY/CUTOUT") nil))
	outlineCnt = length(or(outlineShapes nil))
	designOutlineCnt = length(or(designOutlineShapes nil))
	when(designOutlineCnt == 0 && car(errset(dsn->designOutline nil))
		designOutlineCnt = 1
	)
	cutoutCnt = length(or(cutoutShapes nil))
	; Line-based outline fallback (common in Allegro 16.6)
	when(outlineCnt == 0 && designOutlineCnt == 0
		designOutlineCnt = boomflow_QTE_CountSubclassObjs("BOARD GEOMETRY/DESIGN_OUTLINE")
		outlineCnt = boomflow_QTE_CountSubclassObjs("BOARD GEOMETRY/OUTLINE")
	)
	recommended = if(designOutlineCnt > 0 then "DESIGN_OUTLINE" else "OUTLINE")

	; Board extents in mm
	extents = boomflow_QTE_GetBoardExtents(dsn recommended)
	if(extents && listp(car(extents)) && listp(cadr(extents)) then
		boardW = abs(float(caadr(extents)) - float(caar(extents))) * scale
		boardH = abs(float(cadadr(extents)) - float(cadar(extents))) * scale
	else
		boardW = 0.0
		boardH = 0.0
	)

	; Stackup & Copper Layers
	xs = car(errset(axlGetXSection() nil))
	copperTypeMap = makeTable("qteCopperType" nil)
	stackupParts = '()
	totalThickMm = 0.0
	foreach(row or(xs nil)
		when(listp(row)
			rName = or(car(row) "")
			rKind = upperCase(or(cadr(row) ""))
			rMat = or(caddr(row) "")
			rThickMm = boomflow_QTE_ParseThicknessMm(cadddr(row))
			when(rThickMm > 0.0 && rKind != "SURFACE"
				totalThickMm = totalThickMm + rThickMm
			)
			rNeg = nil
			when(rKind == "CONDUCTOR" || rKind == "PLANE"
				copperTypeMap[upperCase(rName)] = rKind
				rNeg = (car(errset(axlIsLayerNegative(rName) nil)) == t)
			)
			stackupParts = append1(stackupParts
				strcat("{"
					"\"name\":" boomflow_QTE_JsonStr(rName) ","
					"\"layerType\":" boomflow_QTE_JsonStr(rKind) ","
					"\"material\":" boomflow_QTE_JsonStr(rMat) ","
					"\"thicknessMm\":" boomflow_QTE_JsonNum(rThickMm) ","
					"\"isNegative\":" boomflow_QTE_JsonBool(rNeg)
				"}")
			)
		)
	)

	etchSubs = car(errset(axlSubclasses("ETCH") nil))
	copperParts = '()
	idx = 1
	firstEtch = nil
	lastEtch = nil
	foreach(sub or(etchSubs nil)
		unless(firstEtch firstEtch = upperCase(sub))
		lastEtch = upperCase(sub)
		rNeg = (car(errset(axlIsLayerNegative(sub) nil)) == t)
		rKind = or(copperTypeMap[upperCase(sub)] if(rNeg then "PLANE" else "CONDUCTOR"))
		copperParts = append1(copperParts
			strcat("{"
				"\"index\":" boomflow_QTE_JsonInt(idx) ","
				"\"name\":" boomflow_QTE_JsonStr(sub) ","
				"\"isNegative\":" boomflow_QTE_JsonBool(rNeg) ","
				"\"subclassType\":" boomflow_QTE_JsonStr(rKind)
			"}")
		)
		idx++
	)

	; Existing artwork films
	artParam = car(errset(axlGetParam("artwork") nil))
	filmNames = or(when(artParam artParam->groupMembers) nil)
	filmParts = '()
	foreach(fname filmNames
		fParam = car(errset(axlGetParam(strcat("artwork:" fname)) nil))
		fLayers = or(when(fParam fParam->groupMembers) nil)
		fNeg = nil
		when(fParam
			when(upperCase(sprintf(nil "%s" or(fParam->filmType ""))) == "NEGATIVE" || fParam->plotMode == 0
				fNeg = t
			)
		)
		filmParts = append1(filmParts
			strcat("{"
				"\"name\":" boomflow_QTE_JsonStr(fname) ","
				"\"isNegative\":" boomflow_QTE_JsonBool(fNeg) ","
				"\"layerCount\":" boomflow_QTE_JsonInt(length(fLayers)) ","
				"\"layers\":" boomflow_QTE_JsonStrList(fLayers)
			"}")
		)
	)

	; Auxiliary subclasses presence
	hasAsmTop = boomflow_QTE_LayerExists("PACKAGE GEOMETRY/ASSEMBLY_TOP")
	hasAsmBot = boomflow_QTE_LayerExists("PACKAGE GEOMETRY/ASSEMBLY_BOTTOM")
	hasRefAsmTop = boomflow_QTE_LayerExists("REF DES/ASSEMBLY_TOP")
	hasRefAsmBot = boomflow_QTE_LayerExists("REF DES/ASSEMBLY_BOTTOM")
	hasRefSilkTop = boomflow_QTE_LayerExists("REF DES/SILKSCREEN_TOP")
	hasRefSilkBot = boomflow_QTE_LayerExists("REF DES/SILKSCREEN_BOTTOM")
	hasViaSmTop = boomflow_QTE_LayerExists("VIA CLASS/SOLDERMASK_TOP")
	hasViaSmBot = boomflow_QTE_LayerExists("VIA CLASS/SOLDERMASK_BOTTOM")
	hasBoardPasteTop = boomflow_QTE_LayerExists("BOARD GEOMETRY/PASTEMASK_TOP")
	hasBoardPasteBot = boomflow_QTE_LayerExists("BOARD GEOMETRY/PASTEMASK_BOTTOM")
	hasPlaceTop = boomflow_QTE_LayerExists("PACKAGE GEOMETRY/PLACE_BOUND_TOP")
	hasPlaceBot = boomflow_QTE_LayerExists("PACKAGE GEOMETRY/PLACE_BOUND_BOTTOM")
	hasNcRoute = boomflow_QTE_LayerExists("BOARD GEOMETRY/NCROUTE_PATH")
	hasDrillLeg = nil
	foreach(msc or(car(errset(axlSubclasses("MANUFACTURING") nil)) nil)
		when(!hasDrillLeg && rexMatchp("^NCLEGEND" msc)
			when(car(errset(axlDBGetShapes(strcat("MANUFACTURING/" msc)) nil))
				hasDrillLeg = t
			)
		)
	)

	; Drill statistics (non-destructive scan of placed symbol pins & net vias)
	seenObjs = makeTable("qteDrillSeen" nil)
	holeTbl = makeTable("qteHoleGrp" nil)
	platedCnt = 0
	nonPlatedCnt = 0
	slotCnt = 0
	bbViaCnt = 0

	allSyms = or(car(errset(dsn->symbols nil)) nil)
	foreach(sym allSyms
		foreach(pin or(car(errset(sym->pins nil)) nil)
			when(pin && !seenObjs[pin] && car(errset(pin->isThrough nil))
				seenObjs[pin] = t
				holeInfo = boomflow_QTE_InspectHoleObj(pin nil firstEtch lastEtch scale)
				when(holeInfo
					hDia = car(holeInfo)
					hPlated = cadr(holeInfo)
					hType = caddr(holeInfo)
					if(hPlated then platedCnt++ else nonPlatedCnt++)
					when(hType != "CIRCLE" slotCnt++)
					hKey = sprintf(nil "%.2f|%s|%s" hDia if(hPlated "P" "N") hType)
					curEntry = holeTbl[hKey]
					if(curEntry then
						holeTbl[hKey] = list(hDia hPlated hType (cadddr(curEntry) + 1))
					else
						holeTbl[hKey] = list(hDia hPlated hType 1)
					)
				)
			)
		)
	)

	allNets = or(car(errset(dsn->nets nil)) nil)
	foreach(net allNets
		foreach(br or(car(errset(net->branches nil)) nil)
			foreach(ch or(car(errset(br->children nil)) nil)
				when(ch && !seenObjs[ch] && car(errset(ch->objType nil)) == "via"
					seenObjs[ch] = t
					holeInfo = boomflow_QTE_InspectHoleObj(ch t firstEtch lastEtch scale)
					when(holeInfo
						hDia = car(holeInfo)
						hPlated = cadr(holeInfo)
						hType = caddr(holeInfo)
						if(hPlated then platedCnt++ else nonPlatedCnt++)
						when(hType != "CIRCLE" slotCnt++)
						when(nth(3 holeInfo) bbViaCnt++)
						hKey = sprintf(nil "%.2f|%s|%s" hDia if(hPlated "P" "N") hType)
						curEntry = holeTbl[hKey]
						if(curEntry then
							holeTbl[hKey] = list(hDia hPlated hType (cadddr(curEntry) + 1))
						else
							holeTbl[hKey] = list(hDia hPlated hType 1)
						)
					)
				)
			)
		)
	)

	; Also scan all vias via visibility-saved selection so unassigned / dummy-net vias
	; (orphan branch vias excluded from dsn->nets, e.g. GND stitching or mechanical vias)
	; are counted consistently with nctape / ncdrill.log.
	foreach(ch or(boomflow_QTE_SelectAllVias() nil)
		when(ch && !seenObjs[ch] && car(errset(ch->objType nil)) == "via"
			seenObjs[ch] = t
			holeInfo = boomflow_QTE_InspectHoleObj(ch t firstEtch lastEtch scale)
			when(holeInfo
				hDia = car(holeInfo)
				hPlated = cadr(holeInfo)
				hType = caddr(holeInfo)
				if(hPlated then platedCnt++ else nonPlatedCnt++)
				when(hType != "CIRCLE" slotCnt++)
				when(nth(3 holeInfo) bbViaCnt++)
				hKey = sprintf(nil "%.2f|%s|%s" hDia if(hPlated "P" "N") hType)
				curEntry = holeTbl[hKey]
				if(curEntry then
					holeTbl[hKey] = list(hDia hPlated hType (cadddr(curEntry) + 1))
				else
					holeTbl[hKey] = list(hDia hPlated hType 1)
				)
			)
		)
	)

	; Sort hole groups by diameter ascending, cap at 50
	let((entries sortedEntries lim cntItem)
		entries = '()
		foreach(k holeTbl
			entries = append1(entries holeTbl[k])
		)
		sortedEntries = sort(entries lambda((a b) car(a) < car(b)))
		holeParts = '()
		lim = 0
		foreach(e sortedEntries
			when(lim < 50
				lim++
				holeParts = append1(holeParts
					strcat("{"
						"\"diameterMm\":" boomflow_QTE_JsonNum(car(e)) ","
						"\"plated\":" boomflow_QTE_JsonBool(cadr(e)) ","
						"\"holeType\":" boomflow_QTE_JsonStr(caddr(e)) ","
						"\"count\":" boomflow_QTE_JsonInt(cadddr(e))
					"}")
				)
			)
		)
	)

	; Pre-flight DFM checks
	drcCnt = length(or(car(errset(dsn->drcs nil)) nil))

	outOfDateCnt = 0
	seenDynShapes = makeTable("qteDynShape" nil)
	foreach(sub or(etchSubs nil)
		bndShapes = or(car(errset(axlDBGetShapes(strcat("BOUNDARY/" sub)) nil)) nil)
		foreach(sh bndShapes
			when(sh && !seenDynShapes[sh]
				seenDynShapes[sh] = t
				when(boomflow_QTE_IsShapeOutOfDate(sh)
					outOfDateCnt++
				)
			)
		)
		etchShapes = or(car(errset(axlDBGetShapes(strcat("ETCH/" sub)) nil)) nil)
		foreach(sh etchShapes
			when(sh && !seenDynShapes[sh]
				seenDynShapes[sh] = t
				when(boomflow_QTE_IsShapeOutOfDate(sh)
					outOfDateCnt++
				)
			)
		)
	)

	unroutedCnt = 0
	rCountRes = errset(length(dsn->ratsnest) nil)
	if(rCountRes && numberp(car(rCountRes)) then
		unroutedCnt = fix(car(rCountRes))
	else
		foreach(net allNets
			when(net
				rCountRes = errset(length(net->ratsnest) nil)
				when(rCountRes && numberp(car(rCountRes))
					unroutedCnt = unroutedCnt + fix(car(rCountRes))
				)
			)
		)
	)

	compCnt = 0
	unplacedCnt = 0
	smdCnt = 0
	thCnt = 0
	foreach(comp or(car(errset(dsn->components nil)) nil)
		when(comp
			if(car(errset(comp->symbol nil)) then
				compCnt++
				if(boomflow_QTE_CompHasThroughPin(comp) then
					thCnt++
				else
					smdCnt++
				)
			else
				unplacedCnt++
			)
		)
	)

	artInfo = boomflow_QTE_ReadArtParamInfo(workDir)
	artDevType = car(artInfo)
	artFmt = cadr(artInfo)

	return(strcat(
		"{"
		"\"ok\":true,"
		"\"allegroVersion\":" boomflow_QTE_JsonStr(verStr) ","
		"\"designName\":" boomflow_QTE_JsonStr(designName) ","
		"\"designPath\":" boomflow_QTE_JsonStr(designPath) ","
		"\"designDir\":" boomflow_QTE_JsonStr(designDir) ","
		"\"workDir\":" boomflow_QTE_JsonStr(workDir) ","
		"\"pcbEnvPath\":" boomflow_QTE_JsonStr(boomflow_QTE_UserEnvPath()) ","
		"\"defaultOutputDir\":" boomflow_QTE_JsonStr(strcat(boomflow_QTE_StripTrailingSlash(designDir) "/Output")) ","
		"\"designUnits\":" boomflow_QTE_JsonStr(designUnits) ","
		"\"accuracy\":" boomflow_QTE_JsonInt(accuracy) ","
		"\"boardWidthMm\":" boomflow_QTE_JsonNum(boardW) ","
		"\"boardHeightMm\":" boomflow_QTE_JsonNum(boardH) ","
		"\"boardThicknessMm\":" boomflow_QTE_JsonNum(totalThickMm) ","
		"\"isDirty\":" boomflow_QTE_JsonBool(isDirty) ","
		"\"outlineDetection\":{"
			"\"hasOutline\":" boomflow_QTE_JsonBool(outlineCnt > 0) ","
			"\"outlineCount\":" boomflow_QTE_JsonInt(outlineCnt) ","
			"\"hasDesignOutline\":" boomflow_QTE_JsonBool(designOutlineCnt > 0) ","
			"\"designOutlineCount\":" boomflow_QTE_JsonInt(designOutlineCnt) ","
			"\"hasCutout\":" boomflow_QTE_JsonBool(cutoutCnt > 0) ","
			"\"cutoutCount\":" boomflow_QTE_JsonInt(cutoutCnt) ","
			"\"recommended\":" boomflow_QTE_JsonStr(recommended)
		"},"
		"\"copperLayers\":[" buildString(copperParts ",") "],"
		"\"stackup\":[" buildString(stackupParts ",") "],"
		"\"existingFilms\":[" buildString(filmParts ",") "],"
		"\"subclasses\":{"
			"\"hasAssemblyTop\":" boomflow_QTE_JsonBool(hasAsmTop) ","
			"\"hasAssemblyBottom\":" boomflow_QTE_JsonBool(hasAsmBot) ","
			"\"hasRefDesAssemblyTop\":" boomflow_QTE_JsonBool(hasRefAsmTop) ","
			"\"hasRefDesAssemblyBottom\":" boomflow_QTE_JsonBool(hasRefAsmBot) ","
			"\"hasRefDesSilkTop\":" boomflow_QTE_JsonBool(hasRefSilkTop) ","
			"\"hasRefDesSilkBottom\":" boomflow_QTE_JsonBool(hasRefSilkBot) ","
			"\"hasViaSoldermaskTop\":" boomflow_QTE_JsonBool(hasViaSmTop) ","
			"\"hasViaSoldermaskBottom\":" boomflow_QTE_JsonBool(hasViaSmBot) ","
			"\"hasBoardPasteTop\":" boomflow_QTE_JsonBool(hasBoardPasteTop) ","
			"\"hasBoardPasteBottom\":" boomflow_QTE_JsonBool(hasBoardPasteBot) ","
			"\"hasPlaceBoundTop\":" boomflow_QTE_JsonBool(hasPlaceTop) ","
			"\"hasPlaceBoundBottom\":" boomflow_QTE_JsonBool(hasPlaceBot) ","
			"\"hasNcRoutePath\":" boomflow_QTE_JsonBool(hasNcRoute) ","
			"\"hasDrillLegend\":" boomflow_QTE_JsonBool(hasDrillLeg)
		"},"
		"\"drillStats\":{"
			"\"platedCount\":" boomflow_QTE_JsonInt(platedCnt) ","
			"\"nonPlatedCount\":" boomflow_QTE_JsonInt(nonPlatedCnt) ","
			"\"slotCount\":" boomflow_QTE_JsonInt(slotCnt) ","
			"\"blindBuriedViaCount\":" boomflow_QTE_JsonInt(bbViaCnt) ","
			"\"uniqueHoleSizes\":" boomflow_QTE_JsonInt(length(holeTbl)) ","
			"\"holeGroups\":[" buildString(holeParts ",") "]"
		"},"
		"\"preflight\":{"
			"\"drcCount\":" boomflow_QTE_JsonInt(drcCnt) ","
			"\"outOfDateShapes\":" boomflow_QTE_JsonInt(outOfDateCnt) ","
			"\"unroutedConnections\":" boomflow_QTE_JsonInt(unroutedCnt) ","
			"\"unplacedComponents\":" boomflow_QTE_JsonInt(unplacedCnt) ","
			"\"componentCount\":" boomflow_QTE_JsonInt(compCnt) ","
			"\"smdComponentCount\":" boomflow_QTE_JsonInt(smdCnt) ","
			"\"thComponentCount\":" boomflow_QTE_JsonInt(thCnt) ","
			"\"hasOutline\":" boomflow_QTE_JsonBool((outlineCnt > 0) || (designOutlineCnt > 0)) ","
			"\"isDirty\":" boomflow_QTE_JsonBool(isDirty) ","
			"\"artworkDeviceType\":" boomflow_QTE_JsonStr(artDevType) ","
			"\"artworkFormat\":" boomflow_QTE_JsonStr(artFmt)
		"}"
		"}"
	))
)
)

procedure( boomflow_QTE_InspectHoleObj(obj isVia firstEtch lastEtch scale)
let((ps ht dia w h plated hType se sL eL isBB)
	ps = car(errset(obj->definition nil))
	if(!ps then
		nil
	else
		ht = upperCase(sprintf(nil "%s" or(car(errset(ps->holeType nil)) "")))
		if(ht == "" || ht == "NONE" then
			nil
		else
			dia = boomflow_QTE_ToFloat(car(errset(ps->drillDiameter nil)) 0.0) * scale
			w = boomflow_QTE_ToFloat(car(errset(ps->drillSizeWidth nil)) 0.0) * scale
			h = boomflow_QTE_ToFloat(car(errset(ps->drillSizeHeight nil)) 0.0) * scale
			cond(
				(ht == "OVAL_SLOT"
					hType = "OVAL_SLOT"
					dia = max(w h)
				)
				(ht == "RECTANGLE_SLOT"
					hType = "RECT_SLOT"
					dia = max(w h)
				)
				(t
					hType = "CIRCLE"
					when(dia <= 0.0 dia = max(w h))
				)
			)
			if(dia <= 0.001 then
				nil
			else
				plated = t
				let((plStr)
					plStr = upperCase(sprintf(nil "%s" or(car(errset(ps->plating nil)) "")))
					when(plStr == "NON_PLATED" || plStr == "NONPLATED" || plStr == "UNPLATED"
						plated = nil
					)
				)
				isBB = nil
				when(isVia && firstEtch && lastEtch
					se = car(errset(obj->startEnd nil))
					when(listp(se) && length(se) >= 2
						sL = upperCase(car(last(parseString(axlOSSlash(sprintf(nil "%s" car(se))) "/"))))
						eL = upperCase(car(last(parseString(axlOSSlash(sprintf(nil "%s" cadr(se))) "/"))))
						when((sL != firstEtch && sL != lastEtch) || (eL != firstEtch && eL != lastEtch)
							isBB = t
						)
					)
				)
				list(dia plated hType isBB)
			)
		)
	)
)
)

procedure( boomflow_QTE_IsShapeOutOfDate(sh)
let((isDyn needs fillSt)
	isDyn = car(errset(sh->isDynamic nil))
	if(!isDyn then
		nil
	else
		needs = car(errset(sh->needsUpdate nil))
		fillSt = upperCase(sprintf(nil "%s" or(car(errset(sh->fillStatus nil)) "")))
		if(needs || fillSt == "OUT_OF_DATE" || fillSt == "OUT-OF-DATE" || car(errset(sh->outOfDate nil)) then
			t
		else
			nil
		)
	)
)
)

procedure( boomflow_QTE_CompHasThroughPin(comp)
let((sym found)
	found = nil
	sym = car(errset(comp->symbol nil))
	when(sym
		foreach(pin or(car(errset(sym->pins nil)) nil)
			when(!found && car(errset(pin->isThrough nil))
				found = t
			)
		)
	)
	found
)
)

; =============================================================================
; V2 Atomic Pipeline Steps
; =============================================================================

/* Step: Force update all out-of-date dynamic copper shapes. */
procedure( boomflow_QTE_Step_UpdateShapes()
prog((res)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)
	res = errset(axlShapeDynamicUpdate(nil t) t)
	unless(res
		res = errset(axlShapeDynamicUpdate(nil nil) t)
	)
	return(strcat("{\"ok\":" boomflow_QTE_JsonBool(res != nil) "}"))
)
)

/* Step: Rebuild drill symbols & place drill legend table with sentinel completion. */
procedure( boomflow_QTE_Step_AddDrill(intPlaces decPlaces separatePthNpth scrPath sentinelPath)
prog((dsn visList ncId ext dertar dx dy verStr port scrNorm sentNorm iPl dPl sepPth)
	dsn = car(errset(axlDBGetDesign() nil))
	unless(dsn
		return(boomflow_QTE_JsonErr("No design is open."))
	)
	iPl = boomflow_QTE_ToInt(intPlaces 4)
	dPl = boomflow_QTE_ToInt(decPlaces 4)
	sepPth = boomflow_QTE_ToBool(separatePthNpth)
	scrNorm = axlOSSlash(scrPath)
	sentNorm = axlOSSlash(sentinelPath)

	; Remove any previous sentinel
	when(isFile(sentNorm) errset(deleteFile(sentNorm) nil))

	; Remove existing NCLEGEND objects cleanly
	visList = car(errset(axlVisibleGet() nil))
	errset(progn(
		axlVisibleDesign(nil)
		foreach(n0 or(axlSubclasses("MANUFACTURING") nil)
			when(rexMatchp("^NCLEGEND" n0)
				axlVisibleLayer(strcat("MANUFACTURING/" n0) t)
			)
		)
		axlSetFindFilter(
			?enabled '("NOALL" "SHAPES" "LINES" "TEXT" "FIGURES")
			?onButtons '("ALLTYPES")
		)
		axlAddSelectAll()
		ncId = axlGetSelSet()
		axlClearSelSet()
		foreach(n0 ncId
			axlDeleteObject(n0 'ripup)
		)
	) nil)
	when(visList
		errset(axlVisibleSet(visList) nil)
		errset(axlVisibleUpdate(nil) nil)
	)

	; Place drill table 20 mm to the right of board extents
	ext = boomflow_QTE_GetBoardExtents(dsn "DESIGN_OUTLINE")
	if(ext && listp(cadr(ext)) then
		dx = float(caadr(ext))
		dy = float(cadadr(ext))
	else
		dx = float(caadr(axlExtentDB()))
		dy = float(lastelem(cadr(axlExtentDB())))
	)
	dertar = boomflow_QTE_ToFloat(car(errset(axlMKSConvert(20 "mm" car(axlDBGetDesignUnits())) nil)) 20.0)
	dx = dx + dertar

	verStr = sprintf(nil "%.1f" boomflow_QTE_ToFloat(car(errset(axlVersion('version) nil)) 17.2))

	port = car(errset(outfile(scrNorm) nil))
	unless(port
		return(boomflow_QTE_JsonErr(strcat("Cannot write drill script: " scrNorm)))
	)
	fprintf(port "# Allegro script\n")
	fprintf(port "version %s\n\n" verStr)
	; Ensure confirmation popups are enabled for auto_symbols fillin yes
	fprintf(port "unset noconfirm\n")

	fprintf(port "setwindow pcb\n")
	fprintf(port "generaledit\n")
	fprintf(port "ncdrill customization \n")
	fprintf(port "setwindow form.nc_drillcustomization\n")
	fprintf(port "FORM nc_drillcustomization auto_symbols \n")
	fprintf(port "fillin yes\n")
	fprintf(port "FORM nc_drillcustomization done \n")
	fprintf(port "fillin yes\n")

	fprintf(port "setwindow pcb\n")
	fprintf(port "generaledit\n")
	fprintf(port "ncdrill legend \n")
	fprintf(port "setwindow form.nc_drilllegend\n")
	fprintf(port "FORM nc_drilllegend done \n")
	fprintf(port "setwindow pcb\n")
	fprintf(port "pick grid %f %f\n" dx dy)

	fprintf(port "setwindow pcb\n")
	fprintf(port "generaledit\n")
	fprintf(port "ncdrill param \n")
	fprintf(port "setwindow form.nc_parameters\n")
	fprintf(port "FORM nc_parameters integer_places %d\n" iPl)
	fprintf(port "FORM nc_parameters decimal_places %d\n" dPl)
	fprintf(port "FORM nc_parameters enhanced_format YES\n")
	when(sepPth
		fprintf(port "FORM nc_parameters separate_files YES\n")
	)
	fprintf(port "FORM nc_parameters Done\n")

	; Signal completion deterministically to Rust orchestrator
	fprintf(port "skill boomflow_QTE_WriteSentinel(\"%s\" \"OK\")\n" boomflow_QTE_JsonEscape(sentNorm))
	close(port)

	axlShell(sprintf(nil "replay \"%s\"" scrNorm))
	return(strcat(
		"{\"ok\":true,\"queued\":true,"
		"\"sentinel\":" boomflow_QTE_JsonStr(sentNorm) ","
		"\"scrPath\":" boomflow_QTE_JsonStr(scrNorm) "}"
	))
)
)

/* Step: Write RS-274X art_param.txt and configure Gerber films. */
procedure( boomflow_QTE_Step_SetGerber(outlineClass lineWidthMil filmMode includeRefDesInSilk includeViaSoldermask assemblySource includeOutlineInAllFilms includeBoardPaste vectorBasedPad gerberUnits intPlaces decPlaces)
prog((dsn workDir artParamPath oClass lwMil fMode incRefSilk incViaSm asmSrc incOutAll incBPaste vecPad gUnits iPl dPl
      curDesignAcc curUnwidth bgOutline optOutline filmOutline vecFlag
      n filmName layers artPlotMode createdFilms
      asmTopLayers asmBotLayers silkTopLayers silkBotLayers soldTopLayers soldBotLayers pastTopLayers pastBotLayers ncLayers)
	dsn = car(errset(axlDBGetDesign() nil))
	unless(dsn
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	workDir = boomflow_QTE_WorkDir()
	oClass = upperCase(if(stringp(outlineClass) && outlineClass != "" then outlineClass else "OUTLINE"))
	unless(member(oClass '("OUTLINE" "DESIGN_OUTLINE"))
		oClass = "OUTLINE"
	)
	lwMil = boomflow_QTE_ToFloat(lineWidthMil 6.0)
	when(lwMil <= 0.0 lwMil = 6.0)
	fMode = lowerCase(if(stringp(filmMode) then filmMode else "rebuild"))
	incRefSilk = boomflow_QTE_ToBool(includeRefDesInSilk)
	incViaSm = boomflow_QTE_ToBool(includeViaSoldermask)
	asmSrc = lowerCase(if(stringp(assemblySource) then assemblySource else "assembly"))
	incOutAll = boomflow_QTE_ToBool(includeOutlineInAllFilms)
	incBPaste = boomflow_QTE_ToBool(includeBoardPaste)
	vecPad = boomflow_QTE_ToBool(vectorBasedPad)
	gUnits = if(stringp(gerberUnits) && gerberUnits != "" then upperCase(gerberUnits) else "MILLIMETERS")
	iPl = boomflow_QTE_ToInt(intPlaces 4)
	dPl = boomflow_QTE_ToInt(decPlaces 4)

	artParamPath = boomflow_QTE_WriteArtParam(workDir gUnits iPl dPl)

	if(fMode == "keep_existing" then
		createdFilms = or(car(errset(axlGetParam("artwork")->groupMembers nil)) nil)
		return(strcat(
			"{\"ok\":true,\"mode\":\"keep_existing\","
			"\"artParamPath\":" boomflow_QTE_JsonStr(artParamPath) ","
			"\"films\":" boomflow_QTE_JsonStrList(createdFilms) "}"
		))
	)

	curDesignAcc = boomflow_QTE_ToInt(car(errset(axlGetParam("paramDesign")->accuracy nil)) 2)
	curUnwidth = fix(boomflow_QTE_ToFloat(axlMKSConvert(lwMil "mil") lwMil) * expt(10 curDesignAcc))
	vecFlag = if(vecPad then 1 else 0)
	bgOutline = strcat("BOARD GEOMETRY/" oClass)
	optOutline = list(bgOutline "BOARD GEOMETRY/CUTOUT")
	filmOutline = if(incOutAll then optOutline else nil)

	; Clear existing film records cleanly
	errset(axlDeleteObject(axlGetParam("artwork")) nil)
	createdFilms = '()

	; ALL overview helper film
	layers = boomflow_QTE_FilterExistingLayers(append(optOutline list(
		"BOARD GEOMETRY/SILKSCREEN_TOP" "BOARD GEOMETRY/SILKSCREEN_BOTTOM"
		"PACKAGE GEOMETRY/SILKSCREEN_TOP" "PACKAGE GEOMETRY/SILKSCREEN_BOTTOM"
		"PIN/TOP" "PIN/BOTTOM"
	)))
	axlfcreate("ALL" list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) layers)
	createdFilms = append1(createdFilms "ALL")

	; ADT / ADB assembly helper films (with smart Assembly->Silkscreen fallback)
	cond(
		(asmSrc == "silkscreen"
			asmTopLayers = list("PACKAGE GEOMETRY/SILKSCREEN_TOP" "REF DES/SILKSCREEN_TOP" "BOARD GEOMETRY/SILKSCREEN_TOP")
			asmBotLayers = list("PACKAGE GEOMETRY/SILKSCREEN_BOTTOM" "REF DES/SILKSCREEN_BOTTOM" "BOARD GEOMETRY/SILKSCREEN_BOTTOM")
		)
		(asmSrc == "both"
			asmTopLayers = list(
				"PACKAGE GEOMETRY/ASSEMBLY_TOP" "REF DES/ASSEMBLY_TOP" "BOARD GEOMETRY/ASSEMBLY_TOP"
				"PACKAGE GEOMETRY/SILKSCREEN_TOP" "REF DES/SILKSCREEN_TOP"
			)
			asmBotLayers = list(
				"PACKAGE GEOMETRY/ASSEMBLY_BOTTOM" "REF DES/ASSEMBLY_BOTTOM" "BOARD GEOMETRY/ASSEMBLY_BOTTOM"
				"PACKAGE GEOMETRY/SILKSCREEN_BOTTOM" "REF DES/SILKSCREEN_BOTTOM"
			)
		)
		(t
			if(boomflow_QTE_CountSubclassObjs("PACKAGE GEOMETRY/ASSEMBLY_TOP") > 0 then
				if(boomflow_QTE_CountSubclassObjs("REF DES/ASSEMBLY_TOP") > 0 then
					asmTopLayers = list("PACKAGE GEOMETRY/ASSEMBLY_TOP" "REF DES/ASSEMBLY_TOP" "BOARD GEOMETRY/ASSEMBLY_TOP")
				else
					asmTopLayers = list("PACKAGE GEOMETRY/ASSEMBLY_TOP" "REF DES/SILKSCREEN_TOP" "BOARD GEOMETRY/ASSEMBLY_TOP")
				)
			else
				asmTopLayers = list("PACKAGE GEOMETRY/SILKSCREEN_TOP" "REF DES/SILKSCREEN_TOP" "BOARD GEOMETRY/SILKSCREEN_TOP")
			)
			if(boomflow_QTE_CountSubclassObjs("PACKAGE GEOMETRY/ASSEMBLY_BOTTOM") > 0 then
				if(boomflow_QTE_CountSubclassObjs("REF DES/ASSEMBLY_BOTTOM") > 0 then
					asmBotLayers = list("PACKAGE GEOMETRY/ASSEMBLY_BOTTOM" "REF DES/ASSEMBLY_BOTTOM" "BOARD GEOMETRY/ASSEMBLY_BOTTOM")
				else
					asmBotLayers = list("PACKAGE GEOMETRY/ASSEMBLY_BOTTOM" "REF DES/SILKSCREEN_BOTTOM" "BOARD GEOMETRY/ASSEMBLY_BOTTOM")
				)
			else
				asmBotLayers = list("PACKAGE GEOMETRY/SILKSCREEN_BOTTOM" "REF DES/SILKSCREEN_BOTTOM" "BOARD GEOMETRY/SILKSCREEN_BOTTOM")
			)
		)
	)
	layers = boomflow_QTE_FilterExistingLayers(append(optOutline cons("PIN/TOP" asmTopLayers)))
	axlfcreate("ADT" list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) layers)
	createdFilms = append1(createdFilms "ADT")

	layers = boomflow_QTE_FilterExistingLayers(append(optOutline cons("PIN/BOTTOM" asmBotLayers)))
	axlfcreate("ADB" list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) layers)
	createdFilms = append1(createdFilms "ADB")

	; Numbered CAM manufacturing films
	n = 1

	; Copper layers (preserving stackup order and negative plane polarity)
	foreach(sub or(axlSubclasses("ETCH") nil)
		layers = boomflow_QTE_FilterExistingLayers(append(filmOutline list(
			strcat("ETCH/" sub)
			strcat("PIN/" sub)
			strcat("VIA CLASS/" sub)
		)))
		filmName = sprintf(nil "%02d_%s" n++ sub)
		artPlotMode = if(axlIsLayerNegative(sub) == t then 0 else 1)
		axlfcreate(filmName list(0 0 0 curUnwidth 0 artPlotMode 0 0 0 0 0 0 vecFlag) layers)
		createdFilms = append1(createdFilms filmName)
	)

	; Board outline film
	filmName = sprintf(nil "%02d_OUTLINE" n++)
	layers = boomflow_QTE_FilterExistingLayers(optOutline)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) layers)
	createdFilms = append1(createdFilms filmName)

	; NC Drill legend film
	ncLayers = '()
	foreach(msc or(axlSubclasses("MANUFACTURING") nil)
		when(rexMatchp("^NCLEGEND" msc)
			ncLayers = append1(ncLayers strcat("MANUFACTURING/" msc))
		)
	)
	ncLayers = boomflow_QTE_FilterExistingLayers(append(ncLayers append(optOutline list(
		"BOARD GEOMETRY/DIMENSION"
		"MANUFACTURING/NCDRILL_LEGEND"
		"MANUFACTURING/NCDRILL_FIGURE"
	))))
	filmName = sprintf(nil "%02d_DRILL" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) ncLayers)
	createdFilms = append1(createdFilms filmName)

	; Top & Bottom Silkscreen (with optional REF DES/SILKSCREEN_* - fixes missing refdes!)
	silkTopLayers = append(optOutline list("PACKAGE GEOMETRY/SILKSCREEN_TOP" "BOARD GEOMETRY/SILKSCREEN_TOP"))
	when(incRefSilk
		silkTopLayers = append1(silkTopLayers "REF DES/SILKSCREEN_TOP")
	)
	filmName = sprintf(nil "%02d_SILK_TOP" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) boomflow_QTE_FilterExistingLayers(silkTopLayers))
	createdFilms = append1(createdFilms filmName)

	silkBotLayers = append(optOutline list("PACKAGE GEOMETRY/SILKSCREEN_BOTTOM" "BOARD GEOMETRY/SILKSCREEN_BOTTOM"))
	when(incRefSilk
		silkBotLayers = append1(silkBotLayers "REF DES/SILKSCREEN_BOTTOM")
	)
	filmName = sprintf(nil "%02d_SILK_BOTTOM" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) boomflow_QTE_FilterExistingLayers(silkBotLayers))
	createdFilms = append1(createdFilms filmName)

	; Top & Bottom Soldermask (with optional VIA CLASS/SOLDERMASK_* for untented vias!)
	soldTopLayers = append(filmOutline list("PIN/SOLDERMASK_TOP" "PACKAGE GEOMETRY/SOLDERMASK_TOP" "BOARD GEOMETRY/SOLDERMASK_TOP"))
	when(incViaSm
		soldTopLayers = append1(soldTopLayers "VIA CLASS/SOLDERMASK_TOP")
	)
	filmName = sprintf(nil "%02d_SOLD_TOP" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) boomflow_QTE_FilterExistingLayers(soldTopLayers))
	createdFilms = append1(createdFilms filmName)

	soldBotLayers = append(filmOutline list("PIN/SOLDERMASK_BOTTOM" "PACKAGE GEOMETRY/SOLDERMASK_BOTTOM" "BOARD GEOMETRY/SOLDERMASK_BOTTOM"))
	when(incViaSm
		soldBotLayers = append1(soldBotLayers "VIA CLASS/SOLDERMASK_BOTTOM")
	)
	filmName = sprintf(nil "%02d_SOLD_BOTTOM" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) boomflow_QTE_FilterExistingLayers(soldBotLayers))
	createdFilms = append1(createdFilms filmName)

	; Top & Bottom Pastemask (with optional BOARD GEOMETRY/PASTEMASK_*)
	pastTopLayers = append(filmOutline list("PIN/PASTEMASK_TOP" "PACKAGE GEOMETRY/PASTEMASK_TOP"))
	when(incBPaste
		pastTopLayers = append1(pastTopLayers "BOARD GEOMETRY/PASTEMASK_TOP")
	)
	filmName = sprintf(nil "%02d_PAST_TOP" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) boomflow_QTE_FilterExistingLayers(pastTopLayers))
	createdFilms = append1(createdFilms filmName)

	pastBotLayers = append(filmOutline list("PIN/PASTEMASK_BOTTOM" "PACKAGE GEOMETRY/PASTEMASK_BOTTOM"))
	when(incBPaste
		pastBotLayers = append1(pastBotLayers "BOARD GEOMETRY/PASTEMASK_BOTTOM")
	)
	filmName = sprintf(nil "%02d_PAST_BOTTOM" n++)
	axlfcreate(filmName list(0 0 0 curUnwidth 0 1 0 0 0 0 0 0 vecFlag) boomflow_QTE_FilterExistingLayers(pastBotLayers))
	createdFilms = append1(createdFilms filmName)

	axlUIWPrint(nil "------------BoomFlow Gerber films configured------------")
	return(strcat(
		"{\"ok\":true,\"mode\":\"rebuild\","
		"\"artParamPath\":" boomflow_QTE_JsonStr(artParamPath) ","
		"\"films\":" boomflow_QTE_JsonStrList(createdFilms) "}"
	))
)
)

/* Step: Persist current in-memory design silently. */
procedure( boomflow_QTE_Step_SaveDesign()
prog((designPath saved)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)
	designPath = boomflow_QTE_DesignPath()
	errset(axlShell("set noconfirm") nil)
	saved = car(errset(axlSaveDesign() t))
	errset(axlShell("unset noconfirm") nil)
	if(saved then
		return(strcat("{\"ok\":true,\"designPath\":" boomflow_QTE_JsonStr(designPath) "}"))
	else
		return(boomflow_QTE_JsonErr("axlSaveDesign failed."))
	)
)
)

/* Step: Export CAM Gerber artwork, NC Drill and NC Route into absolute artDir. */
procedure( boomflow_QTE_Step_ExportGerber(artDir pcbname runDbDoctor gerberUnits intPlaces decPlaces separatePthNpth disabledFilmsCsv)
prog((artNorm workDir designPath designDir logDir gUnits iPl dPl sepPth doDbDoc
      disabledList disabledTbl members cmdString movePatterns renderedFilms
      dbDocOk artworkOk nctapeOk ncrouteRan ncrouteOk ncDrillOut ncRouteOut hasRoutePath)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	artNorm = boomflow_QTE_StripTrailingSlash(artDir)
	boomflow_QTE_EnsureDir(artNorm)
	boomflow_QTE_CleanDirFiles(artNorm)

	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())
	designPath = boomflow_QTE_DesignPath()
	designDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_DirOf(designPath))
	logDir = boomflow_QTE_ClearLogFile()

	gUnits = if(stringp(gerberUnits) && gerberUnits != "" then upperCase(gerberUnits) else "MILLIMETERS")
	iPl = boomflow_QTE_ToInt(intPlaces 4)
	dPl = boomflow_QTE_ToInt(decPlaces 4)
	sepPth = boomflow_QTE_ToBool(separatePthNpth)
	doDbDoc = boomflow_QTE_ToBool(runDbDoctor)

	disabledTbl = makeTable("qteDisabledFilms" nil)
	when(stringp(disabledFilmsCsv) && disabledFilmsCsv != ""
		disabledList = parseString(disabledFilmsCsv ",")
		foreach(df disabledList
			when(df && df != ""
				disabledTbl[upperCase(df)] = t
			)
		)
	)

	boomflow_QTE_WriteArtParam(workDir gUnits iPl dPl)
	boomflow_QTE_WriteNcParam(workDir gUnits iPl dPl sepPth)
	; Allegro 17.2+ artwork/nctape reads art_param.txt & nc_param.txt inside ads_sdart!
	boomflow_QTE_WriteArtParam(artNorm gUnits iPl dPl)
	boomflow_QTE_WriteNcParam(artNorm gUnits iPl dPl sepPth)

	errset(axlShell("set noconfirm") nil)

	dbDocOk = t
	when(doDbDoc
		unless(boomflow_QTE_RunBatch("dbdoctor" sprintf(nil "dbdoctor -drc -shapes -no_backup \"%s\"" designPath) "dbdoctor.log")
			dbDocOk = nil
		)
	)

	; Build explicit enabled CAM film list
	boomflow_QTE_SetArtworkDir(artNorm)
	boomflow_QTE_DeleteOutputs(workDir list("\\.art$"))
	members = or(car(errset(axlGetParam("artwork")->groupMembers nil)) nil)
	cmdString = "artwork"
	movePatterns = '()
	renderedFilms = '()
	foreach(film members
		unless(member(upperCase(film) '("ALL" "ADT" "ADB")) || disabledTbl[upperCase(film)]
			cmdString = sprintf(nil "%s -f %s" cmdString film)
			movePatterns = append1(movePatterns strcat("^" film "\\.art$"))
			renderedFilms = append1(renderedFilms film)
		)
	)

	artworkOk = t
	if(length(renderedFilms) > 0 then
		cmdString = sprintf(nil "%s \"%s\"" cmdString designPath)
		unless(boomflow_QTE_RunBatch("artwork" cmdString "photoplot.log")
			artworkOk = nil
		)
		boomflow_QTE_MoveOutputs(workDir artNorm movePatterns)
		boomflow_QTE_MoveOutputs(designDir artNorm movePatterns)
	else
		artworkOk = nil
	)

	; NC Drill output
	boomflow_QTE_DeleteOutputs(workDir list("\\.drl$"))
	ncDrillOut = strcat(artNorm "/" pcbname ".drl")
	nctapeOk = boomflow_QTE_RunBatch("nctape" sprintf(nil "nctape -o -n \"%s\" \"%s\"" ncDrillOut designPath) "nctape.log")
	boomflow_QTE_MoveOutputs(workDir artNorm list("\\.drl$"))
	boomflow_QTE_MoveOutputs(designDir artNorm list("\\.drl$"))

	; NC Route output (only if NCROUTE_PATH exists)
	ncrouteRan = nil
	ncrouteOk = t
	hasRoutePath = boomflow_QTE_LayerExists("BOARD GEOMETRY/NCROUTE_PATH")
	when(hasRoutePath && boomflow_QTE_CountSubclassObjs("BOARD GEOMETRY/NCROUTE_PATH") > 0
		ncrouteRan = t
		boomflow_QTE_DeleteOutputs(workDir list("\\.rou$"))
		ncRouteOut = strcat(artNorm "/" pcbname ".rou")
		ncrouteOk = boomflow_QTE_RunBatch("ncroute" sprintf(nil "ncroute -o \"%s\" \"%s\"" ncRouteOut designPath) "ncroute.log")
		boomflow_QTE_MoveOutputs(workDir artNorm list("\\.rou$"))
		boomflow_QTE_MoveOutputs(designDir artNorm list("\\.rou$"))
	)

	boomflow_QTE_CleanTempParams(artNorm)
	boomflow_QTE_ClearArtworkDir()
	errset(axlShell("unset ads_sdart") nil)
	errset(axlShell("unset noconfirm") nil)

	return(strcat(
		"{"
		"\"ok\":" boomflow_QTE_JsonBool(artworkOk && nctapeOk) ","
		"\"artworkOk\":" boomflow_QTE_JsonBool(artworkOk) ","
		"\"nctapeOk\":" boomflow_QTE_JsonBool(nctapeOk) ","
		"\"ncrouteRan\":" boomflow_QTE_JsonBool(ncrouteRan) ","
		"\"ncrouteOk\":" boomflow_QTE_JsonBool(ncrouteOk) ","
		"\"dbdoctorOk\":" boomflow_QTE_JsonBool(dbDocOk) ","
		"\"logDir\":" boomflow_QTE_JsonStr(logDir) ","
		"\"renderedFilms\":" boomflow_QTE_JsonStrList(renderedFilms)
		"}"
	))
)
)

/* Step: Export Assembly Gerber artwork (ADT / ADB) into absolute asmDir. */
procedure( boomflow_QTE_Step_ExportAsm(asmDir)
prog((asmNorm workDir designPath designDir logDir members targetFilms cmd movePats ok)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	asmNorm = boomflow_QTE_StripTrailingSlash(asmDir)
	boomflow_QTE_EnsureDir(asmNorm)
	boomflow_QTE_CleanDirFiles(asmNorm)

	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())
	designPath = boomflow_QTE_DesignPath()
	designDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_DirOf(designPath))
	logDir = strcat(workDir "/LogFile")

	members = or(car(errset(axlGetParam("artwork")->groupMembers nil)) nil)
	targetFilms = '()
	foreach(f '("ADT" "ADB")
		when(member(f members)
			targetFilms = append1(targetFilms f)
		)
	)
	when(length(targetFilms) == 0
		return(boomflow_QTE_JsonErr("Assembly films (ADT/ADB) not found. Enable 'Configure Films' first."))
	)

	errset(axlShell("set noconfirm") nil)
	boomflow_QTE_SetArtworkDir(asmNorm)
	boomflow_QTE_CopyTextFile(strcat(workDir "/art_param.txt") strcat(asmNorm "/art_param.txt"))
	movePats = '()
	cmd = "artwork"
	foreach(f targetFilms
		cmd = sprintf(nil "%s -f %s" cmd f)
		movePats = append1(movePats strcat("^" f "\\.art$"))
	)
	boomflow_QTE_DeleteOutputs(workDir movePats)
	cmd = sprintf(nil "%s \"%s\"" cmd designPath)
	ok = boomflow_QTE_RunBatch("artwork" cmd "photoplot.log")
	boomflow_QTE_MoveOutputs(workDir asmNorm movePats)
	boomflow_QTE_MoveOutputs(designDir asmNorm movePats)
	boomflow_QTE_CleanTempParams(asmNorm)
	boomflow_QTE_ClearArtworkDir()
	errset(axlShell("unset ads_sdart") nil)
	errset(axlShell("unset noconfirm") nil)

	return(strcat(
		"{"
		"\"ok\":" boomflow_QTE_JsonBool(ok) ","
		"\"logDir\":" boomflow_QTE_JsonStr(logDir) ","
		"\"films\":" boomflow_QTE_JsonStrList(targetFilms)
		"}"
	))
)
)

/* Helper: Read a string property from component or compdef cleanly. */
procedure( boomflow_QTE_CompProp(comp propNames)
let((found cProp dProp val)
	found = ""
	cProp = car(errset(comp->prop nil))
	dProp = car(errset(comp->compdef->prop nil))
	foreach(p propNames
		when(found == ""
			when(cProp
				val = car(errset(get(cProp p) nil))
				when(val && sprintf(nil "%s" val) != "" && sprintf(nil "%s" val) != "nil"
					found = sprintf(nil "%s" val)
				)
			)
			when(found == "" && dProp
				val = car(errset(get(dProp p) nil))
				when(val && sprintf(nil "%s" val) != "" && sprintf(nil "%s" val) != "nil"
					found = sprintf(nil "%s" val)
				)
			)
		)
	)
	found
)
)

procedure( boomflow_QTE_IsCompDnp(comp valStr)
let((dnpProp vUp)
	dnpProp = upperCase(boomflow_QTE_CompProp(comp '(DNP DNI NO_STUFF NOSTUFF NM DO_NOT_POPULATE BOM_IGNORE)))
	vUp = upperCase(if(stringp(valStr) then valStr else ""))
	if(member(dnpProp '("YES" "TRUE" "1" "DNP" "DNI" "NM" "NC" "NO_STUFF")) then
		t
	else
		if(member(vUp '("DNP" "DNI" "NC" "NM" "NO_STUFF" "NOSTUFF"))
			|| rexMatchp("DNP" vUp)
			|| rexMatchp("DNI" vUp)
			|| rexMatchp("DO NOT POPULATE" vUp) then
			t
		else
			nil
		)
	)
)
)

/* Helper: Dump all placed components with exact mm origin & body center to JSON. */
procedure( boomflow_QTE_DumpComponentsJson(jsonPath)
let((dsn scale port comps firstItem cnt sym xy bb cx cy ox oy rot side valStr fpStr isTh isDnp mpn mfr lcsc)
	dsn = car(errset(axlDBGetDesign() nil))
	scale = boomflow_QTE_ToMmScale()
	cnt = 0
	port = car(errset(outfile(jsonPath) nil))
	when(port && dsn
		fprintf(port "[")
		firstItem = t
		comps = or(car(errset(dsn->components nil)) nil)
		foreach(comp comps
			sym = car(errset(comp->symbol nil))
			when(sym && car(errset(comp->name nil))
				xy = car(errset(sym->xy nil))
				ox = if(listp(xy) then float(car(xy)) * scale else 0.0)
				oy = if(listp(xy) then float(cadr(xy)) * scale else 0.0)
				bb = car(errset(sym->bBox nil))
				if(listp(bb) && listp(car(bb)) && listp(cadr(bb)) then
					cx = ((float(caar(bb)) + float(caadr(bb))) / 2.0) * scale
					cy = ((float(cadar(bb)) + float(cadadr(bb))) / 2.0) * scale
				else
					cx = ox
					cy = oy
				)
				rot = boomflow_QTE_ToFloat(car(errset(sym->rotation nil)) 0.0)
				side = if(car(errset(sym->isMirrored nil)) then "BOTTOM" else "TOP")
				valStr = boomflow_QTE_CompProp(comp '(VALUE Value value PART_VALUE))
				fpStr = or(car(errset(sym->name nil)) boomflow_QTE_CompProp(comp '(JEDEC_TYPE PCB_FOOTPRINT FOOTPRINT)) "")
				isTh = boomflow_QTE_CompHasThroughPin(comp)
				isDnp = boomflow_QTE_IsCompDnp(comp valStr)
				mpn = boomflow_QTE_CompProp(comp '(MPN PART_NUMBER MANUFACTURER_PART_NUMBER MFR_PN))
				mfr = boomflow_QTE_CompProp(comp '(MANUFACTURER MFR VENDOR))
				lcsc = boomflow_QTE_CompProp(comp '(LCSC LCSC_PART JLCPCB_PART SUPPLIER_PART LCSC_NO))

				unless(firstItem fprintf(port ","))
				firstItem = nil
				fprintf(port "{\"refdes\":%s,\"value\":%s,\"footprint\":%s,\"side\":%s,\"xMm\":%s,\"yMm\":%s,\"bodyCenterXMm\":%s,\"bodyCenterYMm\":%s,\"rotation\":%s,\"isThrough\":%s,\"dnp\":%s,\"mpn\":%s,\"manufacturer\":%s,\"lcscPart\":%s}"
					boomflow_QTE_JsonStr(comp->name)
					boomflow_QTE_JsonStr(valStr)
					boomflow_QTE_JsonStr(fpStr)
					boomflow_QTE_JsonStr(side)
					boomflow_QTE_JsonNum(ox)
					boomflow_QTE_JsonNum(oy)
					boomflow_QTE_JsonNum(cx)
					boomflow_QTE_JsonNum(cy)
					boomflow_QTE_JsonNum(rot)
					boomflow_QTE_JsonBool(isTh)
					boomflow_QTE_JsonBool(isDnp)
					boomflow_QTE_JsonStr(mpn)
					boomflow_QTE_JsonStr(mfr)
					boomflow_QTE_JsonStr(lcsc)
				)
				cnt++
			)
		)
		fprintf(port "]")
		close(port)
	)
	cnt
)
)

/* Step: Export SMT paste Gerbers, placement text, BOM reports, and structured JSON. */
procedure( boomflow_QTE_Step_ExportSmt(smtDir pcbname)
prog((smtNorm workDir designPath designDir logDir
      pasteTop pasteBot pastePats pasteCmd pasteOk plctxtOk bomHtmlOk bomCsvOk
      placeFile htmlFile csvFile compJsonPath compCnt)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	smtNorm = boomflow_QTE_StripTrailingSlash(smtDir)
	boomflow_QTE_EnsureDir(smtNorm)
	boomflow_QTE_CleanDirFiles(smtNorm)

	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())
	designPath = boomflow_QTE_DesignPath()
	designDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_DirOf(designPath))
	logDir = strcat(workDir "/LogFile")

	errset(axlShell("set noconfirm") nil)

	; Export paste mask films (dynamically located by suffix)
	pasteTop = boomflow_QTE_FilmBySuffix("PAST_TOP")
	pasteBot = boomflow_QTE_FilmBySuffix("PAST_BOTTOM")
	pasteOk = t
	if(pasteTop || pasteBot then
		pastePats = '()
		pasteCmd = "artwork"
		when(pasteTop
			pasteCmd = sprintf(nil "%s -f %s" pasteCmd pasteTop)
			pastePats = append1(pastePats strcat("^" pasteTop "\\.art$"))
		)
		when(pasteBot
			pasteCmd = sprintf(nil "%s -f %s" pasteCmd pasteBot)
			pastePats = append1(pastePats strcat("^" pasteBot "\\.art$"))
		)
		boomflow_QTE_SetArtworkDir(smtNorm)
		boomflow_QTE_CopyTextFile(strcat(workDir "/art_param.txt") strcat(smtNorm "/art_param.txt"))
		boomflow_QTE_DeleteOutputs(workDir pastePats)
		pasteCmd = sprintf(nil "%s \"%s\"" pasteCmd designPath)
		pasteOk = boomflow_QTE_RunBatch("artwork" pasteCmd "photoplot.log")
		boomflow_QTE_MoveOutputs(workDir smtNorm pastePats)
		boomflow_QTE_MoveOutputs(designDir smtNorm pastePats)
		boomflow_QTE_CleanTempParams(smtNorm)
		boomflow_QTE_ClearArtworkDir()
		errset(axlShell("unset ads_sdart") nil)
	else
		pasteOk = nil
	)

	; Native Allegro placement text + condensed BOM reports
	placeFile = strcat(smtNorm "/" pcbname "_place.txt")
	htmlFile = strcat(smtNorm "/" pcbname "_bom.html")
	csvFile = strcat(smtNorm "/" pcbname "_bom_raw.csv")
	plctxtOk = boomflow_QTE_RunBatch("plctxt" sprintf(nil "plctxt -c \"%s\" \"%s\" \"%s\"" designPath designPath placeFile) "plctxt.log")
	bomHtmlOk = boomflow_QTE_RunBatch("report" sprintf(nil "report -v cbm -H \"%s\" \"%s\"" designPath htmlFile) "report.log")
	bomCsvOk = boomflow_QTE_RunBatch("report" sprintf(nil "report -v cbm \"%s\" \"%s\"" designPath csvFile) "report.log")

	errset(axlShell("unset noconfirm") nil)

	; Direct structured component JSON dump for Rust JLCPCB/Standard CPL & BOM CSV generation
	compJsonPath = strcat(smtNorm "/_boomflow_components.json")
	compCnt = boomflow_QTE_DumpComponentsJson(compJsonPath)

	return(strcat(
		"{"
		"\"ok\":" boomflow_QTE_JsonBool(compCnt > 0 || plctxtOk || pasteOk) ","
		"\"pasteOk\":" boomflow_QTE_JsonBool(pasteOk) ","
		"\"plctxtOk\":" boomflow_QTE_JsonBool(plctxtOk) ","
		"\"bomHtmlOk\":" boomflow_QTE_JsonBool(bomHtmlOk) ","
		"\"bomCsvOk\":" boomflow_QTE_JsonBool(bomCsvOk) ","
		"\"componentsJsonPath\":" boomflow_QTE_JsonStr(compJsonPath) ","
		"\"componentCount\":" boomflow_QTE_JsonInt(compCnt) ","
		"\"logDir\":" boomflow_QTE_JsonStr(logDir)
		"}"
	))
)
)

/* Step: Export Dual-Side (Top & Bottom) PDF assembly drawings. */
procedure( boomflow_QTE_Step_ExportPdf(pdfDir pcbname pdfMode)
prog((pdfNorm workDir designPath logDir mode members jobs outFiles okAll job film outBase outPdf)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	pdfNorm = boomflow_QTE_StripTrailingSlash(pdfDir)
	boomflow_QTE_EnsureDir(pdfNorm)
	boomflow_QTE_CleanDirFiles(pdfNorm)

	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())
	designPath = boomflow_QTE_DesignPath()
	logDir = strcat(workDir "/LogFile")
	mode = lowerCase(if(stringp(pdfMode) && pdfMode != "" then pdfMode else "both"))
	members = or(car(errset(axlGetParam("artwork")->groupMembers nil)) nil)

	jobs = '()
	cond(
		(mode == "top"
			when(member("ADT" members) jobs = append1(jobs list("ADT" strcat(pdfNorm "/" pcbname "_ASM_TOP"))))
		)
		(mode == "bottom"
			when(member("ADB" members) jobs = append1(jobs list("ADB" strcat(pdfNorm "/" pcbname "_ASM_BOTTOM"))))
		)
		(mode == "all_films"
			when(member("ADT" members) jobs = append1(jobs list("ADT" strcat(pdfNorm "/" pcbname "_ASM_TOP"))))
			when(member("ADB" members) jobs = append1(jobs list("ADB" strcat(pdfNorm "/" pcbname "_ASM_BOTTOM"))))
			when(member("ALL" members) jobs = append1(jobs list("ALL" strcat(pdfNorm "/" pcbname "_ALL"))))
		)
		(t
			when(member("ADT" members) jobs = append1(jobs list("ADT" strcat(pdfNorm "/" pcbname "_ASM_TOP"))))
			when(member("ADB" members) jobs = append1(jobs list("ADB" strcat(pdfNorm "/" pcbname "_ASM_BOTTOM"))))
		)
	)
	when(length(jobs) == 0
		return(boomflow_QTE_JsonErr("Required assembly films (ADT/ADB) not found for PDF export."))
	)

	errset(axlShell("set noconfirm") nil)
	okAll = t
	outFiles = '()
	foreach(job jobs
		film = car(job)
		outBase = cadr(job)
		outPdf = strcat(outBase ".pdf")
		when(isFile(outPdf) errset(deleteFile(outPdf) nil))
		if(boomflow_QTE_RunBatch("pdf_out" sprintf(nil "pdf_out \"%s\" -o \"%s\" -f %s -r -p" designPath outBase film) "pdf_out.log") then
			outFiles = append1(outFiles outPdf)
		else
			okAll = nil
		)
	)
	errset(axlShell("unset noconfirm") nil)

	return(strcat(
		"{"
		"\"ok\":" boomflow_QTE_JsonBool(okAll && length(outFiles) > 0) ","
		"\"exportedCount\":" boomflow_QTE_JsonInt(length(outFiles)) ","
		"\"files\":" boomflow_QTE_JsonStrList(outFiles) ","
		"\"logDir\":" boomflow_QTE_JsonStr(logDir)
		"}"
	))
)
)

/* Step: Export Top + Bottom DXF with tracked non-destructive hole outlines, fixed oval slots, cutout & optional place_bound. */
procedure( boomflow_QTE_Step_ExportDxf(dxfDir pcbname outlineClass includeCutout includePlaceBound)
prog((dxfNorm workDir designPath logDir oClass incCut incPb createdShapes cnvPath outPort dxfFile okAll outFiles side)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)

	dxfNorm = boomflow_QTE_StripTrailingSlash(dxfDir)
	boomflow_QTE_EnsureDir(dxfNorm)
	boomflow_QTE_CleanDirFiles(dxfNorm)

	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())
	designPath = boomflow_QTE_DesignPath()
	logDir = strcat(workDir "/LogFile")
	oClass = upperCase(if(stringp(outlineClass) && outlineClass != "" then outlineClass else "OUTLINE"))
	incCut = boomflow_QTE_ToBool(includeCutout)
	incPb = boomflow_QTE_ToBool(includePlaceBound)

	; Create temporary hole outline shapes and track EXACT dbids for safe cleanup
	createdShapes = boomflow_QTE_DrawHolesTracked()
	cnvPath = strcat(dxfNorm "/_boomflow_dxf.cnv")
	okAll = t
	outFiles = '()

	errset(progn(
		axlShell("set noconfirm")
		foreach(side '("TOP" "BOTTOM")
			outPort = outfile(cnvPath)
			fprintf(outPort "#This is the Layer Conversion File used for\n")
			fprintf(outPort "#exporting DXF data from Allegro/APD.\n\n")
			fprintf(outPort "#CLASS!            SUBCLASS!                           DXF_LAYER!\n\n")
			fprintf(outPort "BOARD GEOMETRY!\n")
			fprintf(outPort "                   %s!                            BG_%s!\n\n" oClass oClass)
			when(incCut && boomflow_QTE_LayerExists("BOARD GEOMETRY/CUTOUT")
				fprintf(outPort "BOARD GEOMETRY!\n")
				fprintf(outPort "                   CUTOUT!                             BG_CUTOUT!\n\n")
			)
			fprintf(outPort "BOARD GEOMETRY!\n")
			fprintf(outPort "                   SILKSCREEN_%s!                  BO_SILKSCREEN_%s!\n\n" side side)
			fprintf(outPort "PACKAGE GEOMETRY!\n")
			fprintf(outPort "                   SILKSCREEN_%s!                  PG_SILKSCREEN_%s!\n" side side)
			when(incPb && boomflow_QTE_LayerExists(strcat("PACKAGE GEOMETRY/PLACE_BOUND_" side))
				fprintf(outPort "PACKAGE GEOMETRY!\n")
				fprintf(outPort "                   PLACE_BOUND_%s!                 PG_PLACE_BOUND_%s!\n" side side)
			)
			fprintf(outPort "REF DES!\n")
			fprintf(outPort "                   SILKSCREEN_%s!                  RE_SILKSCREEN_%s!\n" side side)
			fprintf(outPort "REF DES!\n")
			fprintf(outPort "                   DISPLAY_TOP!                    RE_DISPLAY_TOP!\n\n")
			fprintf(outPort "PIN!\n")
			fprintf(outPort "                   %s!                             PIN_%s!\n\n" side side)
			fprintf(outPort "#END\n")
			close(outPort)

			dxfFile = strcat(dxfNorm "/" pcbname "_" side ".dxf")
			if(boomflow_QTE_RunBatch("a2dxf" sprintf(nil "a2dxf -u MM -f 14 -s 0.001 \"%s\" \"%s\" \"%s\"" cnvPath dxfFile designPath) "a2dxf.log") then
				outFiles = append1(outFiles dxfFile)
			else
				okAll = nil
			)
			when(isFile(cnvPath) errset(deleteFile(cnvPath) nil))
		)
	) t)

	; Guaranteed cleanup of ONLY our temporary hole shapes (never touches user shapes!)
	when(isFile(cnvPath) errset(deleteFile(cnvPath) nil))
	boomflow_QTE_DeleteTrackedShapes(createdShapes)
	errset(axlShell("unset noconfirm") nil)

	return(strcat(
		"{"
		"\"ok\":" boomflow_QTE_JsonBool(okAll && length(outFiles) > 0) ","
		"\"files\":" boomflow_QTE_JsonStrList(outFiles) ","
		"\"holeShapesDrawn\":" boomflow_QTE_JsonInt(length(createdShapes)) ","
		"\"logDir\":" boomflow_QTE_JsonStr(logDir)
		"}"
	))
)
)

/* Step: Export IPC-356 netlist into absolute ipcDir. */
procedure( boomflow_QTE_Step_ExportIpc(ipcDir pcbname)
prog((ipcNorm workDir designPath logDir outBase outFile ok)
	unless(axlDBGetDesign()
		return(boomflow_QTE_JsonErr("No design is open."))
	)
	ipcNorm = boomflow_QTE_StripTrailingSlash(ipcDir)
	boomflow_QTE_EnsureDir(ipcNorm)
	workDir = boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir())
	designPath = boomflow_QTE_DesignPath()
	logDir = strcat(workDir "/LogFile")
	outBase = strcat(ipcNorm "/" pcbname)
	outFile = strcat(outBase ".ipc")
	when(isFile(outFile) errset(deleteFile(outFile) nil))

	errset(axlShell("set noconfirm") nil)
	ok = boomflow_QTE_RunBatch("ipc356_out" sprintf(nil "ipc356_out \"%s\" \"%s\"" designPath outBase) "ipc356_out.log")
	errset(axlShell("unset noconfirm") nil)

	return(strcat(
		"{"
		"\"ok\":" boomflow_QTE_JsonBool(ok) ","
		"\"filePath\":" boomflow_QTE_JsonStr(outFile) ","
		"\"logDir\":" boomflow_QTE_JsonStr(logDir)
		"}"
	))
)
)

; =============================================================================
; Tracked Temporary Hole Drawing for DXF (Fixed Horizontal + Vertical Oval Slots)
; =============================================================================

procedure( boomflow_QTE_DrawHolesTracked()
let((dsn piVal created sym pin padstack_ x y x_offset y_offset r rad cx cy dia w h sh)
	piVal = 3.141592653589793
	created = '()
	dsn = car(errset(axlDBGetDesign() nil))
	when(dsn
		foreach(sym or(car(errset(dsn->symbols nil)) nil)
			foreach(pin or(car(errset(sym->pins nil)) nil)
				when(pin && car(errset(pin->isThrough nil))
					padstack_ = car(errset(pin->definition nil))
					when(padstack_ && listp(pin->xy)
						x = float(car(pin->xy))
						y = float(cadr(pin->xy))
						x_offset = if(listp(padstack_->drillOffset) then float(or(car(padstack_->drillOffset) 0.0)) else 0.0)
						y_offset = if(listp(padstack_->drillOffset) then float(or(cadr(padstack_->drillOffset) 0.0)) else 0.0)
						r = boomflow_QTE_ToFloat(pin->rotation 0.0)
						rad = piVal * r / 180.0
						cx = x + (x_offset * cos(rad) - y_offset * sin(rad))
						cy = y + (x_offset * sin(rad) + y_offset * cos(rad))
						sh = nil
						case(padstack_->holeType
							("circle_drill"
								dia = boomflow_QTE_ToFloat(padstack_->drillDiameter 0.0)
								when(dia > 0.0
									sh = boomflow_QTE_draw_circle(cx cy dia)
								)
							)
							("oval_slot"
								w = boomflow_QTE_ToFloat(padstack_->drillSizeWidth 0.0)
								h = boomflow_QTE_ToFloat(padstack_->drillSizeHeight 0.0)
								when(w > 0.0 && h > 0.0
									sh = boomflow_QTE_draw_oval_slot(cx cy w h r)
								)
							)
							("rectangle_slot"
								w = boomflow_QTE_ToFloat(padstack_->drillSizeWidth 0.0)
								h = boomflow_QTE_ToFloat(padstack_->drillSizeHeight 0.0)
								when(w > 0.0 && h > 0.0
									sh = boomflow_QTE_draw_rect_slot(cx cy w h r)
								)
							)
						)
						when(sh
							if(listp(sh) then
								foreach(sItem sh
									when(sItem created = cons(sItem created))
								)
							else
								created = cons(sh created)
							)
						)
					)
				)
			)
		)
	)
	created
)
)

procedure( boomflow_QTE_DeleteTrackedShapes(shapeList)
	foreach(sh or(shapeList nil)
		when(sh
			errset(axlDeleteObject(sh) nil)
		)
	)
	t
)

/* Draw a circular hole outline as a shape on REF DES/DISPLAY_TOP. Returns created dbid. */
procedure( boomflow_QTE_draw_circle(x y dia)
let((mycirpath openSh res)
	mycirpath = axlPathStartCircle(list(x:y dia / 2.0) 0.0)
	openSh = car(errset(axlDBCreateOpenShape(mycirpath t "REF DES/DISPLAY_TOP" nil) nil))
	if(openSh then
		res = car(errset(axlDBCreateCloseShape(openSh) nil))
		or(res openSh)
	else
		nil
	)
)
)

/* Draw an oval (obround) slot outline cleanly for BOTH vertical (h >= w) and horizontal (w > h) slots! */
procedure( boomflow_QTE_draw_oval_slot(x y w h r)
let((piVal rad c s halfW halfStraight ll ul ur lr mypath openSh res)
	if(abs(w - h) < 1e-4 then
		boomflow_QTE_draw_circle(x y w)
	else
		if(w > h then
			; Rotate 90 degrees and swap w/h so straight axis is always along local Y
			boomflow_QTE_draw_oval_slot(x y h w (r + 90.0))
		else
			piVal = 3.141592653589793
			rad = piVal * float(r) / 180.0
			c = cos(rad)
			s = sin(rad)
			halfW = float(w) / 2.0
			halfStraight = (float(h) - float(w)) / 2.0
			ll = ((x + ((-halfW) * c - (-halfStraight) * s)) : (y + ((-halfW) * s + (-halfStraight) * c)))
			ul = ((x + ((-halfW) * c - (halfStraight) * s))  : (y + ((-halfW) * s + (halfStraight) * c)))
			ur = ((x + ((halfW) * c - (halfStraight) * s))   : (y + ((halfW) * s + (halfStraight) * c)))
			lr = ((x + ((halfW) * c - (-halfStraight) * s))  : (y + ((halfW) * s + (-halfStraight) * c)))

			mypath = axlPathStart(list(ll))
			mypath = axlPathLine(mypath 0.0 ul)
			mypath = axlPathArcAngle(mypath 0.0 ur t 180)
			mypath = axlPathLine(mypath 0.0 lr)
			mypath = axlPathArcAngle(mypath 0.0 ll t 180)
			openSh = car(errset(axlDBCreateOpenShape(mypath t "REF DES/DISPLAY_TOP" nil) nil))
			if(openSh then
				res = car(errset(axlDBCreateCloseShape(openSh) nil))
				or(res openSh)
			else
				nil
			)
		)
	)
)
)

/* Draw a rectangular slot outline as a shape on REF DES/DISPLAY_TOP. Returns created dbid. */
procedure( boomflow_QTE_draw_rect_slot(x y w h r)
let((piVal rad c s halfW halfH ll ul ur lr mypath openSh res)
	piVal = 3.141592653589793
	rad = piVal * float(r) / 180.0
	c = cos(rad)
	s = sin(rad)
	halfW = float(w) / 2.0
	halfH = float(h) / 2.0
	ll = ((x + ((-halfW) * c - (-halfH) * s)) : (y + ((-halfW) * s + (-halfH) * c)))
	ul = ((x + ((-halfW) * c - (halfH) * s))  : (y + ((-halfW) * s + (halfH) * c)))
	ur = ((x + ((halfW) * c - (halfH) * s))   : (y + ((halfW) * s + (halfH) * c)))
	lr = ((x + ((halfW) * c - (-halfH) * s))  : (y + ((halfW) * s + (-halfH) * c)))
	mypath = axlPathStart(list(ll))
	mypath = axlPathLine(mypath 0.0 ul)
	mypath = axlPathLine(mypath 0.0 ur)
	mypath = axlPathLine(mypath 0.0 lr)
	mypath = axlPathLine(mypath 0.0 ll)
	openSh = car(errset(axlDBCreateOpenShape(mypath t "REF DES/DISPLAY_TOP" nil) nil))
	if(openSh then
		res = car(errset(axlDBCreateCloseShape(openSh) nil))
		or(res openSh)
	else
		nil
	)
)
)

; =============================================================================
; Legacy Entry Point (Backward Compatibility)
; =============================================================================

procedure( boomflow_QTE_LegacySyncRun(pcbname outRoot outlineClass lineWidthMil doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
let((artpath asmpath smtpath dxfpath pdfpath)
	artpath = strcat(outRoot "/" pcbname "_CAM")
	asmpath = strcat(outRoot "/" pcbname "_ASM")
	smtpath = strcat(outRoot "/" pcbname "_SMT")
	dxfpath = strcat(outRoot "/" pcbname "_DXF")
	pdfpath = strcat(outRoot "/" pcbname "_PDF")
	when(doSetGerber
		boomflow_QTE_Step_SetGerber(outlineClass lineWidthMil "rebuild" t t "assembly" t t nil "MILLIMETERS" 4 4)
	)
	when(doSetGerber && (doGerber || doAsm || doSmt || doPdf || doDxf || doIpc)
		boomflow_QTE_Step_SaveDesign()
	)
	when(doGerber
		boomflow_QTE_Step_ExportGerber(artpath pcbname t "MILLIMETERS" 4 4 nil "")
	)
	when(doAsm
		boomflow_QTE_Step_ExportAsm(asmpath)
	)
	when(doSmt
		boomflow_QTE_Step_ExportSmt(smtpath pcbname)
	)
	when(doPdf
		boomflow_QTE_Step_ExportPdf(pdfpath pcbname "both")
	)
	when(doDxf
		boomflow_QTE_Step_ExportDxf(dxfpath pcbname outlineClass t nil)
	)
	when(doIpc
		boomflow_QTE_Step_ExportIpc(artpath pcbname)
	)
	t
)
)

procedure( boomflow_QuickExport_Run(outlineClass lineWidthMil doDrill doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
prog((designPath designDir pcbname outRoot scrPath port)
	unless(axlDBGetDesign()
		return("QUICK_EXPORT_FAILED:No design is open.")
	)
	when(!stringp(outlineClass) || outlineClass == ""
		outlineClass = "OUTLINE"
	)
	outlineClass = upperCase(outlineClass)
	unless(member(outlineClass '("OUTLINE" "DESIGN_OUTLINE"))
		return("QUICK_EXPORT_FAILED:Unsupported board outline class. Use OUTLINE or DESIGN_OUTLINE.")
	)
	lineWidthMil = boomflow_QTE_ToFloat(lineWidthMil 6.0)
	when(lineWidthMil <= 0.0 lineWidthMil = 6.0)
	unless(doDrill || doSetGerber || doGerber || doAsm || doSmt || doPdf || doDxf || doIpc
		return("QUICK_EXPORT_FAILED:No export steps selected.")
	)

	designPath = boomflow_QTE_DesignPath()
	unless(designPath
		return("QUICK_EXPORT_FAILED:Unable to read the current design name.")
	)
	designDir = boomflow_QTE_DirOf(designPath)
	pcbname = boomflow_QTE_BaseName(designPath)
	outRoot = strcat(boomflow_QTE_StripTrailingSlash(designDir) "/Output")
	boomflow_QTE_EnsureDir(outRoot)

	if(doDrill then
		scrPath = strcat(boomflow_QTE_StripTrailingSlash(boomflow_QTE_WorkDir()) "/_boomflow_qte_legacy_drill.scr")
		boomflow_QTE_Step_AddDrill(4 4 nil scrPath strcat(scrPath ".done"))
		port = outfile(strcat(scrPath ".batch"))
		when(port
			fprintf(port "# Allegro script\nversion 17.2\n")
			fprintf(port "skill errset(boomflow_QTE_LegacySyncRun(\"%s\" \"%s\" \"%s\" %L %L %L %L %L %L %L %L) t)\n"
				pcbname outRoot outlineClass lineWidthMil doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
			close(port)
			axlShell(sprintf(nil "replay \"%s.batch\"" scrPath))
		)
		return(t)
	else
		boomflow_QTE_LegacySyncRun(pcbname outRoot outlineClass lineWidthMil doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
		return(t)
	)
)
)
