axlCmdRegister("boomskill_AddDynShape" 'boomskill_AddDynShape ?cmdType "interactive")
procedure( boomskill_AddDynShape()
let((form)

	form = boomskill_AddDynShape_createform()
	when(form
		boomskill_AddDynShape_int_var(form)
		boomskill_AddDynShape_update_form(form)
	)

)
)



procedure( boomskill_AddDynShape_createform()
let((file form)

	file = strcat(boomskill_global->InstallPath "/Cadence/form/boomskill_AddDynShape.form")
	form = nil
	when(boomskill_form_file_exists(file "add_dyn_shape")
		when(boundp('AddDynShape_form)
			when(axlIsFormType(eval('AddDynShape_form))
				axlFormClose(eval('AddDynShape_form))
			)
		)
		form = axlFormCreate('AddDynShape_form file nil 'boomskill_AddDynShape_CB t)
	)
	form
)
)


procedure( boomskill_AddDynShape_CB(form)
prog(()
	case(form->curField
		("layersel" | "unitsel" | "netname" | "create_keepout"
			evalstring(sprintf(nil "form->var->%s = %L" form->curField form->curValue))
		)
		("fix_therm_width"
			form->var->fix_therm_width = form->curValue
			boomskill_RunScrFile('fix_therm_width form->curValue)
		)
		("addshape"
			axlDBCloak('boomskill_AddDynShape_action(form) 'shape)
		)
		(t
			return(t)
		)
	)
	boomskill_AddDynShape_update_form(form)
)
)


procedure( boomskill_AddDynShape_int_var(form)
let(()

	form->pop = ncons(nil)
	form->pop->unitsel = list("mm" "mil")
	form->pop->layersel = axlSubclasses("ETCH")
	form->pop->netname = axlDBGetDesign()->nets~>name

	form->var = ncons(nil)
	form->var->unitsel = "mil"
	form->var->layersel = car(form->pop->layersel)
	form->var->netname = car(rexMatchList("GND" form->pop->netname))
	form->var->fix_therm_width = 15.
	form->var->create_keepout = t
)
)


procedure( boomskill_AddDynShape_update_form(form)
let((tt)

	axlVisibleDesign(nil)
	axlVisibleLayer("BOARD GEOMETRY/OUTLINE" t)
	axlVisibleLayer(strcat("ETCH/" form->var->layersel) t)
	axlVisibleLayer(strcat("VIA CLASS/" form->var->layersel) t)
	axlVisibleLayer(strcat("PIN/" form->var->layersel) t)
	axlVisibleUpdate(t)
	foreach(n0 form->pop->?
		tt = member(n0 form->pop)
		axlFormBuildPopup(form symbolToString(car(tt)) cadr(tt))
	)
	foreach(n0 form->var->?
		tt = member(n0 form->var)
		axlFormSetField(form symbolToString(car(tt)) cadr(tt))
	)
	axlFormAutoResize(form)
	axlFormDisplay(form)
)
)



procedure( boomskill_AddDynShape_action(form)
let((selbox mypath poly0 poly1 sels)
	selbox = axlExtentDB()
	mypath = axlMakeDynamicsPath(list(
		list(xCoord(selbox) list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) 0.)
		list(list(xCoord(xCoord(selbox)) yCoord(yCoord(selbox))) yCoord(selbox) 0.)
		list(yCoord(selbox) list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) 0.)
		list(list(xCoord(yCoord(selbox)) yCoord(xCoord(selbox))) xCoord(selbox) 0.)
	))
	poly0 = axlPolyFromDB(mypath)
	axlVisibleDesign(nil)
	axlVisibleLayer(strcat("BOUNDARY/" form->var->layersel) t)
	axlVisibleLayer("ROUTE KEEPIN" t)
	axlSetFindFilter(?enabled '("noall" "shapes") ?onButtons '("ALLTYPES"))
	axlAddSelectAll()
	sels = axlGetSelSet()
	axlClearSelSet()
	foreach(n0 sels
		when(n0->net->name == form->var->netname || index(n0->layer "ROUTE KEEPIN")
			poly1 = axlPolyFromDB(n0)
			when(n0->net->name
				axlDeleteObject(n0)
			)
			poly0 = axlPolyOperation(poly0 poly1 'AND)
		)
	)
	foreach(n1 poly0
		axlDBCreateShape(n1 t strcat("BOUNDARY/" form->var->layersel) form->var->netname)
	)
)
)

procedure( boomskill_RunScrFile(mode @optional setting)
let((cmd port file)
	file = boomskill_temp_file_path("boomskill_scrfile" ".scr")
	when(isFile(file)
		deleteFile(file)
	)
	port = outfile(file)
	fprintf(port "version 16.6\n")
	case(mode
		('fix_therm_width
			when(fixp(setting) setting = float(setting))
			fprintf(port "shape global param\n")
			fprintf(port "setwindow form.dyn_xshape\n")
			fprintf(port "FORM dyn_xshape therm_oversize_value_box YES\n")
			fprintf(port "FORM dyn_xshape therm_fixed_value_box YES\n")
			fprintf(port "FORM dyn_xshape therm_fixed_value %f\n" setting)
			fprintf(port "FORM dyn_xshape done\n")
		)
	)
	close(port)
	sprintf(cmd "replay %L" file)
	axlShell(cmd)
	deleteFile(file)
)
)


procedure( boomskill_AddDynShape_Run(netName layer thermalReliefWidth @optional fillType shapeType voidSpacingMils thermalReliefGap priority createKeepout)
let((form matchedLayer ret)
	unless(axlDBGetDesign()
		printf(">>AddDynShape failed: no design is open.\n")
		return(nil)
	)

	form = ncons(nil)
	boomskill_AddDynShape_int_var(form)
	unless(form->var && form->pop
		printf(">>AddDynShape initialization failed.\n")
		return(nil)
	)

	when(stringp(netName) && netName != ""
		form->var->netname = netName
	)
	when(stringp(layer) && layer != ""
		matchedLayer = nil
		foreach(n0 form->pop->layersel
			when(lowerCase(n0) == lowerCase(layer)
				matchedLayer = n0
			)
		)
		when(matchedLayer
			form->var->layersel = matchedLayer
		)
	)

	when(stringp(thermalReliefWidth)
		thermalReliefWidth = atof(thermalReliefWidth)
	)
	when(fixp(thermalReliefWidth)
		thermalReliefWidth = float(thermalReliefWidth)
	)
	unless(numberp(thermalReliefWidth) && thermalReliefWidth > 0
		thermalReliefWidth = float(form->var->fix_therm_width)
	)
	form->var->unitsel = "mil"
	form->var->fix_therm_width = thermalReliefWidth

	when(createKeepout != nil
		if(stringp(createKeepout) then
			if(member(lowerCase(createKeepout) list("t" "true" "1" "yes" "y")) then
				form->var->create_keepout = t
			else
				form->var->create_keepout = nil
			)
		else
			form->var->create_keepout = createKeepout
		)
	)

	boomskill_RunScrFile('fix_therm_width form->var->fix_therm_width)
	ret = errset(axlDBCloak(boomskill_AddDynShape_action(form) 'shape) t)
	if(ret then
		t
	else
		printf(">>AddDynShape execution failed.\n")
		nil
	)
)
)
