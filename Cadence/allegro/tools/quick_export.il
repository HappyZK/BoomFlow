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
 */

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
	filmname = sprintf(nil "PAST_TOP")
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) list(bgOutline "BOARD GEOMETRY/CUTOUT" "PIN/PASTEMASK_TOP" "PACKAGE GEOMETRY/PASTEMASK_TOP"))
	filmname = sprintf(nil "PAST_BOTTOM")
	axlfcreate(filmname list(0 0 0 cur_unwidth 0 1 0 0 0 0 0 0 1) list(bgOutline "BOARD GEOMETRY/CUTOUT" "PIN/PASTEMASK_BOTTOM" "PACKAGE GEOMETRY/PASTEMASK_BOTTOM"))

	axlUIWPrint(nil "------------Gerber films created------------")
)
)


/* Add the NC drill legend table to the design. */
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
	fprintf(Scr_Port "FORM nc_parameters done\n")

	close(Scr_Port)
	axlShell("replay ./scr_file.scr")
	deleteFile("./scr_file.scr")
	axlUIWPrint(nil "------------NC drill legend done------------")
)
)


/* Generate the Gerber artwork, NC drill and NC route files. */
procedure( boomflow_QTE_CreateGerber(artpath pcbname)
let((Scr_Port unuse_file)
	n0 = artpath
	foreach(n1 setof(x0 getDirFiles(n0) isFile(strcat(n0 "/" x0)) && isWritable(strcat(n0 "/" x0)))
		deleteFile(strcat(n0 "/" n1))
	)

	Scr_Port = outfile("./scr_file.scr")
	fprintf(Scr_Port "version 17.2\n")
	fprintf(Scr_Port "\n")

	; NC drill parameters
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "ncdrill param \n")
	fprintf(Scr_Port "setwindow form.nc_parameters\n")
	fprintf(Scr_Port "FORM nc_parameters integer_places 5\n")
	fprintf(Scr_Port "FORM nc_parameters decimal_places 5\n")
	fprintf(Scr_Port "FORM nc_parameters enhanced_format YES")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "FORM nc_parameters done\n")

	axlSetVariable("ads_sdart" artpath)
	; set the artwork output directory
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "enved\n")
	fprintf(Scr_Port "setwindow form.prfedit\n")
	fprintf(Scr_Port "FORM prfedit ads_sdart %s\n" artpath)
	fprintf(Scr_Port "FORM prfedit done \n")

	; DRC / database check
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "dbdoctor\n")
	fprintf(Scr_Port "setwindow form.dbdoctor_allegro\n")
	fprintf(Scr_Port "FORM dbdoctor_allegro drc YES\n")
	fprintf(Scr_Port "FORM dbdoctor_allegro shapes YES\n")
	fprintf(Scr_Port "FORM dbdoctor_allegro execute\n")
	fprintf(Scr_Port "FORM dbdoctor_allegro close\n")

	; build aperture wheel
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "artwork \n")
	fprintf(Scr_Port "FORM film_control apertures  \n")
	fprintf(Scr_Port "setwindow form.apt_wheels\n")
	fprintf(Scr_Port "FORM apt_wheels 1 delete  \n")
	fprintf(Scr_Port "FORM apt_wheels add_wheel  \n")
	fprintf(Scr_Port "FORM apt_wheels 1 edit\n")
	fprintf(Scr_Port "setwindow form.apt_stations\n")
	fprintf(Scr_Port "FORM apt_stations auto With Rotation \n")
	fprintf(Scr_Port "FORM apt_stations sort By Station \n")
	fprintf(Scr_Port "FORM apt_stations apt_done  \n")
	fprintf(Scr_Port "setwindow form.apt_wheels\n")
	fprintf(Scr_Port "FORM apt_wheels done\n")

	; 5:5 precision
	fprintf(Scr_Port "FORM film_control general_parameters\n")
	fprintf(Scr_Port "FORM film_control format_int_places 5\n")
	fprintf(Scr_Port "FORM film_control format_dec_places 5\n")

	; select films and create artwork
	fprintf(Scr_Port "FORM film_control film_control  \n")
	fprintf(Scr_Port "FORM film_control select_all  \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL NO' ALL \n")
	fprintf(Scr_Port "FORM film_control filmtree  ALL \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL NO' ADT \n")
	fprintf(Scr_Port "FORM film_control filmtree  ADT \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL NO' ADB \n")
	fprintf(Scr_Port "FORM film_control filmtree  ADB \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL NO' PAST_TOP \n")
	fprintf(Scr_Port "FORM film_control filmtree  PAST_TOP \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL NO' PAST_BOTTOM \n")
	fprintf(Scr_Port "FORM film_control filmtree  PAST_BOTTOM \n")
	fprintf(Scr_Port "FORM film_control database_check YES \n")
	fprintf(Scr_Port "FORM film_control create  \n")
	fprintf(Scr_Port "FORM film_control ok\n")

	; NC drill symbols
	fprintf(Scr_Port "ncdrill customization \n")
	fprintf(Scr_Port "generaledit \n")
	fprintf(Scr_Port "setwindow form.nc_drillcustomization\n")
	fprintf(Scr_Port "FORM nc_drillcustomization auto_symbols  \n")
	fprintf(Scr_Port "fillin yes \n")
	fprintf(Scr_Port "FORM nc_drillcustomization done  \n")
	fprintf(Scr_Port "fillin yes \n")
	; NC drill output
	fprintf(Scr_Port "nctape_full\n")
	fprintf(Scr_Port "setwindow form.nc_drill\n")
	fprintf(Scr_Port "FORM nc_drill increasing_order YES  \n")
	fprintf(Scr_Port "FORM nc_drill auto_tool_select YES  \n")
	fprintf(Scr_Port "FORM nc_drill separate_tapes NO  \n")
	fprintf(Scr_Port "FORM nc_drill repeat_codes YES  \n")
	fprintf(Scr_Port "FORM nc_drill optimize YES  \n")
	fprintf(Scr_Port "FORM nc_drill layer_pair_drilling YES  \n")
	fprintf(Scr_Port "FORM nc_drill backdrill_drilling NO  \n")
	fprintf(Scr_Port "FORM nc_drill execute  \n")
	fprintf(Scr_Port "FORM nc_drill close  \n")
	; NC route output
	fprintf(Scr_Port "ncroute\n")
	fprintf(Scr_Port "setwindow form.nc_route\n")
	fprintf(Scr_Port "FORM nc_route execute\n")
	fprintf(Scr_Port "FORM nc_route close\n")

	fprintf(Scr_Port "setwindow text  \n")
	fprintf(Scr_Port "close   \n")

	close(Scr_Port)
	axlShell("replay ./scr_file.scr")
	deleteFile("./scr_file.scr")

	; remove intermediate text files
	unuse_file = strcat("./" artpath "./art_aper.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" artpath "./art_param.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" artpath "./nc_param.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" artpath "./$.art,1") deleteFile(unuse_file)
	unuse_file = strcat("./" artpath "./" pcbname ".txt,1") deleteFile(unuse_file)

	axlUIWPrint(nil "------------Gerber output done------------")
)
)


/* Generate the SMT paste artwork, placement file and condensed BOM. */
procedure( boomflow_QTE_Createsmt(filepath smtpath htmlpath csvpath pcbname)
let((Scr_Port unuse_file)
	n0 = smtpath
	foreach(n1 setof(x0 getDirFiles(n0) isFile(strcat(n0 "/" x0)) && isWritable(strcat(n0 "/" x0)))
		deleteFile(strcat(n0 "/" n1))
	)

	unuse_file = strcat("./" smtpath "./art_aper.txt") deleteFile(unuse_file)
	unuse_file = strcat("./" smtpath "./art_param.txt") deleteFile(unuse_file)

	Scr_Port = outfile("./scr_smt.scr")
	fprintf(Scr_Port "version 17.2\n")
	fprintf(Scr_Port "\n")

	axlSetVariable("ads_sdart" smtpath)
	; set the output directory
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "enved\n")
	fprintf(Scr_Port "setwindow form.prfedit\n")
	fprintf(Scr_Port "FORM prfedit ads_sdart %s\n" smtpath)
	fprintf(Scr_Port "FORM prfedit done \n")

	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "artwork \n")
	fprintf(Scr_Port "FORM film_control film_control  \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL YES' PAST_TOP \n")
	fprintf(Scr_Port "FORM film_control filmtree  PAST_TOP \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL YES' PAST_BOTTOM \n")
	fprintf(Scr_Port "FORM film_control filmtree  PAST_BOTTOM \n")

	fprintf(Scr_Port "FORM film_control apertures  \n")
	fprintf(Scr_Port "setwindow form.apt_wheels\n")
	fprintf(Scr_Port "FORM apt_wheels 1 delete  \n")
	fprintf(Scr_Port "FORM apt_wheels add_wheel  \n")
	fprintf(Scr_Port "FORM apt_wheels 1 edit\n")
	fprintf(Scr_Port "setwindow form.apt_stations\n")
	fprintf(Scr_Port "FORM apt_stations auto With Rotation \n")
	fprintf(Scr_Port "FORM apt_stations sort By Station \n")
	fprintf(Scr_Port "FORM apt_stations apt_done  \n")
	fprintf(Scr_Port "setwindow form.apt_wheels\n")
	fprintf(Scr_Port "FORM apt_wheels done\n")

	; 5:5 precision
	fprintf(Scr_Port "FORM film_control general_parameters\n")
	fprintf(Scr_Port "FORM film_control format_int_places 5\n")
	fprintf(Scr_Port "FORM film_control format_dec_places 5\n")

	fprintf(Scr_Port "FORM film_control film_control  \n")
	fprintf(Scr_Port "FORM film_control create  \n")
	fprintf(Scr_Port "FORM film_control ok\n")

	; placement text
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "plctxt out\n")
	fprintf(Scr_Port "setwindow form.plctxt\n")
	fprintf(Scr_Port "FORM plctxt body_center YES \n")
	fprintf(Scr_Port "FORM plctxt filename %s\n" filepath)
	fprintf(Scr_Port "FORM plctxt execute \n")
	fprintf(Scr_Port "FORM plctxt cancel\n")
	fprintf(Scr_Port "setwindow pcb\n")

	; condensed BOM, html
	fprintf(Scr_Port "generaledit \n")
	fprintf(Scr_Port "reports \n")
	fprintf(Scr_Port "QtSignal StdRep StdRepAvailableReports itemDoubleClicked 'Bill of Material Report (Condensed)'\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepOutputFile editingFinished %s\n" htmlpath)
	fprintf(Scr_Port "QtSignal StdRep StdRepWriteBox clicked true\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepDisplayBox clicked false\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepGenerateButton clicked\n")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepCloseButton clicked\n")
	fprintf(Scr_Port "setwindow pcb\n")

	; condensed BOM, csv
	fprintf(Scr_Port "generaledit \n")
	fprintf(Scr_Port "reports \n")
	fprintf(Scr_Port "QtSignal StdRep StdRepAvailableReports itemDoubleClicked 'Bill of Material Report (Condensed)'\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepOutputFile editingFinished %s\n" csvpath)
	fprintf(Scr_Port "QtSignal StdRep StdRepWriteBox clicked true\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepDisplayBox clicked false\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepGenerateButton clicked\n")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "QtSignal StdRep StdRepCloseButton clicked\n")
	fprintf(Scr_Port "setwindow pcb\n")

	fprintf(Scr_Port "setwindow text  \n")
	fprintf(Scr_Port "close   \n")
	close(Scr_Port)
	axlShell("replay ./scr_smt.scr")
	deleteFile("./scr_smt.scr")

	unuse_file = strcat("./" smtpath "./art_aper.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" smtpath "./art_param.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" smtpath "./PAST_TOP.art,1") deleteFile(unuse_file)
	unuse_file = strcat("./" smtpath "./PAST_BOTTOM.art,1") deleteFile(unuse_file)
	unuse_file = strcat("./" smtpath "./" pcbname ".txt,1") deleteFile(unuse_file)

	axlUIWPrint(nil "------------SMT output done------------")
)
)


/* Generate the assembly drawing artwork (ADT / ADB). */
procedure( boomflow_QTE_CreateAsm(asmpath)
let((Scr_Port unuse_file)
	n0 = asmpath
	foreach(n1 setof(x0 getDirFiles(n0) isFile(strcat(n0 "/" x0)) && isWritable(strcat(n0 "/" x0)))
		deleteFile(strcat(n0 "/" n1))
	)

	Scr_Port = outfile("./scr_asm.scr")
	fprintf(Scr_Port "version 17.2\n")
	fprintf(Scr_Port "\n")

	axlSetVariable("ads_sdart" asmpath)
	; set the output directory
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "enved\n")
	fprintf(Scr_Port "setwindow form.prfedit\n")
	fprintf(Scr_Port "FORM prfedit ads_sdart %s\n" asmpath)
	fprintf(Scr_Port "FORM prfedit done \n")

	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "artwork \n")
	fprintf(Scr_Port "FORM film_control film_control  \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL YES' ADT \n")
	fprintf(Scr_Port "FORM film_control filmtree  ADT \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL YES' ADB \n")
	fprintf(Scr_Port "FORM film_control filmtree  ADB \n")

	fprintf(Scr_Port "FORM film_control apertures  \n")
	fprintf(Scr_Port "setwindow form.apt_wheels\n")
	fprintf(Scr_Port "FORM apt_wheels 1 delete  \n")
	fprintf(Scr_Port "FORM apt_wheels add_wheel  \n")
	fprintf(Scr_Port "FORM apt_wheels 1 edit\n")
	fprintf(Scr_Port "setwindow form.apt_stations\n")
	fprintf(Scr_Port "FORM apt_stations auto With Rotation \n")
	fprintf(Scr_Port "FORM apt_stations sort By Station \n")
	fprintf(Scr_Port "FORM apt_stations apt_done  \n")
	fprintf(Scr_Port "setwindow form.apt_wheels\n")
	fprintf(Scr_Port "FORM apt_wheels done\n")

	; 5:5 precision
	fprintf(Scr_Port "FORM film_control general_parameters\n")
	fprintf(Scr_Port "FORM film_control format_int_places 5\n")
	fprintf(Scr_Port "FORM film_control format_dec_places 5\n")

	fprintf(Scr_Port "FORM film_control film_control  \n")
	fprintf(Scr_Port "FORM film_control create  \n")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "FORM film_control ok\n")
	fprintf(Scr_Port "setwindow pcb\n")

	fprintf(Scr_Port "setwindow text  \n")
	fprintf(Scr_Port "close   \n")

	close(Scr_Port)
	axlShell("replay ./scr_asm.scr")
	deleteFile("./scr_asm.scr")

	unuse_file = strcat("./" asmpath "./art_aper.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" asmpath "./art_param.txt,1") deleteFile(unuse_file)
	unuse_file = strcat("./" asmpath "./ADT.art,1") deleteFile(unuse_file)
	unuse_file = strcat("./" asmpath "./ADB.art,1") deleteFile(unuse_file)

	axlUIWPrint(nil "------------Assembly output done------------")
)
)


/* Generate the IPC-356 netlist at the given path. */
procedure( boomflow_QTE_CreateIpc(filepath)
let((Scr_Port filename)
	filename = simplifyFilename(filepath)
	deleteFile(filepath)
	Scr_Port = outfile("./scr_ipc.scr")
	fprintf(Scr_Port "version 17.2\n")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "ipc356 out\n")
	fprintf(Scr_Port "setwindow form.ipc356\n")
	fprintf(Scr_Port "FORM ipc356 browse1\n")
	fprintf(Scr_Port "fillin \"%s\"\n" filename)
	fprintf(Scr_Port "FORM ipc356 run  \n")
	fprintf(Scr_Port "FORM ipc356 close\n")
	fprintf(Scr_Port "setwindow pcb\n")

	close(Scr_Port)
	axlShell("replay ./scr_ipc.scr")
	deleteFile("./scr_ipc.scr")
	axlUIWPrint(nil "------------IPC netlist done------------")
)
)


/* Generate the PDF assembly drawing at the given path. */
procedure( boomflow_QTE_CreatePdf(filepath)
let((Scr_Port)
	Scr_Port = outfile("./scr_createassy.scr")
	fprintf(Scr_Port "version 17.2\n")
	fprintf(Scr_Port "\n")
	fprintf(Scr_Port "setwindow pcb\n")
	fprintf(Scr_Port "generaledit\n")
	fprintf(Scr_Port "pdf out\n")
	fprintf(Scr_Port "setwindow form.pdf_out \n")
	fprintf(Scr_Port "FORM pdf_out pin_related NO  \n")
	fprintf(Scr_Port "FORM pdf_out artwork  \n")
	fprintf(Scr_Port "setwindow form.film_control \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL YES' ADB \n")
	fprintf(Scr_Port "FORM film_control filmtree  ADB  \n")
	fprintf(Scr_Port "FORM film_control mirror YES  \n")
	fprintf(Scr_Port "FORM film_control ok \n")

	fprintf(Scr_Port "setwindow pcb \n")
	fprintf(Scr_Port "generaledit \n")
	fprintf(Scr_Port "setwindow form.pdf_out \n")
	fprintf(Scr_Port "FORM pdf_out doc_open NO  \n")
	fprintf(Scr_Port "FORM pdf_out black_white NO \n")
	fprintf(Scr_Port "FORM pdf_out meta_data NO  \n")
	fprintf(Scr_Port "FORM pdf_out pad_filled YES  \n")
	fprintf(Scr_Port "FORM pdf_out fill_shapes YES  \n")
	fprintf(Scr_Port "FORM pdf_out hole_filtered NO  \n")

	fprintf(Scr_Port "FORM pdf_out selectall  \n")

	fprintf(Scr_Port "FORM pdf_out filename %s\n" filepath)
	fprintf(Scr_Port "FORM pdf_out export  \n")

	fprintf(Scr_Port "FORM pdf_out artwork  \n")
	fprintf(Scr_Port "setwindow form.film_control \n")
	fprintf(Scr_Port "FORM film_control filmtree 'MULTISEL YES' ADB \n")
	fprintf(Scr_Port "FORM film_control filmtree  ADB  \n")
	fprintf(Scr_Port "FORM film_control mirror NO \n")
	fprintf(Scr_Port "FORM film_control ok \n")
	fprintf(Scr_Port "FORM pdf_out cancel \n")
	fprintf(Scr_Port "setwindow pcb \n")
	close(Scr_Port)
	axlShell("replay ./scr_createassy.scr")
	deleteFile("./scr_createassy.scr")

	axlUIWPrint(nil "------------PDF assembly drawing done------------")
)
)


/* Generate the DXF (top + bottom) including drilled-hole outlines. */
procedure( boomflow_QTE_CreateDxf(pcbname dxfpath outlineClass)
let((Out_DXFConfig dxfname cnvpath dxf_Port unuse_file)
	n0 = dxfpath
	foreach(n1 setof(x0 getDirFiles(n0) isFile(strcat(n0 "/" x0)) && isWritable(strcat(n0 "/" x0)))
		deleteFile(strcat(n0 "/" n1))
	)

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
		dxf_Port = outfile("./dxf_Port.scr")
		fprintf(dxf_Port "version 17.2\n")
		fprintf(dxf_Port "setwindow pcb\n")
		fprintf(dxf_Port "generaledit\n")
		fprintf(dxf_Port "dxf out\n")
		fprintf(dxf_Port "setwindow form.dxf_out\n")
		fprintf(dxf_Port "FORM dxf_out browsedxf \n")
		fprintf(dxf_Port "fillin \"%s\"\n" dxfname)
		fprintf(dxf_Port "FORM dxf_out units MM \n")
		fprintf(dxf_Port "FORM dxf_out browselayer \n")
		fprintf(dxf_Port "fillin \"%s\"\n" cnvpath)
		fprintf(dxf_Port "FORM dxf_out execute \n")
		fprintf(dxf_Port "FORM dxf_out close\n")
		fprintf(dxf_Port "setwindow pcb\n")
		close(dxf_Port)
		axlShell("replay ./dxf_Port.scr")
		deleteFile("./dxf_Port.scr")
		deleteFile("./DXFFilterOut.cnv")

		unuse_file = strcat("./" dxfpath "./" pcbname "_TOP.dxf,1") deleteFile(unuse_file)
		unuse_file = strcat("./" dxfpath "./" pcbname "_BOTTOM.dxf,1") deleteFile(unuse_file)
	)
	boomflow_QTE_clear_shape()
	axlUIWPrint(nil "------------DXF output done------------")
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

	axlSetVariable("ads_sdart" artpath)

	csvname = strcat("./" smtpath "./" pcbname ".csv")
	htmlname = strcat("./" smtpath "./" pcbname ".html")
	ipcname = strcat("./" artpath "./" pcbname ".ipc")
	placename = strcat("./" smtpath "./" pcbname ".txt")
	dxfdir = strcat("./" dxfpath "./")
	pdffile = strcat("./" pdfpath "./" pcbname ".pdf")

	; run the enabled steps in order, stopping at the first failure
	when(doDrill
		unless(errset(boomflow_QTE_AddDrill() t)
			return("QUICK_EXPORT_FAILED:Add drill table step failed in Allegro.")
		)
	)
	when(doSetGerber
		unless(errset(boomflow_QTE_SetGerber(axlMKSConvert(lineWidthMil "mil") outlineClass) t)
			return("QUICK_EXPORT_FAILED:Set Gerber films step failed in Allegro.")
		)
	)
	when(doGerber
		unless(errset(boomflow_QTE_CreateGerber(artpath pcbname) t)
			return("QUICK_EXPORT_FAILED:Create Gerber step failed in Allegro.")
		)
	)
	when(doAsm
		unless(errset(boomflow_QTE_CreateAsm(asmpath) t)
			return("QUICK_EXPORT_FAILED:Create assembly step failed in Allegro.")
		)
	)
	when(doSmt
		unless(errset(boomflow_QTE_Createsmt(placename smtpath htmlname csvname pcbname) t)
			return("QUICK_EXPORT_FAILED:Create SMT step failed in Allegro.")
		)
	)
	when(doPdf
		unless(errset(boomflow_QTE_CreatePdf(pdffile) t)
			return("QUICK_EXPORT_FAILED:Create PDF step failed in Allegro.")
		)
	)
	when(doDxf
		unless(errset(boomflow_QTE_CreateDxf(pcbname dxfdir outlineClass) t)
			return("QUICK_EXPORT_FAILED:Create DXF step failed in Allegro.")
		)
	)
	when(doIpc
		unless(errset(boomflow_QTE_CreateIpc(ipcname) t)
			return("QUICK_EXPORT_FAILED:Create IPC step failed in Allegro.")
		)
	)

	printf(">>QuickExport: export finished for %s (outline=%s, width=%L mil).\n" pcbname outlineClass lineWidthMil)
	t
)
)
