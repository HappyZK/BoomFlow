/* BoomFlow Quick Export tool.
 *
 * Batch manufacturing-output export for Allegro: NC drill legend, Gerber
 * film/aperture setup, Gerber + NC drill + route artwork, assembly drawings,
 * SMT paste + placement + BOM, PDF assembly drawing, DXF and IPC-356 netlist.
 *
 * Adapted from the "QuickToExport" SKILL tool (kaisu / horven open source)
 * for the BoomFlow TCP bridge: instead of popping an Allegro form, the entry
 * procedure boomflow_QuickExport_Run takes the board-outline subclass, the
 * default Gerber line width (mil) and one boolean per export step, runs the
 * enabled steps in order and returns a status string
 * ("QUICK_EXPORT_FAILED:<message>" on error, t on success) so the desktop app
 * can drive the export from its own UI.
 *
 * The two upstream variants only differed in the board-outline subclass
 * ("BOARD GEOMETRY/OUTLINE" vs "BOARD GEOMETRY/DESIGN_OUTLINE"); that subclass
 * is now a parameter so a single tool covers both.
 *
 * Outputs are written under Output/<pcb>_CAM, _ASM, _SMT, _DXF, _PDF.
 * Gerber uses a 5:5 format with negative-film support.
 *
 * Silent-export design (refactor): the manufacturing engines are driven through
 * axlRunBatchDBProgram() instead of replaying an Allegro .scr against the
 * interactive forms. The batch engines run in-session, synchronously and with
 * minimal window churn (a short-lived progress dialog per engine that closes on
 * completion), where the old .scr replay opened the artwork / NC / PDF / DXF
 * forms in turn. See boomflow_QTE_RunBatch below for the wrapper.
 */

/* Helper: full path of the current design file (e.g. "D:/proj/board.brd"),
 * used as the <design> argument for the batch engines. The engines resolve a
 * bare design name relative to the process working directory, so we always pass
 * the absolute path to stay independent of the working directory (we must not
 * changeWorkingDir -- doing so during a synchronous batch can wedge the bridge).
 *
 * axlDBGetDesign()->name returns the design path Allegro opened it from; in most
 * configurations this is already absolute. We normalise the slashes, fall back
 * to axlCurrentDesign(), and finally to <workingDir>/<name>. The result is an
 * OS-style path; a trailing ".brd" is added when the name has no extension. */
procedure( boomflow_QTE_DesignPath()
let((raw ret name dir)
	raw = nil
	ret = errset(axlDBGetDesign()->name t)
	when(ret && stringp(car(ret)) && car(ret) != ""
		raw = car(ret)
	)
	unless(raw
		ret = errset(axlCurrentDesign() t)
		when(ret && stringp(car(ret)) && car(ret) != ""
			raw = car(ret)
		)
	)
	unless(raw
		return(nil)
	)
	; collapse any embedded CR/LF and normalise to forward slashes
	raw = car(parseString(raw "\r\n"))
	name = axlOSSlash(raw)
	; if we only got a bare name (no directory separator), anchor it at the cwd
	unless(rexMatchp("/" name)
		dir = boomflow_QTE_WorkDir()
		name = strcat(dir "/" name)
	)
	; ensure a board extension so the engines find the file
	unless(rexMatchp("\\.\\(brd\\|mcm\\|sip\\)$" name)
		name = strcat(name ".brd")
	)
	name
)
)

/* Helper: the process working directory. Some Allegro installs write batch
 * artwork to ads_sdart; others still drop <film>.art into the process working
 * directory. We set ads_sdart before each artwork run, then use this directory
 * only as a fallback relocation source. */
procedure( boomflow_QTE_WorkDir()
let((wd)
	wd = errset(axlOSSlash(getWorkingDir()) t)
	if(wd && stringp(car(wd)) then car(wd) else ".")
)
)


/* Pin Allegro's artwork output preference for the next artwork run. ads_sdart is
 * session-global and otherwise follows whatever the last export left behind. */
procedure( boomflow_QTE_SetArtworkDir(dir)
	errset(axlSetVariable("ads_sdart" dir) t)
)


/* Clear the session-global manufacturing output directory preference after an
 * export. Leaving ads_sdart set is what lets the next board inherit the previous
 * board/step directory. */
procedure( boomflow_QTE_ClearArtworkDir()
	errset(axlSetVariable("ads_sdart" "") t)
	t
)


/* Emit the original QuickToExport output-directory commit sequence. In Allegro
 * 17.2, axlSetVariable("ads_sdart" ...) can read back correctly while artwork /
 * nctape still use the previous manufacturing output directory. The original
 * working script commits ads_sdart through the User Preferences Editor form
 * before each manufacturing output step; keep that behaviour in the deferred
 * replay path so the batch engines do not inherit a stale Camera_*_SMT path. */
procedure( boomflow_QTE_WriteOutputDirReplay(port outDir)
	fprintf(port "setwindow pcb\n")
	fprintf(port "generaledit\n")
	fprintf(port "enved\n")
	fprintf(port "setwindow form.prfedit\n")
	fprintf(port "FORM prfedit ads_sdart %s\n" outDir)
	fprintf(port "FORM prfedit done \n")
	t
)

/* Run one manufacturing batch engine in-session and synchronously.
 *   prog       : engine name, e.g. "artwork", "nctape", "pdf_out".
 *   cmdString  : full command line for the engine (program name + args).
 *   logfile    : log file base name written under ./LogFile/.
 * Returns t on success, nil on failure. ?noUnload t keeps the engine in-process
 * (no child .exe spawned); ?warnProgram is intentionally omitted so a warning
 * never pops a log-viewer window (true silent operation). Confirmation pop-ups
 * (e.g. "overwrite existing file?") are suppressed by the caller via
 * `axlShell("set noconfirm")`, which must be in effect before this is called. */
procedure( boomflow_QTE_RunBatch(prog cmdString logfile)
let((ret rc)
	ret = errset(axlRunBatchDBProgram(prog cmdString ?noUnload t ?logfile logfile) t)
	if(ret then
		rc = car(ret)
		; axlRunBatchDBProgram returns 1 on success, 0/nil on failure.
		if(rc && rc != 0 then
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

/* Move every file in <srcDir> whose name matches one of <patterns> into
 * <destDir>, overwriting any existing destination file. Used to relocate the
 * artwork the batch engine drops into the working directory into the proper
 * Output/<pcb>_* directory. */
procedure( boomflow_QTE_MoveOutputs(srcDir destDir patterns)
let((src dst)
	foreach(pat patterns
		foreach(fname setof(x getDirFiles(srcDir) rexMatchp(pat x))
			src = strcat(srcDir "/" fname)
			dst = strcat(destDir "/" fname)
			when(isFile(src)
				when(isFile(dst) deleteFile(dst))
				errset(renameFile(src dst) t)
			)
		)
	)
)
)


/* Delete matching files in a directory before an artwork run. This prevents a
 * stale cwd <film>.art from being moved into the current step's destination when
 * the new artwork was written directly to ads_sdart instead of cwd. */
procedure( boomflow_QTE_DeleteOutputs(dir patterns)
let((path)
	foreach(pat patterns
		foreach(fname setof(x getDirFiles(dir) rexMatchp(pat x))
			path = strcat(dir "/" fname)
			when(isFile(path) && isWritable(path)
				deleteFile(path)
			)
		)
	)
)
)


/* Clear stale Cadence batch logs/state before a new export. Empirically, files
 * left in ./LogFile (especially photoplot/nc drill related logs generated by a
 * previous board) can make artwork / nctape reuse the previous output directory
 * even after ads_sdart is changed. Keep the directory, but remove writable files
 * at export startup so every run starts with fresh manufacturing state. */
procedure( boomflow_QTE_ClearLogFile()
let((logDir path)
	logDir = "LogFile"
	createDir(logDir)
	foreach(fname getDirFiles(logDir)
		path = strcat(logDir "/" fname)
		when(isFile(path) && isWritable(path)
			errset(deleteFile(path) t)
		)
	)
	t
)
)


/* Return the artwork film whose name is either <suffix> or NN_<suffix>. This lets
 * paste films carry CAM ordering prefixes (for example 09_PAST_TOP) while SMT
 * export code can still find them without hard-coding the layer count. */
procedure( boomflow_QTE_FilmBySuffix(suffix)
let((members found pattern)
	members = axlGetParam("artwork")->groupMembers
	found = nil
	foreach(film members
		when(film == suffix
			found = film
		)
	)
	unless(found
		pattern = strcat("^[0-9][0-9]_" suffix "$")
		foreach(film members
			when(!found && rexMatchp(pattern film)
				found = film
			)
		)
	)
	found
)
)

/* Build the Gerber film stackup / aperture definitions. */
procedure( boomflow_QTE_SetGerber(deflwidth outlineClass)
let((List EtchList NcList SilkList OutlineList filmname artworknum n cur_designacc cur_unwidth bgOutline)
	bgOutline = strcat("BOARD GEOMETRY/" outlineClass)
	cur_designacc = axlGetParam("paramDesign")->accuracy
	cur_unwidth = fix(deflwidth * expt(10 cur_designacc))

	; remove any existing artwork films
	axlDeleteObject(axlGetParam("artwork"))

	; ALL film
	List = list(bgOutline "BOARD GEOMETRY/CUTOUT"
		"BOARD GEOMETRY/SILKSCREEN_TOP" "BOARD GEOMETRY/SILKSCREEN_BOTTOM"
		"PACKAGE GEOMETRY/SILKSCREEN_TOP" "PACKAGE GEOMETRY/SILKSCREEN_BOTTOM"
		"PIN/TOP" "PIN/BOTTOM"
	)
	filmname = sprintf(nil "ALL")
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) List)

	; ADT film (assembly top)
	List = list(bgOutline "BOARD GEOMETRY/CUTOUT" "PACKAGE GEOMETRY/SILKSCREEN_TOP" "PIN/TOP" "REF DES/SILKSCREEN_TOP")
	filmname = sprintf(nil "ADT")
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) List)

	; ADB film (assembly bottom)
	List = list(bgOutline "BOARD GEOMETRY/CUTOUT" "PACKAGE GEOMETRY/SILKSCREEN_BOTTOM" "PIN/BOTTOM" "REF DES/SILKSCREEN_BOTTOM")
	filmname = sprintf(nil "ADB")
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) List)

	n = 1

	; one film per etch (copper) layer, honouring negative planes
	foreach(n0 axlSubclasses("ETCH")
		EtchList = list(bgOutline "BOARD GEOMETRY/CUTOUT"
			strcat("ETCH/" n0)
			strcat("PIN/" n0)
			strcat("VIA CLASS/" n0)
		)
		filmname = sprintf(nil "%02d_%s" n++ n0)

		if(axlIsLayerNegative(n0) == t
			then artworknum = 0
			else artworknum = 1
		)

		axlfcreate(filmname list(0 0 0 cur_unwidth 0 artworknum 0 0 0 0 0 0 1) EtchList)
	)

	; board outline film
	OutlineList = list(bgOutline "BOARD GEOMETRY/CUTOUT")
	filmname = sprintf(nil "%02d_OUTLINE" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) OutlineList)

	; NC drill legend film
	NcList = '()
	foreach(n0 axlSubclasses("MANUFACTURING")
		if(rexMatchp("^NCLEGEND+" n0) then
			NcList = append1(NcList strcat("MANUFACTURING/" n0))
		)
	)
	NcList = append(NcList
		list(bgOutline
			"BOARD GEOMETRY/CUTOUT"
			"BOARD GEOMETRY/DIMENSION"
			"MANUFACTURING/NCDRILL_LEGEND"
			"MANUFACTURING/NCDRILL_FIGURE"
		)
	)
	filmname = sprintf(nil "%02d_DRILL" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) NcList)

	; top silkscreen
	SilkList = list(bgOutline
		"BOARD GEOMETRY/CUTOUT"
		"PACKAGE GEOMETRY/SILKSCREEN_TOP"
		"BOARD GEOMETRY/SILKSCREEN_TOP"
	)
	filmname = sprintf(nil "%02d_SILK_TOP" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) SilkList)

	; bottom silkscreen
	SilkList = list(bgOutline "BOARD GEOMETRY/CUTOUT"
		"PACKAGE GEOMETRY/SILKSCREEN_BOTTOM" "BOARD GEOMETRY/SILKSCREEN_BOTTOM"
	)
	filmname = sprintf(nil "%02d_SILK_BOTTOM" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) SilkList)

	; soldermask
	filmname = sprintf(nil "%02d_SOLD_TOP" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) list(bgOutline "BOARD GEOMETRY/CUTOUT" "PIN/SOLDERMASK_TOP" "PACKAGE GEOMETRY/SOLDERMASK_TOP" "BOARD GEOMETRY/SOLDERMASK_TOP"))
	filmname = sprintf(nil "%02d_SOLD_BOTTOM" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) list(bgOutline "BOARD GEOMETRY/CUTOUT" "PIN/SOLDERMASK_BOTTOM" "PACKAGE GEOMETRY/SOLDERMASK_BOTTOM" "BOARD GEOMETRY/SOLDERMASK_BOTTOM"))

	; pastemask
	filmname = sprintf(nil "%02d_PAST_TOP" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) list(bgOutline "BOARD GEOMETRY/CUTOUT" "PIN/PASTEMASK_TOP" "PACKAGE GEOMETRY/PASTEMASK_TOP"))
	filmname = sprintf(nil "%02d_PAST_BOTTOM" n++)
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) list(bgOutline "BOARD GEOMETRY/CUTOUT" "PIN/PASTEMASK_BOTTOM" "PACKAGE GEOMETRY/PASTEMASK_BOTTOM"))

	axlUIWPrint(nil "------------Gerber films created------------")
)
)


/* Add the NC drill legend table to the design.
 *
 * NOTE: unlike the export steps, this is a design-editing operation -- it places
 * a drill-legend table into the .brd at a picked grid location and rebuilds the
 * drill symbols. Allegro exposes no batch program (axlRunBatchDBProgram engine)
 * nor a SKILL API for placing a legend table, and the placement inherently needs
 * an interactive `pick grid`, so this single step still drives the ncdrill forms
 * via a replayed script. It only runs when the caller passes doDrill = t. The NC
 * parameter block it sets (5:5, enhanced format) is stored on the design and is
 * later read by the nctape batch engine. */
procedure( boomflow_QTE_AddDrill()
let((dertar Dx Dy VisList NCID Scr_Port)
	; remove any existing NC legend objects
	VisList = axlVisibleGet()
	axlVisibleDesign(nil)
	foreach(n0 axlSubclasses("MANUFACTURING")
		if(rexMatchp("^NCLEGEND+" n0) then
			axlVisibleLayer(strcat("MANUFACTURING/" n0) t)
		)
	)
	axlSetFindFilter(
		?enabled '("NOALL" "SHAPES" "LINES" "TEXT" "FIGURES")
		?onButtons '("ALLTYPES")
	)
	axlAddSelectAll()
	NCID = axlGetSelSet()
	axlClearSelSet()
	foreach(n0 NCID
		axlDeleteObject(n0 'ripup)
	)
	axlVisibleSet(VisList)
	axlVisibleUpdate(nil)

	; place the legend table to the right of the board extents
	Dx = caadr(axlExtentDB())
	dertar = axlMKSConvert(20 "mm" car(axlDBGetDesignUnits()))
	Dx = Dx + dertar
	Dy = lastelem(cadr(axlExtentDB()))

	Scr_Port = outfile("./scr_file.scr")
	fprintf(Scr_Port "# Allegro script \n")
	fprintf(Scr_Port "version 17.2 \n\n")

	; Make sure confirmation prompts are ON: the auto_symbols `fillin yes` below
	; needs a live confirmer popup to answer. A previous export run may have left
	; `set noconfirm` enabled for its save/batch phase, which would suppress that
	; popup and make `fillin yes` fail ("Command not found: fillin yes").
	fprintf(Scr_Port "unset noconfirm\n")

	; rebuild drill symbols
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "ncdrill customization \n")
	fprintf(Scr_Port "setwindow form.nc_drillcustomization\n")
	fprintf(Scr_Port "FORM nc_drillcustomization auto_symbols \n")
	fprintf(Scr_Port "fillin yes\n")
	fprintf(Scr_Port "FORM nc_drillcustomization done \n")
	fprintf(Scr_Port "fillin yes\n")

	; create the legend table
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "ncdrill legend \n")
	fprintf(Scr_Port "setwindow form.nc_drilllegend\n")
	fprintf(Scr_Port "FORM nc_drilllegend done \n")
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "pick grid %f %f\n" Dx Dy)

	; NC drill parameters (5:5, enhanced format)
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "ncdrill param \n")
	fprintf(Scr_Port "setwindow form.nc_parameters\n")
	fprintf(Scr_Port "FORM nc_parameters integer_places 5\n")
	fprintf(Scr_Port "FORM nc_parameters decimal_places 5\n")
	fprintf(Scr_Port "FORM nc_parameters enhanced_format YES")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "FORM nc_parameters Done\n")

	close(Scr_Port)
	axlShell("replay ./scr_file.scr")
	deleteFile("./scr_file.scr")
	axlUIWPrint(nil "------------NC drill legend done------------")
)
)


/* Generate the Gerber artwork, NC drill and NC route files. */
procedure( boomflow_QTE_CreateGerber(artpath pcbname)
let((workDir designPath okAll artAbs ncDrillOut hasRoutePath ncRouteOut cmdString movePatterns)
	; clear any previous outputs in the target directory
	foreach(n1 setof(x0 getDirFiles(artpath) isFile(strcat(artpath "/" x0)) && isWritable(strcat(artpath "/" x0)))
		deleteFile(strcat(artpath "/" n1))
	)

	workDir = boomflow_QTE_WorkDir()
	designPath = boomflow_QTE_DesignPath()
	artAbs = strcat(workDir "/" artpath)
	okAll = t

	; 5:5 NC drill / Gerber precision is stored on the design's artwork records by
	; boomflow_QTE_SetGerber (axlfcreate) and the design's NC parameters, so the
	; batch engines pick it up automatically; no interactive form is needed.

	; database / DRC check first (matches the old dbdoctor form step). -drc
	; updates batch DRCs, -shapes adds shape checks, -no_backup avoids a .orig.
	unless(boomflow_QTE_RunBatch("dbdoctor" sprintf(nil "dbdoctor -drc -shapes -no_backup \"%s\"" designPath) "dbdoctor.log")
		; a database-check failure should not abort the whole export; warn only.
		axlUIWPrint(nil "------------dbdoctor reported issues (continuing)------------")
	)

	; Gerber artwork: render CAM/manufacturing films only. ALL, ADT and ADB are
	; helper/assembly films and should not appear in the CAM Gerber package.
	boomflow_QTE_SetArtworkDir(artpath)
	boomflow_QTE_DeleteOutputs(workDir list("\\.art$"))
	cmdString = "artwork"
	movePatterns = '()
	foreach(film axlGetParam("artwork")->groupMembers
		unless(member(film '("ALL" "ADT" "ADB"))
			cmdString = sprintf(nil "%s -f %s" cmdString film)
			movePatterns = append1(movePatterns strcat("^" film "\\.art$"))
		)
	)
	cmdString = sprintf(nil "%s \"%s\"" cmdString designPath)
	unless(boomflow_QTE_RunBatch("artwork" cmdString "photoplot.log")
		okAll = nil
	)
	; move only the rendered CAM films from the working directory into
	; Output/<pcb>_CAM; ALL/ADT/ADB are intentionally excluded above.
	boomflow_QTE_MoveOutputs(workDir artpath movePatterns)

	; NC drill output. nctape reads the design's stored nc_param.txt settings and
	; honours -o to reduce head travel; -n sets the base output name/dir so the
	; .drl files land directly in artpath (absolute path, cwd-independent).
	ncDrillOut = strcat(artAbs "/" pcbname ".drl")
	unless(boomflow_QTE_RunBatch("nctape" sprintf(nil "nctape -o -n \"%s\" \"%s\"" ncDrillOut designPath) "nctape.log")
		okAll = nil
	)

	; NC route output, only when the design actually carries a route path layer
	; (ncroute requires BOARD GEOMETRY/NCROUTE_PATH; without it the engine errors).
	hasRoutePath = nil
	foreach(sc axlSubclasses("BOARD GEOMETRY")
		when(sc == "NCROUTE_PATH" hasRoutePath = t)
	)
	when(hasRoutePath
		ncRouteOut = strcat(artAbs "/" pcbname ".rou")
		unless(boomflow_QTE_RunBatch("ncroute" sprintf(nil "ncroute -o \"%s\" \"%s\"" ncRouteOut designPath) "ncroute.log")
			okAll = nil
		)
	)

	axlUIWPrint(nil "------------Gerber output done------------")
	okAll
)
)


/* Generate the SMT paste artwork, placement file and condensed BOM. */
procedure( boomflow_QTE_Createsmt(filepath smtpath htmlpath csvpath pcbname)
let((workDir designPath okAll placeAbs htmlAbs csvAbs pasteTopFilm pasteBottomFilm pasteTopPat pasteBottomPat)
	; clear any previous outputs in the target directory
	foreach(n1 setof(x0 getDirFiles(smtpath) isFile(strcat(smtpath "/" x0)) && isWritable(strcat(smtpath "/" x0)))
		deleteFile(strcat(smtpath "/" n1))
	)

	workDir = boomflow_QTE_WorkDir()
	designPath = boomflow_QTE_DesignPath()
	; the caller passes "./Output/<pcb>_SMT/..." relative paths; make them absolute
	; so the batch engines write to the right place regardless of cwd.
	placeAbs = strcat(workDir "/" filepath)
	htmlAbs = strcat(workDir "/" htmlpath)
	csvAbs = strcat(workDir "/" csvpath)
	okAll = t

	; paste-mask Gerber films now carry ordering prefixes in CAM (for example
	; 09_PAST_TOP / 10_PAST_BOTTOM). Find them by suffix for SMT export.
	pasteTopFilm = boomflow_QTE_FilmBySuffix("PAST_TOP")
	pasteBottomFilm = boomflow_QTE_FilmBySuffix("PAST_BOTTOM")
	if(pasteTopFilm && pasteBottomFilm then
		pasteTopPat = strcat("^" pasteTopFilm "\\.art$")
		pasteBottomPat = strcat("^" pasteBottomFilm "\\.art$")
		boomflow_QTE_SetArtworkDir(smtpath)
		boomflow_QTE_DeleteOutputs(workDir list(pasteTopPat pasteBottomPat))
		unless(boomflow_QTE_RunBatch("artwork" sprintf(nil "artwork -f %s -f %s \"%s\"" pasteTopFilm pasteBottomFilm designPath) "photoplot.log")
			okAll = nil
		)
		boomflow_QTE_MoveOutputs(workDir smtpath list(pasteTopPat pasteBottomPat))
	else
		axlUIWPrint(nil "------------SMT paste films not found (failed)------------")
		okAll = nil
	)

	; placement text (refdes / origin / rotation), centred on each part body.
	; plctxt in "create" mode: -c body-center, output design unchanged, write the
	; place text file. Args: <in_design> <out_design> <place_text_file>; reuse the
	; design as out_design (no parts are moved in create mode).
	unless(boomflow_QTE_RunBatch("plctxt" sprintf(nil "plctxt -c \"%s\" \"%s\" \"%s\"" designPath designPath placeAbs) "plctxt.log")
		okAll = nil
	)

	; condensed Bill of Materials, HTML then CSV. report -H writes <code>.html, so
	; for the HTML run we pass the directory/base and let it name the file; for the
	; plain (CSV-style) run we pass the explicit output name.
	unless(boomflow_QTE_RunBatch("report" sprintf(nil "report -v cbm -H \"%s\" \"%s\"" designPath htmlAbs) "report.log")
		okAll = nil
	)
	unless(boomflow_QTE_RunBatch("report" sprintf(nil "report -v cbm \"%s\" \"%s\"" designPath csvAbs) "report.log")
		okAll = nil
	)

	axlUIWPrint(nil "------------SMT output done------------")
	okAll
)
)


/* Generate the assembly drawing artwork (ADT / ADB). */
procedure( boomflow_QTE_CreateAsm(asmpath)
let((workDir designPath okAll)
	; clear any previous outputs in the target directory
	foreach(n1 setof(x0 getDirFiles(asmpath) isFile(strcat(asmpath "/" x0)) && isWritable(strcat(asmpath "/" x0)))
		deleteFile(strcat(asmpath "/" n1))
	)

	workDir = boomflow_QTE_WorkDir()
	designPath = boomflow_QTE_DesignPath()
	okAll = t

	; assembly-drawing Gerber (ADT / ADB films). Pin ads_sdart to the ASM
	; directory and also relocate cwd fallback output if needed.
	boomflow_QTE_SetArtworkDir(asmpath)
	boomflow_QTE_DeleteOutputs(workDir list("^ADT\\.art$" "^ADB\\.art$"))
	unless(boomflow_QTE_RunBatch("artwork" sprintf(nil "artwork -f ADT -f ADB \"%s\"" designPath) "photoplot.log")
		okAll = nil
	)
	boomflow_QTE_MoveOutputs(workDir asmpath list("^ADT\\.art$" "^ADB\\.art$"))

	axlUIWPrint(nil "------------Assembly output done------------")
	okAll
)
)


/* Generate the IPC-356 netlist at the given path. */
procedure( boomflow_QTE_CreateIpc(filepath)
let((workDir designPath outAbs)
	deleteFile(filepath)
	workDir = boomflow_QTE_WorkDir()
	designPath = boomflow_QTE_DesignPath()
	; ipc356_out assumes a .ipc extension when none is given; strip a trailing
	; ".ipc" so we do not end up with "<name>.ipc.ipc". Use an absolute output path.
	outAbs = strcat(workDir "/" filepath)
	when(rexMatchp("\\.ipc$" outAbs)
		outAbs = substring(outAbs 1 (strlen(outAbs) - 4))
	)
	if(boomflow_QTE_RunBatch("ipc356_out" sprintf(nil "ipc356_out \"%s\" \"%s\"" designPath outAbs) "ipc356_out.log") then
		axlUIWPrint(nil "------------IPC netlist done------------")
		t
	else
		nil
	)
)
)


/* Generate the PDF assembly drawing at the given path. */
procedure( boomflow_QTE_CreatePdf(filepath)
let((workDir designPath outAbs)
	deleteFile(filepath)
	workDir = boomflow_QTE_WorkDir()
	designPath = boomflow_QTE_DesignPath()
	; pdf_out appends ".pdf"; strip a trailing ".pdf" so the result is not
	; "<name>.pdf.pdf". Export the ADB assembly film, pad-filled. Use an absolute
	; output path so the file lands in Output/<pcb>_PDF regardless of cwd.
	outAbs = strcat(workDir "/" filepath)
	when(rexMatchp("\\.pdf$" outAbs)
		outAbs = substring(outAbs 1 (strlen(outAbs) - 4))
	)
	if(boomflow_QTE_RunBatch("pdf_out" sprintf(nil "pdf_out \"%s\" -o \"%s\" -f ADB -r -p" designPath outAbs) "pdf_out.log") then
		axlUIWPrint(nil "------------PDF assembly drawing done------------")
		t
	else
		nil
	)
)
)


/* Generate the DXF (top + bottom) including drilled-hole outlines. */
procedure( boomflow_QTE_CreateDxf(pcbname dxfpath outlineClass)
let((Out_DXFConfig dxfname cnvpath designPath okAll)
	; clear any previous outputs in the target directory
	foreach(n1 setof(x0 getDirFiles(dxfpath) isFile(strcat(dxfpath "/" x0)) && isWritable(strcat(dxfpath "/" x0)))
		deleteFile(strcat(dxfpath "/" n1))
	)

	designPath = boomflow_QTE_DesignPath()
	okAll = t
	boomflow_QTE_draw_hole_drlh()
	cnvpath = simplifyFilename("./DXFFilterOut.cnv")
	foreach(n0 '("TOP" "BOTTOM")
		Out_DXFConfig = outfile("./DXFFilterOut.cnv")
		fprintf(Out_DXFConfig "#This is the Layer Conversion File used for\n")
		fprintf(Out_DXFConfig "#importing DXF data into Allegro/APD.\n")
		fprintf(Out_DXFConfig "\n")
		fprintf(Out_DXFConfig "#CLASS!            SUBCLASS!                           DXF_LAYER!\n")
		fprintf(Out_DXFConfig "\n")
		fprintf(Out_DXFConfig "BOARD GEOMETRY!\n")
		fprintf(Out_DXFConfig "                   %s!                            BG_%s!\n" outlineClass outlineClass)
		fprintf(Out_DXFConfig "\n")
		fprintf(Out_DXFConfig "BOARD GEOMETRY!\n")
		fprintf(Out_DXFConfig "                   SILKSCREEN_%s!                  BO_SILKSCREEN_%s!\n" n0 n0)
		fprintf(Out_DXFConfig "\n")
		fprintf(Out_DXFConfig "PACKAGE GEOMETRY!\n")
		fprintf(Out_DXFConfig "                   SILKSCREEN_%s!                  PG_SILKSCREEN_%s!\n" n0 n0)
		fprintf(Out_DXFConfig "REF DES!\n")
		fprintf(Out_DXFConfig "                   SILKSCREEN_%s!                  RE_SILKSCREEN_%s!\n" n0 n0)
		fprintf(Out_DXFConfig "REF DES!\n")
		fprintf(Out_DXFConfig "                   DISPLAY_TOP!                    RE_DISPLAY_TOP!\n")
		fprintf(Out_DXFConfig "\n")
		fprintf(Out_DXFConfig "PIN!\n")
		fprintf(Out_DXFConfig "                   %s!                             PIN_%s!\n" n0 n0)
		fprintf(Out_DXFConfig "\n")
		fprintf(Out_DXFConfig "#END\n")
		close(Out_DXFConfig)

		dxfname = simplifyFilename(strcat(dxfpath pcbname "_" n0 ".dxf"))
		; a2dxf <cnv> <dxf> <brd>: export mechanical data straight to the DXF file.
		; -u MM = millimetre units, -f 14 = DXF R14, -s 0.001 = draw solid-fill
		; shapes filled (a sensible thin fill line for R14 is ignored but required).
		unless(boomflow_QTE_RunBatch("a2dxf" sprintf(nil "a2dxf -u MM -f 14 -s 0.001 \"%s\" \"%s\" \"%s\"" cnvpath dxfname designPath) "a2dxf.log")
			okAll = nil
		)
		deleteFile("./DXFFilterOut.cnv")
	)
	boomflow_QTE_clear_shape()
	axlUIWPrint(nil "------------DXF output done------------")
	okAll
)
)


/* Build temporary shapes outlining every through-hole (for DXF). */
procedure( boomflow_QTE_draw_hole_drlh()
let((cnt saveVis allpins padstack_ x y x_offset y_offset r dia w h)
	pi = 3.141592
	cnt = 0
	saveVis = axlVisibleGet()
	boomflow_QTE_clear_shape()
	boomflow_QTE_unselect_object_drlh()
	axlSetFindFilter(?enabled '(noall pins) ?onButtons '(noall pins))
	allpins = axlGetSelSet(axlAddSelectAll())

	foreach(item allpins
		if(item->isThrough then
			padstack_ = item->definition
			cnt++
			case(padstack_->holeType
				("circle_drill"
					x = nthelem(1 item->xy)
					y = nthelem(2 item->xy)
					x_offset = nthelem(1 padstack_->drillOffset)
					y_offset = nthelem(2 padstack_->drillOffset)
					r = item->rotation
					dia = padstack_->drillDiameter
					boomflow_QTE_draw_circle((x+(x_offset*cos(pi*r/180)-y_offset*sin(pi*r/180))) (y+(x_offset*sin(pi*r/180)+y_offset*cos(pi*r/180))) dia)
					t
				)
				("oval_slot"
					x = nthelem(1 item->xy)
					y = nthelem(2 item->xy)
					x_offset = nthelem(1 padstack_->drillOffset)
					y_offset = nthelem(2 padstack_->drillOffset)
					w = padstack_->drillSizeWidth
					h = padstack_->drillSizeHeight
					r = item->rotation
					boomflow_QTE_draw_oval_slot((x+(x_offset*cos(pi*r/180)-y_offset*sin(pi*r/180))) (y+(x_offset*sin(pi*r/180)+y_offset*cos(pi*r/180))) w h r)
					t
				)
				("rectangle_slot"
					x = nthelem(1 item->xy)
					y = nthelem(2 item->xy)
					x_offset = nthelem(1 padstack_->drillOffset)
					y_offset = nthelem(2 padstack_->drillOffset)
					w = padstack_->drillSizeWidth
					h = padstack_->drillSizeHeight
					r = item->rotation
					boomflow_QTE_draw_rect_slot((x+(x_offset*cos(pi*r/180)-y_offset*sin(pi*r/180))) (y+(x_offset*sin(pi*r/180)+y_offset*cos(pi*r/180))) w h r)
					t
				)
				(t
					x = nthelem(1 item->xy)
					y = nthelem(2 item->xy)
					printf("Warning:%f %f %s\n" x y padstack_->holeType)
				)
			)
		)
	)
	boomflow_QTE_unselect_object_drlh()
	axlVisibleSet(saveVis)
	cnt = 0
)
)


/* Draw an oval (obround) slot outline as a shape. */
procedure( boomflow_QTE_draw_oval_slot(x y w h r)
let((ll ul ur lr mypath myshape)
	ll = ((x+((-w/2)*cos(pi*r/180)-(-(h-w)/2)*sin(pi*r/180))) : (y+(-(w/2)*sin(pi*r/180)+(-(h-w)/2)*cos(pi*r/180))))
	ul = ((x+((-w/2)*cos(pi*r/180)-((h-w)/2)*sin(pi*r/180)))  : (y+((-w/2)*sin(pi*r/180)+((h-w)/2)*cos(pi*r/180))))
	ur = ((x+((w/2)*cos(pi*r/180)-((h-w)/2)*sin(pi*r/180)))   : (y+((w/2)*sin(pi*r/180)+((h-w)/2)*cos(pi*r/180))))
	lr = ((x+((w/2)*cos(pi*r/180)-(-(h-w)/2)*sin(pi*r/180)))  : (y+((w/2)*sin(pi*r/180)+(-(h-w)/2)*cos(pi*r/180))))

	mypath = axlPathStart(list(ll))
	mypath = axlPathLine(mypath, 0.0, ul)
	mypath = axlPathArcAngle(mypath, 0.0, ur, t, 180)
	mypath = axlPathLine(mypath, 0.0, lr)
	mypath = axlPathArcAngle(mypath, 0.0, ll, t, 180)
	myshape = axlDBCreateOpenShape(mypath, t, "REF DES/DISPLAY_TOP", nil)
	axlDBCreateCloseShape(myshape)
)
)


/* Draw a rectangular slot outline as a shape. */
procedure( boomflow_QTE_draw_rect_slot(x y w h r)
let((ll ul ur lr mypath myshape)
	ll = ((x+((-w/2)*cos(pi*r/180)-(-h/2)*sin(pi*r/180))) : (y+(-(w/2)*sin(pi*r/180)+(-h/2)*cos(pi*r/180))))
	ul = ((x+((-w/2)*cos(pi*r/180)-(h/2)*sin(pi*r/180)))  : (y+((-w/2)*sin(pi*r/180)+(h/2)*cos(pi*r/180))))
	ur = ((x+((w/2)*cos(pi*r/180)-(h/2)*sin(pi*r/180)))   : (y+((w/2)*sin(pi*r/180)+(h/2)*cos(pi*r/180))))
	lr = ((x+((w/2)*cos(pi*r/180)-(-h/2)*sin(pi*r/180)))  : (y+((w/2)*sin(pi*r/180)+(-h/2)*cos(pi*r/180))))
	mypath = axlPathStart(list(ll))
	mypath = axlPathLine(mypath, 0.0, ul)
	mypath = axlPathLine(mypath, 0.0, ur)
	mypath = axlPathLine(mypath, 0.0, lr)
	mypath = axlPathLine(mypath, 0.0, ll)
	myshape = axlDBCreateOpenShape(mypath, t, "REF DES/DISPLAY_TOP", nil)
	axlDBCreateCloseShape(myshape)
)
)


/* Delete the temporary hole-outline shapes from REF DES/DISPLAY_TOP. */
procedure( boomflow_QTE_clear_shape()
let((saveVisx)
	boomflow_QTE_unselect_object_drlh()
	saveVisx = axlVisibleGet()
	axlVisibleDesign(nil)
	axlVisibleLayer("REF DES/DISPLAY_TOP" t)
	axlSetFindFilter(?enabled '(noall shapes) ?onButtons '(noall shapes))
	axlAddSelectAll()
	axlDeleteObject(axlGetSelSet())
	axlVisibleSet(saveVisx)
)
)


/* Clear the current selection set used by the hole helpers. */
procedure( boomflow_QTE_unselect_object_drlh()
let((allsel)
	axlSetFindFilter(?enabled '(noall shapes pins vias text) ?onButtons '(noall shapes pins vias text))
	allsel = axlGetSelSet(axlAddSelectAll())
	axlClearSelSet()

	axlSetFindFilter(?enabled '(noall symbols) ?onButtons '(noall symbols))
	allsel = axlGetSelSet(axlAddSelectAll())
	axlClearSelSet()
)
)


/* Draw a circular hole outline as a shape. */
procedure( boomflow_QTE_draw_circle(x y dia)
let((mycirpath)
	mycirpath = axlPathStartCircle((list x:y dia/2), 0)
	axlDBCreateCloseShape(axlDBCreateOpenShape(mycirpath, t, "REF DES/DISPLAY_TOP", nil))
)
)


/* Queue the save + silent batch export as a SECOND replayed script.
 *
 * axlShell("replay <file>") only QUEUES the script's commands onto Allegro's
 * command stream; they execute AFTER the current SKILL evaluation returns (the
 * same deferred behaviour the original tool relied on). boomflow_QTE_AddDrill
 * drives the interactive ncdrill forms through exactly that mechanism, so the
 * drill table is not actually placed until this evaluation has ended.
 *
 * The artwork / NC / PDF / DXF / IPC engines (axlRunBatchDBProgram) run
 * SYNCHRONOUSLY. If they were called in-line they would execute BEFORE the queued
 * drill forms, so the legend would be missing from the Gerber drill film and the
 * form replay would then fail ("Command not found: fillin yes"). Emitting the
 * save + batch steps here as `skill ...` lines in their OWN replay - queued right
 * after the AddDrill replay - makes the command stream run in order:
 *   drill forms -> set noconfirm -> save -> batch exports.
 *
 * `set noconfirm` is emitted in THIS second script (after the drill forms) so it
 * never suppresses the drill "assign symbols" confirmer, which is answered by the
 * form's own `fillin yes`, while still silencing the overwrite dialog that the
 * save and the artwork engine's re-save would otherwise pop. */
procedure( boomflow_QTE_QueueDeferredBatch(pcbname artpath asmpath smtpath dxfdir pdffile placename htmlname csvname ipcname outlineClass lineWidthMil doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
let((port)
	port = outfile("./scr_batch.scr")
	fprintf(port "# Allegro script \n")
	fprintf(port "version 17.2 \n\n")
	; Commit this board's CAM directory BEFORE SetGerber/axlfcreate creates the
	; film records. This mirrors the original working QuickToExport flow and
	; prevents newly generated film records from inheriting a stale ads_sdart such
	; as a previous board's *_SMT directory.
	fprintf(port "unset noconfirm\n")
	fprintf(port "set ads_sdart %s\n" artpath)
	fprintf(port "skill boomflow_QTE_SetArtworkDir(\"%s\")\n" artpath)
	boomflow_QTE_WriteOutputDirReplay(port artpath)
	when(doSetGerber
		fprintf(port "skill errset(boomflow_QTE_SetGerber(axlMKSConvert(%L \"mil\") \"%s\") t)\n" lineWidthMil outlineClass)
	)
	; silence the overwrite confirmer for the save below and the artwork re-save
	fprintf(port "set noconfirm\n")
	; persist the freshly placed drill table (and any artwork films) before the
	; batch engines read the .brd from disk
	fprintf(port "skill errset(axlSaveDesign() t)\n")
	when(doGerber
		fprintf(port "set ads_sdart %s\n" artpath)
		fprintf(port "skill boomflow_QTE_SetArtworkDir(\"%s\")\n" artpath)
		boomflow_QTE_WriteOutputDirReplay(port artpath)
		fprintf(port "skill errset(boomflow_QTE_CreateGerber(\"%s\" \"%s\") t)\n" artpath pcbname)
	)
	when(doAsm
		fprintf(port "set ads_sdart %s\n" asmpath)
		fprintf(port "skill boomflow_QTE_SetArtworkDir(\"%s\")\n" asmpath)
		boomflow_QTE_WriteOutputDirReplay(port asmpath)
		fprintf(port "skill errset(boomflow_QTE_CreateAsm(\"%s\") t)\n" asmpath)
	)
	when(doSmt
		fprintf(port "set ads_sdart %s\n" smtpath)
		fprintf(port "skill boomflow_QTE_SetArtworkDir(\"%s\")\n" smtpath)
		boomflow_QTE_WriteOutputDirReplay(port smtpath)
		fprintf(port "skill errset(boomflow_QTE_Createsmt(\"%s\" \"%s\" \"%s\" \"%s\" \"%s\") t)\n" placename smtpath htmlname csvname pcbname)
	)
	when(doPdf
		fprintf(port "skill errset(boomflow_QTE_CreatePdf(\"%s\") t)\n" pdffile)
	)
	when(doDxf
		fprintf(port "skill errset(boomflow_QTE_CreateDxf(\"%s\" \"%s\" \"%s\") t)\n" pcbname dxfdir outlineClass)
	)
	when(doIpc
		fprintf(port "skill errset(boomflow_QTE_CreateIpc(\"%s\") t)\n" ipcname)
	)
	; do not leave this session-global preference behind for the next board
	fprintf(port "unset ads_sdart\n")
	fprintf(port "skill boomflow_QTE_ClearArtworkDir()\n")
	fprintf(port "skill printf(\">>QuickExport: deferred batch export finished for %s.\\n\")\n" pcbname)
	; restore the default (confirmers on) so a later drill replay in the same
	; Allegro session is not left with noconfirm enabled
	fprintf(port "unset noconfirm\n")
	close(port)
	axlShell("replay ./scr_batch.scr")
	deleteFile("./scr_batch.scr")
	t
)
)


/* Bridge entry point.
 * outlineClass : "OUTLINE" or "DESIGN_OUTLINE"
 * lineWidthMil : default Gerber line width in mils (e.g. 6)
 * doDrill ... doIpc : t/nil flags selecting which steps to run.
 * Returns t on success, "QUICK_EXPORT_FAILED:<message>" on error.
 */
procedure( boomflow_QuickExport_Run(outlineClass lineWidthMil doDrill doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
let((pcbname artname asmname smtname dxfnameDir pdfnameDir outputpath artpath asmpath smtpath dxfpath pdfpath csvname htmlname ipcname placename dxfdir pdffile)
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

	when(stringp(lineWidthMil)
		lineWidthMil = atof(lineWidthMil)
	)
	unless(numberp(lineWidthMil) && lineWidthMil > 0.0
		lineWidthMil = 6.0
	)

	unless(doDrill || doSetGerber || doGerber || doAsm || doSmt || doPdf || doDxf || doIpc
		return("QUICK_EXPORT_FAILED:No export steps selected.")
	)

	pcbname = axlCurrentDesign()
	unless(pcbname
		return("QUICK_EXPORT_FAILED:Unable to read the current design name.")
	)
	; axlCurrentDesign() may return a full path; reduce it to a bare base name
	; (no directory, no extension) for building Output/<pcb>_* directory and file
	; names. The export steps obtain the real design path via boomflow_QTE_DesignPath.
	pcbname = car(parseString(pcbname "\r\n"))
	pcbname = axlOSSlash(pcbname)
	when(rexMatchp("/" pcbname)
		pcbname = car(last(parseString(pcbname "/")))
	)
	; strip only a trailing board extension (keep any other dots in the name). The
	; Allegro SKILL rexReplace is rexReplace(source replacement index) operating on
	; the most recently rexCompile'd pattern, so compile the extension pattern first
	; (index 0 = replace all matches).
	rexCompile("\\.\\(brd\\|mcm\\|sip\\)$")
	pcbname = rexReplace(pcbname "" 0)
	when(!stringp(pcbname) || pcbname == ""
		return("QUICK_EXPORT_FAILED:Unable to read the current design name.")
	)

	; Cadence manufacturing batch commands keep state under ./LogFile; stale files
	; from a previous board can pull artwork/nctape output back to the old path.
	; Clear it before any drill, film setup or export command runs.
	boomflow_QTE_ClearLogFile()

	; NOTE: `set noconfirm` is deliberately NOT set here. It suppresses the
	; "auto-generate symbols?" confirmer that the drill-table form replay answers
	; with `fillin yes`; with it active before that replay the confirmer never
	; appears and `fillin yes` errors ("Command not found: fillin yes"), leaving the
	; Drill Customization form stuck open. The synchronous (no-drill) path sets it
	; locally before saving; the drill path emits it inside the deferred batch
	; script, AFTER the drill forms have run.

	; build the Output/ directory tree, mirroring the original tool
	artname = strcat(pcbname "_CAM")
	asmname = strcat(pcbname "_ASM")
	smtname = strcat(pcbname "_SMT")
	dxfnameDir = strcat(pcbname "_DXF")
	pdfnameDir = strcat(pcbname "_PDF")

	outputpath = "Output"
	artpath = strcat(outputpath "/" artname)
	asmpath = strcat(outputpath "/" asmname)
	smtpath = strcat(outputpath "/" smtname)
	dxfpath = strcat(outputpath "/" dxfnameDir)
	pdfpath = strcat(outputpath "/" pdfnameDir)

	createDir(outputpath)
	createDir(artpath)
	createDir(asmpath)
	createDir(smtpath)
	createDir(dxfpath)
	createDir(pdfpath)

	; Start every run from this board's CAM directory. ads_sdart is a persistent
	; Allegro user preference and can otherwise retain a previous board/step path
	; such as Camera_IMX294_M43_SMT.
	boomflow_QTE_SetArtworkDir(artpath)

	csvname = strcat(smtpath "/" pcbname ".csv")
	htmlname = strcat(smtpath "/" pcbname ".html")
	ipcname = strcat(artpath "/" pcbname ".ipc")
	placename = strcat(smtpath "/" pcbname ".txt")
	dxfdir = strcat(dxfpath "/")
	pdffile = strcat(pdfpath "/" pcbname ".pdf")

	; --- Step runner --------------------------------------------------------
	; boomflow_QTE_AddDrill places the NC legend by driving the interactive ncdrill
	; forms through axlShell("replay ..."), which only QUEUES its commands; they run
	; after this evaluation returns. The export engines (axlRunBatchDBProgram) run
	; SYNCHRONOUSLY. Mixing them in one evaluation makes the batch run BEFORE the
	; queued drill forms, so the legend is missing from the Gerber drill film and the
	; form replay then fails ("Command not found: fillin yes"). When a drill table is
	; requested we therefore queue BOTH the drill forms and the save+batch as replayed
	; scripts so they run in order; otherwise we run the batch synchronously and
	; report per-step status to the caller.
	if(doDrill then
		; ---- Deferred path: the drill table needs the interactive ncdrill forms ----
		; SetGerber is intentionally deferred into scr_batch.scr. The original tool
		; commits ads_sdart through prfedit BEFORE creating artwork film records;
		; doing SetGerber here would create films while the previous board's output
		; preference may still be active.
		; Queue the drill symbol / legend / parameter form replay.
		unless(errset(boomflow_QTE_AddDrill() t)
			return("QUICK_EXPORT_FAILED:Add drill table step failed in Allegro.")
		)
		; Queue the save + silent batch export as a SECOND replay so it runs AFTER the
		; drill table has actually been placed (see boomflow_QTE_QueueDeferredBatch).
		boomflow_QTE_QueueDeferredBatch(pcbname artpath asmpath smtpath dxfdir pdffile placename htmlname csvname ipcname outlineClass lineWidthMil doSetGerber doGerber doAsm doSmt doPdf doDxf doIpc)
		printf(">>QuickExport: drill table + export queued for %s (outline=%s, width=%L mil).\n" pcbname outlineClass lineWidthMil)
		t
	else
		; ---- Synchronous path: no design-editing drill step ----
		; No interactive drill form runs on this path, so it is safe to suppress
		; confirmation pop-ups (e.g. the "overwrite existing file?" dialog that
		; axlSaveDesign / the artwork engine would otherwise raise and that would
		; block the bridge thread).
		errset(axlShell("set noconfirm") t)
		when(doSetGerber
			unless(errset(boomflow_QTE_SetGerber(axlMKSConvert(lineWidthMil "mil") outlineClass) t)
				return("QUICK_EXPORT_FAILED:Set Gerber films step failed in Allegro.")
			)
		)
		; SetGerber edits the in-memory design (artwork films); persist before export.
		when(doSetGerber && (doGerber || doAsm || doSmt || doPdf || doDxf || doIpc)
			errset(axlSaveDesign() t)
		)
		when(doGerber
			unless(car(errset(boomflow_QTE_CreateGerber(artpath pcbname) t))
				return("QUICK_EXPORT_FAILED:Create Gerber step failed in Allegro.")
			)
		)
		when(doAsm
			unless(car(errset(boomflow_QTE_CreateAsm(asmpath) t))
				return("QUICK_EXPORT_FAILED:Create assembly step failed in Allegro.")
			)
		)
		when(doSmt
			unless(car(errset(boomflow_QTE_Createsmt(placename smtpath htmlname csvname pcbname) t))
				return("QUICK_EXPORT_FAILED:Create SMT step failed in Allegro.")
			)
		)
		when(doPdf
			unless(car(errset(boomflow_QTE_CreatePdf(pdffile) t))
				return("QUICK_EXPORT_FAILED:Create PDF step failed in Allegro.")
			)
		)
		when(doDxf
			unless(car(errset(boomflow_QTE_CreateDxf(pcbname dxfdir outlineClass) t))
				return("QUICK_EXPORT_FAILED:Create DXF step failed in Allegro.")
			)
		)
		when(doIpc
			unless(car(errset(boomflow_QTE_CreateIpc(ipcname) t))
				return("QUICK_EXPORT_FAILED:Create IPC step failed in Allegro.")
			)
		)
		; Clear the session output preference so a later board cannot inherit this
		; run's CAM/SMT/ASM directory.
		boomflow_QTE_ClearArtworkDir()
		errset(axlShell("unset ads_sdart") t)
		printf(">>QuickExport: export finished for %s (outline=%s, width=%L mil).\n" pcbname outlineClass lineWidthMil)
		t
	)
)
)
