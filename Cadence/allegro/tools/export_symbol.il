;---------???????--------
;	2019-09-13?????
; 2019-05-15 maintenance notes
;---------

; Export Symbol - Get list of symbols in current design
procedure( boomflow_GetSymbolList()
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
procedure( boomflow_ExportSymbols(symbolsJson outputDir)
let((symbols symbolList success count symbolName)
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
