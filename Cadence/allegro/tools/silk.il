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
