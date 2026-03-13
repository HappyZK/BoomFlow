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
