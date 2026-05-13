procedure( boomflow_AutoVia_int_var(form)
let((sels vianame)
	axlClearSelSet()
	axlSetFindFilter(?enabled list("NOALL" "invisible" "VIAS") ?onButtons list("VIAS"))
	axlAddSelectAll()
	vianame = nil
	form->viaids = nil
	foreach(n0 axlGetSelSet()
		unless(member(n0->name vianame)
			vianame = cons(n0->name vianame)
			form->viaids = cons(list(n0->name n0) form->viaids)
		)
	)
	axlClearSelSet()
	form->pop = ncons(nil)
	form->pop->viasel = vianame
	form->pop->unitsel = list("mm" "mil")
	form->pop->gndname = rexMatchList("GND" axlDBGetDesign()->nets~>name)

	form->var = ncons(nil)
	form->var->via_svalue = 10.
	form->var->via_space = 100.
	form->var->viasel = car(vianame)
	form->var->unitsel = "mil"
	form->var->gndname = car(form->pop->gndname)

	form->mark = axlDBTransactionStart()
)
)


procedure( boomflow_AutoVia_PointP(xy)
	listp(xy) && numberp(car(xy)) && numberp(cadr(xy))
)


procedure( boomflow_AutoVia_BBoxP(bbox)
	listp(bbox) && boomflow_AutoVia_PointP(car(bbox)) && boomflow_AutoVia_PointP(cadr(bbox))
)


procedure( boomflow_AutoVia_SetFailure(form message)
	when(form
		form->runMessage = message
	)
	printf(">>AutoVia failed: %s\n" message)
	nil
)


procedure( boomflow_AutoVia_Matrix(form)
let((tt sels visfirst keepinshape keepinBBox M_xy ttSP ttSV v_x v_xs v_y v_ys via_xys mypath viapoly polysels vias viaDef createResult)
	form->runOk = nil
	visfirst = axlVisibleGet()
	axlVisibleDesign(nil)
	axlVisibleLayer("ROUTE KEEPIN" t)
	axlSetFindFilter(?enabled '("noall" "shapes") ?onButtons '("ALLTYPES"))
	axlAddSelectAll()
	sels = axlGetSelSet()
	axlClearSelSet()
	foreach(n0 sels
		when(!keepinshape && boomflow_AutoVia_BBoxP(n0->bBox)
			keepinshape = n0
			keepinBBox = n0->bBox
		)
	)
	unless(boomflow_AutoVia_BBoxP(keepinBBox)
		axlVisibleSet(visfirst)
		boomflow_AutoVia_SetFailure(form "No valid ROUTE KEEPIN shape found. Create a route keepin before running AutoVia.")
		return(nil)
	)
	tt = axlMXYAdd(car(keepinBBox) cadr(keepinBBox))
	M_xy = axlMXYMult(tt 0.5)
	if(form->var->unitsel == "mm" then
		ttSP = axlMKS2UU(sprintf(nil "%.2f mm" form->var->via_svalue))
		ttSV = axlMKS2UU(sprintf(nil "%.2f mm" form->var->via_space))
	else
		ttSP = axlMKS2UU(sprintf(nil "%L mil" form->var->via_svalue))
		ttSV = axlMKS2UU(sprintf(nil "%L mil" form->var->via_space))
	)
	unless(numberp(ttSP) && ttSP > 0 && numberp(ttSV) && ttSV > 0
		axlVisibleSet(visfirst)
		boomflow_AutoVia_SetFailure(form "Invalid spacing or grid value.")
		return(nil)
	)
	v_x = car(M_xy)
	v_xs = list(car(M_xy))
	while(caar(keepinBBox) < v_x
		v_x = v_x - ttSV
		v_xs = cons(v_x v_xs)
	)
	v_xs = reverse(v_xs)
	v_x = car(M_xy)
	while(caadr(keepinBBox) > v_x
		v_x = v_x + ttSV
		v_xs = cons(v_x v_xs)
	)
	v_y = cadr(M_xy)
	v_ys = list(cadr(M_xy))
	while(cadr(car(keepinBBox)) < v_y
		v_y = v_y - ttSV
		v_ys = cons(v_y v_ys)
	)
	v_ys = reverse(v_ys)
	v_y = cadr(M_xy)
	while(cadr(cadr(keepinBBox)) > v_y
		v_y = v_y + ttSV
		v_ys = cons(v_y v_ys)
	)

	via_xys = nil
	foreach(n0 v_xs
		foreach(n1 v_ys
			when(axlGeoPointInShape(list(n0 n1) keepinshape)
				via_xys = cons(list(n0 n1) via_xys)
			)
		)
	)
	unless(via_xys
		axlVisibleSet(visfirst)
		boomflow_AutoVia_SetFailure(form "No candidate via locations were found inside ROUTE KEEPIN.")
		return(nil)
	)
	axlVisibleDesign(nil)
	foreach(layer axlSubclasses("ETCH")
    axlVisibleLayer(strcat("ETCH/" layer) t)
    axlVisibleLayer(strcat("PIN/" layer) t)
    axlVisibleLayer(strcat("VIA CLASS/" layer) t)
    axlVisibleLayer(strcat("ROUTE KEEPOUT/" layer) t)
    axlVisibleLayer(strcat("VIA KEEPOUT/" layer) t)
	)
	axlVisibleLayer("ROUTE KEEPOUT/ALL" t)
	axlVisibleLayer("VIA KEEPOUT/ALL" t)
	axlSetFindFilter(?enabled '("noall" "vias" "pins" "clinesegs" "shapes") ?onButtons '("ALLTYPES"))
	viaDef = cadr(assoc(form->var->viasel form->viaids))
	unless(viaDef && boomflow_AutoVia_BBoxP(viaDef->bBox)
		axlVisibleSet(visfirst)
		boomflow_AutoVia_SetFailure(form sprintf(nil "Selected via \"%s\" has no valid bounding box." form->var->viasel))
		return(nil)
	)
	tt = axlMXYSub(cadr(viaDef->bBox) car(viaDef->bBox))
	M_xy = axlMXYAdd(axlMXYMult(tt 0.5) ttSP:ttSP)
	foreach(n0 via_xys
		axlSingleSelectBox(list(axlMXYSub(n0 M_xy) axlMXYAdd(n0 M_xy)))
		sels = setof(x0 axlGetSelSet() ((x0->objType == "shape" && x0->net->name == form->var->gndname) == nil))
		axlClearSelSet()
		if(sels then
			tt = list(car(n0)-car(M_xy) cadr(n0))
			mypath = axlPathStart(list(tt))
			mypath = axlPathArcCenter(mypath 0 tt t n0)
			viapoly = axlPolyFromDB(mypath)
			when(viapoly
				foreach(n1 sels
					polysels = axlPolyFromDB(n1)
					when(polysels
						when(n1->net && n1->net->prop && n1->net->prop->LINE_TO_THRUVIA_SPACING
							polysels = axlPolyExpand(polysels axlMKS2UU(n1->net->prop->LINE_TO_THRUVIA_SPACING) 'ALL_ARC)
						)
						when(polysels && axlPolyOperation(polysels viapoly 'AND)
							via_xys = remd(n0 via_xys)
						)
					)
				)
			)
		)
	)
	vias = nil
	foreach(n0 via_xys
		createResult = axlDBCreateVia(form->var->viasel n0 form->var->gndname)
		when(createResult && car(createResult)
			vias = cons(car(createResult) vias)
		)
	)
	unless(vias
		axlVisibleSet(visfirst)
		boomflow_AutoVia_SetFailure(form "No vias were created. Check net name, via type, keepin area, and clearance constraints.")
		return(nil)
	)
	axlHighlightObject(vias)
	axlVisibleSet(visfirst)
	form->runOk = t
	printf(">>AutoVia completed: created %d vias on net %s.\n" length(vias) form->var->gndname)
	t
)
)

procedure( boomflow_AutoVia_Run(netName viaName spacingMils gridMils @optional layers)
let((form matchedVia matchedNet ret)
	; Runtime bridge uses matrix placement only. The old form-only placetype switch
	; stayed behind with the removed Allegro local form UI.
	unless(axlDBGetDesign()
		return("AUTO_VIA_FAILED:No design is open.")
	)

	form = ncons(nil)
	boomflow_AutoVia_int_var(form)
	unless(form->var && form->pop
		when(form->mark
			axlDBTransactionOops(form->mark)
		)
		boomflow_AutoVia_SetFailure(form "Initialization failed.")
		return("AUTO_VIA_FAILED:Initialization failed.")
	)

	when(stringp(netName) && netName != ""
		form->var->gndname = netName
	)
	when(stringp(form->var->gndname) && form->var->gndname != ""
		foreach(n0 axlDBGetDesign()->nets~>name
			when(lowerCase(n0) == lowerCase(form->var->gndname)
				matchedNet = n0
			)
		)
	)
	unless(matchedNet
		axlDBTransactionOops(form->mark)
		boomflow_AutoVia_SetFailure(form sprintf(nil "Net \"%s\" does not exist in the current design." form->var->gndname))
		return(sprintf(nil "AUTO_VIA_FAILED:%s" form->runMessage))
	)
	form->var->gndname = matchedNet
	when(stringp(viaName) && viaName != ""
		matchedVia = nil
		foreach(n0 form->pop->viasel
			when(lowerCase(n0) == lowerCase(viaName)
				matchedVia = n0
			)
		)
		when(matchedVia
			form->var->viasel = matchedVia
		)
	)
	unless(form->var->viasel
		axlDBTransactionOops(form->mark)
		boomflow_AutoVia_SetFailure(form "No via definition is available.")
		return("AUTO_VIA_FAILED:No via definition is available.")
	)

	when(stringp(spacingMils)
		spacingMils = atof(spacingMils)
	)
	when(stringp(gridMils)
		gridMils = atof(gridMils)
	)
	unless(numberp(spacingMils) && spacingMils > 0
		spacingMils = 10.0
	)
	unless(numberp(gridMils) && gridMils > 0
		gridMils = 100.0
	)

	form->var->unitsel = "mil"
	form->var->via_svalue = spacingMils
	form->var->via_space = gridMils
	axlDBTransactionMark(form->mark)
	form->runOk = nil
	ret = errset(axlDBCloak(boomflow_AutoVia_Matrix(form) 'shape) t)
	if(ret && form->runOk then
		axlDBTransactionCommit(form->mark)
		t
	else
		axlDBTransactionOops(form->mark)
		unless(form->runMessage
			boomflow_AutoVia_SetFailure(form "Execution failed in Allegro.")
		)
		sprintf(nil "AUTO_VIA_FAILED:%s" form->runMessage)
	)
)
)
