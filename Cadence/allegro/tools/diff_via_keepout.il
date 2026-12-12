; ============================================================================
; BoomFlow Differential Via Keepout (Anti-Pad Voiding) Tool
; File: Cadence/allegro/tools/diff_via_keepout.il
; Supports:
;   1. Context query (ROUTE KEEPOUT layers, design units, differential pairs)
;   2. Interactive pick mode (click 2 vias or box-select 2 vias, RMB Done/Oops/Cancel)
;   3. Board-wide batch mode (auto-pair diff-pair vias by nearest neighbor + max pitch)
;
; Improvements over legacy SKILL scripts:
;   - Single namespaced state DPL (boomflow_dvk_state), zero global leaks
;   - Proper blind/buried/microvia pad diameter lookup with multi-tier fallback
;   - Supports multi-layer keepout creation in one action
;   - Proper axlDBTransactionStart / Mark / Oops / Rollback / Commit handling
;   - Clean save/restore of Find Filter and RMB Popup in interactive mode
;   - Duplicate keepout detection (skipExisting) in batch mode
;   - Single-pass axlDBCloak + deferred axlShapeDynamicUpdate in batch mode
; ============================================================================

unless(boundp('boomflow_dvk_state)
	defvar(boomflow_dvk_state ncons(nil))
)

; ── JSON Helpers ─────────────────────────────────────────────────────────────

procedure( boomflow_dvk_json_escape(str)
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

procedure( boomflow_dvk_json_str(str)
	sprintf(nil "\"%s\"" boomflow_dvk_json_escape(str))
)

procedure( boomflow_dvk_bool(val)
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

procedure( boomflow_dvk_num(val fallback)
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

procedure( boomflow_dvk_to_uu(val unit)
let((u)
	u = lowerCase(if(stringp(unit) then unit else "mil"))
	if(u == "mm" then
		axlMKS2UU(sprintf(nil "%.4f mm" float(val)))
	else
		axlMKS2UU(sprintf(nil "%.4f mil" float(val)))
	)
)
)

; ── Geometry & Via Helpers ───────────────────────────────────────────────────

procedure( boomflow_dvk_point_p(xy)
	listp(xy) && numberp(car(xy)) && numberp(cadr(xy))
)

procedure( boomflow_dvk_bbox_p(bbox)
	listp(bbox) && boomflow_dvk_point_p(car(bbox)) && boomflow_dvk_point_p(cadr(bbox))
)

procedure( boomflow_dvk_distance(xy1 xy2)
let((dx dy)
	dx = float(car(xy2)) - float(car(xy1))
	dy = float(cadr(xy2)) - float(cadr(xy1))
	sqrt(dx * dx + dy * dy)
)
)

procedure( boomflow_dvk_pad_size_from_pad(pad)
let((bBox w h)
	if(pad && boomflow_dvk_bbox_p(pad->bBox) then
		bBox = pad->bBox
		w = abs(float(caadr(bBox)) - float(caar(bBox)))
		h = abs(float(cadadr(bBox)) - float(cadar(bBox)))
		max(w h)
	else
		nil
	)
)
)

procedure( boomflow_dvk_via_pad_diameter(via targetSubLayer)
prog((pad sz startEnd startLayer etchLayer bBox)
	unless(via
		return(nil)
	)
	; 1. Prefer pad on the exact target ETCH layer (handles blind/buried/microvias)
	when(stringp(targetSubLayer) && targetSubLayer != "" && upperCase(targetSubLayer) != "ALL"
		etchLayer = strcat("ETCH/" targetSubLayer)
		pad = car(errset(axlDBGetPad(via etchLayer "REGULAR") nil))
		sz = boomflow_dvk_pad_size_from_pad(pad)
		when(sz && sz > 0.0
			return(sz)
		)
	)
	; 2. Fallback to via's own start layer
	startEnd = via->startEnd
	when(listp(startEnd) && stringp(car(startEnd))
		startLayer = car(startEnd)
		unless(rexMatchp("^ETCH/" upperCase(startLayer))
			startLayer = strcat("ETCH/" startLayer)
		)
		pad = car(errset(axlDBGetPad(via startLayer "REGULAR") nil))
		sz = boomflow_dvk_pad_size_from_pad(pad)
		when(sz && sz > 0.0
			return(sz)
		)
	)
	; 3. Fallback to ETCH/TOP
	pad = car(errset(axlDBGetPad(via "ETCH/TOP" "REGULAR") nil))
	sz = boomflow_dvk_pad_size_from_pad(pad)
	when(sz && sz > 0.0
		return(sz)
	)
	; 4. Final fallback: via bounding box
	bBox = via->bBox
	when(boomflow_dvk_bbox_p(bBox)
		sz = max(
			abs(float(caadr(bBox)) - float(caar(bBox)))
			abs(float(cadadr(bBox)) - float(cadar(bBox)))
		)
		when(sz > 0.0
			return(sz)
		)
	)
	return(nil)
)
)

procedure( boomflow_dvk_collect_net_vias(netDbid)
let((vias)
	vias = nil
	when(netDbid && netDbid->branches
		foreach(br netDbid->branches
			when(br && br->children
				foreach(child br->children
					when(child && child->objType == "via" && boomflow_dvk_point_p(child->xy)
						vias = cons(child vias)
					)
				)
			)
		)
	)
	vias
)
)

procedure( boomflow_dvk_parse_layers(layersStr)
let((raw validMembers result norm)
	validMembers = axlSubclasses("ROUTE KEEPOUT")
	raw = if(stringp(layersStr) then parseString(layersStr ",;| ") else nil)
	result = nil
	foreach(item raw
		norm = nil
		foreach(m validMembers
			when(upperCase(m) == upperCase(item)
				norm = m
			)
		)
		when(norm && !member(norm result)
			result = cons(norm result)
		)
	)
	reverse(result)
)
)

procedure( boomflow_dvk_existing_keepout_shapes(layerName)
let((shapes allRk)
	shapes = nil
	allRk = car(errset(axlDBGetShapes("ROUTE KEEPOUT") nil))
	foreach(shp allRk
		when(shp && shp->layer && upperCase(shp->layer) == upperCase(layerName)
			shapes = cons(shp shapes)
		)
	)
	shapes
)
)

procedure( boomflow_dvk_point_in_bbox(xy bbox)
let((x y minX minY maxX maxY)
	if(boomflow_dvk_point_p(xy) && boomflow_dvk_bbox_p(bbox) then
		x = float(car(xy))
		y = float(cadr(xy))
		minX = float(caar(bbox))
		minY = float(cadar(bbox))
		maxX = float(caadr(bbox))
		maxY = float(cadadr(bbox))
		x >= minX && x <= maxX && y >= minY && y <= maxY
	else
		nil
	)
)
)

procedure( boomflow_dvk_pair_already_voided(xy1 xy2 existingShapes)
prog((in1 in2)
	when(existingShapes
		foreach(shp existingShapes
			when(shp && boomflow_dvk_point_in_bbox(xy1 shp->bBox) && boomflow_dvk_point_in_bbox(xy2 shp->bBox)
				in1 = car(errset(axlGeoPointInShape(xy1 shp) nil))
				in2 = car(errset(axlGeoPointInShape(xy2 shp) nil))
				when(in1 && in2
					return(t)
				)
			)
		)
	)
	return(nil)
)
)

procedure( boomflow_dvk_unwrap_dbid(val)
let((cur)
	cur = val
	while(listp(cur) && cur != nil
		cur = car(cur)
	)
	cur
)
)

; Creates a rounded-capsule ROUTE KEEPOUT shape for one via pair on a single target subclass.
; Returns: list('created shpDbid) | list('skipped nil) | list('error nil)
procedure( boomflow_dvk_create_keepout_single(via1 via2 subLayer expandUU allowVias allowRoutes existingShapes)
prog((xy1 xy2 d1 d2 padMax clineWidth tempLineRes tempLine polyList layerName createdShp shpRes shpDbid)
	unless(via1 && via2 && boomflow_dvk_point_p(via1->xy) && boomflow_dvk_point_p(via2->xy)
		return(list('error nil))
	)
	xy1 = via1->xy
	xy2 = via2->xy
	when(boomflow_dvk_distance(xy1 xy2) < 0.0001
		return(list('error nil))
	)

	; Skip early if an existing ROUTE KEEPOUT shape on this layer already covers both vias
	when(existingShapes && boomflow_dvk_pair_already_voided(xy1 xy2 existingShapes)
		return(list('skipped nil))
	)

	d1 = boomflow_dvk_via_pad_diameter(via1 subLayer)
	d2 = boomflow_dvk_via_pad_diameter(via2 subLayer)
	unless(d1 && d2
		return(list('error nil))
	)
	padMax = max(d1 d2)
	clineWidth = padMax + 2.0 * expandUU
	when(clineWidth <= 0.0
		return(list('error nil))
	)

	; Build rounded-end capsule polygon via temporary ANTI ETCH/TOP line.
	; Note: axlDBCreateLine returns ((dbid) nil), so unwrap nested lists to get the dbid.
	tempLineRes = car(errset(axlDBCreateLine(list(xy1 xy2) clineWidth "ANTI ETCH/TOP" nil nil) nil))
	tempLine = boomflow_dvk_unwrap_dbid(tempLineRes)
	unless(tempLine
		return(list('error nil))
	)

	polyList = car(errset(axlPolyFromDB(tempLine ?endCapType "ROUND") nil))
	errset(axlDeleteObject(tempLine) nil)
	unless(polyList
		return(list('error nil))
	)

	layerName = strcat("ROUTE KEEPOUT/" subLayer)

	createdShp = nil
	foreach(poly polyList
		shpRes = car(errset(axlDBCreateShape(poly t layerName) nil))
		shpDbid = boomflow_dvk_unwrap_dbid(shpRes)
		when(shpDbid
			unless(createdShp
				createdShp = shpDbid
			)
			when(allowVias
				errset(axlDBAddProp(shpDbid list("vias_allowed" t)) nil)
			)
			when(allowRoutes
				errset(axlDBAddProp(shpDbid list("routes_allowed" t)) nil)
			)
		)
	)

	if(createdShp then
		return(list('created createdShp))
	else
		return(list('error nil))
	)
)
)

; Greedy nearest-neighbor matching between two via lists within maxPitchUU.
; Returns list of (via1 via2) pairs and count of unmatched vias via outStats DPL.
procedure( boomflow_dvk_match_via_pairs(vias1 vias2 maxPitchUU)
let((candidates sortedCands used1 used2 pairs v1 v2 d)
	candidates = nil
	foreach(a vias1
		foreach(b vias2
			d = boomflow_dvk_distance(a->xy b->xy)
			when(d > 0.0001 && d <= maxPitchUU
				candidates = cons(list(d a b) candidates)
			)
		)
	)
	; Sort ascending by distance
	sortedCands = sort(candidates lambda((x y) car(x) < car(y)))
	used1 = makeTable("bf_dvk_u1" nil)
	used2 = makeTable("bf_dvk_u2" nil)
	pairs = nil
	foreach(cand sortedCands
		v1 = cadr(cand)
		v2 = caddr(cand)
		unless(used1[v1] || used2[v2]
			used1[v1] = t
			used2[v2] = t
			pairs = cons(list(v1 v2) pairs)
		)
	)
	reverse(pairs)
)
)

; ── Public Entry 1: Query Board Context ──────────────────────────────────────

procedure( boomflow_DiffViaKeepout_GetContext()
prog((design designName designUnits unitStr rkLayers etchLayers layerJsonItems dpJsonItems dpCount sub isEtch layerType xs)
	design = axlDBGetDesign()
	unless(design
		return("{\"ok\":false,\"error\":\"No design is open in Allegro.\"}")
	)

	designName = or(design->name axlCurrentDesign() "unnamed.brd")
	designUnits = car(axlDBGetDesignUnits())
	unitStr = if(designUnits && rexMatchp("millimeter\\|mm" lowerCase(sprintf(nil "%L" designUnits))) then "mm" else "mil")

	rkLayers = axlSubclasses("ROUTE KEEPOUT")
	etchLayers = axlSubclasses("ETCH")
	layerJsonItems = nil
	foreach(sub rkLayers
		isEtch = member(sub etchLayers) != nil
		layerType = if(upperCase(sub) == "ALL" then
			"ALL"
		else
			if(isEtch then
				xs = car(errset(axlGetParam(strcat("paramLayerGroup:ETCH/paramLayer:" sub)) nil))
				if(xs && xs->subclassType && rexMatchp("PLANE" upperCase(sprintf(nil "%L" xs->subclassType))) then
					"PLANE"
				else
					"CONDUCTOR"
				)
			else
				"OTHER"
			)
		)
		layerJsonItems = cons(
			sprintf(nil "{\"name\":%s,\"isEtch\":%s,\"layerType\":%s}"
				boomflow_dvk_json_str(sub)
				if(isEtch then "true" else "false")
				boomflow_dvk_json_str(layerType)
			)
			layerJsonItems
		)
	)
	layerJsonItems = reverse(layerJsonItems)

	dpJsonItems = nil
	dpCount = 0
	foreach(dp design->diffpair
		when(dp && dp->name
			let((members n1 n2 v1 v2 n1Name n2Name)
				members = dp->groupMembers
				n1 = car(members)
				n2 = cadr(members)
				n1Name = if(n1 && n1->name then n1->name else "")
				n2Name = if(n2 && n2->name then n2->name else "")
				v1 = if(n1 then length(boomflow_dvk_collect_net_vias(n1)) else 0)
				v2 = if(n2 then length(boomflow_dvk_collect_net_vias(n2)) else 0)
				dpCount = dpCount + 1
				dpJsonItems = cons(
					sprintf(nil "{\"name\":%s,\"net1\":%s,\"net2\":%s,\"viaCount1\":%d,\"viaCount2\":%d}"
						boomflow_dvk_json_str(dp->name)
						boomflow_dvk_json_str(n1Name)
						boomflow_dvk_json_str(n2Name)
						v1
						v2
					)
					dpJsonItems
				)
			)
		)
	)
	dpJsonItems = reverse(dpJsonItems)

	return(sprintf(nil
		"{\"ok\":true,\"designName\":%s,\"units\":%s,\"layers\":[%s],\"diffPairCount\":%d,\"diffPairs\":[%s]}"
		boomflow_dvk_json_str(designName)
		boomflow_dvk_json_str(unitStr)
		buildString(layerJsonItems ",")
		dpCount
		buildString(dpJsonItems ",")
	))
)
)

; ── Public Entry 2: Interactive Pick Mode ────────────────────────────────────

procedure( boomflow_dvk_emit_pick_state(stateName)
	when(getd('boomflow_bridge_emit_event)
		errset(boomflow_bridge_emit_event("pick.state" sprintf(nil "{\"tool\":\"diff-via-keepout\",\"state\":%s}" boomflow_dvk_json_str(stateName))) t)
	)
)

procedure( boomflow_dvk_pick_done()
	boomflow_dvk_state->pickContinue = nil
	when(boomflow_dvk_state->pickTx
		errset(axlDBTransactionCommit(boomflow_dvk_state->pickTx) nil)
		boomflow_dvk_state->pickTx = nil
	)
	boomflow_dvk_emit_pick_state("done")
	axlCancelEnterFun()
)

procedure( boomflow_dvk_pick_oops()
	when(boomflow_dvk_state->pickTx
		errset(axlDBTransactionOops(boomflow_dvk_state->pickTx) nil)
		when(boomflow_dvk_state->autoUpdateShape
			errset(axlShapeDynamicUpdate(nil t) nil)
		)
		axlMsgPut("BoomFlow DiffViaKeepout: Undid last keepout.")
	)
)

procedure( boomflow_dvk_pick_cancel()
	boomflow_dvk_state->pickContinue = nil
	when(boomflow_dvk_state->pickTx
		errset(axlDBTransactionRollback(boomflow_dvk_state->pickTx) nil)
		boomflow_dvk_state->pickTx = nil
		when(boomflow_dvk_state->autoUpdateShape
			errset(axlShapeDynamicUpdate(nil t) nil)
		)
	)
	boomflow_dvk_emit_pick_state("cancelled")
	axlCancelEnterFun()
)

procedure( boomflow_dvk_find_mate_via(via1 maxDistUU)
prog((design net1 dp members net2 vias2 bestVia bestDist d)
	unless(via1 && boomflow_dvk_point_p(via1->xy)
		return(nil)
	)
	net1 = via1->net
	unless(net1
		return(nil)
	)
	design = axlDBGetDesign()
	unless(design && design->diffpair
		return(nil)
	)
	; Find the differential pair containing net1
	dp = nil
	foreach(item design->diffpair
		when(!dp && item && listp(item->groupMembers) && member(net1 item->groupMembers)
			dp = item
		)
	)
	unless(dp
		return(nil)
	)
	members = dp->groupMembers
	net2 = if(car(members) == net1 then cadr(members) else car(members))
	unless(net2
		return(nil)
	)
	vias2 = boomflow_dvk_collect_net_vias(net2)
	unless(vias2
		return(nil)
	)
	bestVia = nil
	bestDist = nil
	foreach(v vias2
		d = boomflow_dvk_distance(via1->xy v->xy)
		when(d > 0.0001 && (!maxDistUU || d <= maxDistUU)
			when(!bestDist || d < bestDist
				bestDist = d
				bestVia = v
			)
		)
	)
	return(bestVia)
)
)

procedure( boomflow_dvk_extract_pairs_from_selection(sel maxDistUU)
let((design netToDp dpToVias1 dpToVias2 pairs dpList n1 n2 v1 v2 matched)
	design = axlDBGetDesign()
	netToDp = makeTable("bf_dvk_n2dp" nil)
	dpToVias1 = makeTable("bf_dvk_dpv1" nil)
	dpToVias2 = makeTable("bf_dvk_dpv2" nil)
	dpList = nil

	when(design && design->diffpair
		foreach(d design->diffpair
			when(d && listp(d->groupMembers) && length(d->groupMembers) == 2
				n1 = car(d->groupMembers)
				n2 = cadr(d->groupMembers)
				when(n1 && n2
					netToDp[n1] = list(d 1)
					netToDp[n2] = list(d 2)
				)
			)
		)
	)

	foreach(v sel
		when(v && v->objType == "via" && v->net && netToDp[v->net]
			let((entry dp side)
				entry = netToDp[v->net]
				dp = car(entry)
				side = cadr(entry)
				unless(member(dp dpList)
					dpList = cons(dp dpList)
				)
				if(side == 1 then
					dpToVias1[dp] = cons(v dpToVias1[dp])
				else
					dpToVias2[dp] = cons(v dpToVias2[dp])
				)
			)
		)
	)

	pairs = nil
	foreach(d dpList
		v1 = dpToVias1[d]
		v2 = dpToVias2[d]
		when(v1 && v2
			matched = boomflow_dvk_match_via_pairs(v1 v2 maxDistUU)
			foreach(p matched
				pairs = cons(p pairs)
			)
		)
	)
	reverse(pairs)
)
)

procedure( boomflow_DiffViaKeepout_PickCmd()
prog((savedFilter myPopup prevPopup sel via1 via2 pairsToProcess res status createdCount skippedCount existingMap expandUU autoMateUU layers allowVias allowRoutes autoUpdate)
	unless(axlDBGetDesign()
		axlMsgPut("BoomFlow DiffViaKeepout: No design is open.")
		return(nil)
	)

	layers = boomflow_dvk_state->layers
	unless(layers
		axlMsgPut("BoomFlow DiffViaKeepout: No valid ROUTE KEEPOUT layers configured.")
		return(nil)
	)

	expandUU = boomflow_dvk_state->expandUU
	autoMateUU = axlMKS2UU("150 mil")
	allowVias = boomflow_dvk_state->allowVias
	allowRoutes = boomflow_dvk_state->allowRoutes
	autoUpdate = boomflow_dvk_state->autoUpdateShape

	; Ensure target ROUTE KEEPOUT layers are visible so the user sees immediate feedback
	foreach(sub layers
		errset(axlVisibleLayer(strcat("ROUTE KEEPOUT/" sub) t) nil)
	)
	errset(axlVisibleUpdate(t) nil)

	; Save Find Filter and activate custom RMB Popup
	savedFilter = list(
		axlGetFindFilter(nil)
		axlGetFindFilter(t)
	)
	myPopup = axlUIPopupDefine(nil
		list(
			list("Done" 'boomflow_dvk_pick_done)
			list("Oops" 'boomflow_dvk_pick_oops)
			list("Cancel" 'boomflow_dvk_pick_cancel)
		)
	)
	prevPopup = axlUIPopupSet(myPopup)

	boomflow_dvk_state->pickTx = axlDBTransactionStart()
	boomflow_dvk_state->pickContinue = t

	axlClearSelSet()
	axlSetFindFilter(?enabled '("NOALL" "VIAS") ?onButtons '("NOALL" "VIAS"))

	while(boomflow_dvk_state->pickContinue
		axlClearSelSet()
		axlDehighlightObject(nil)
		via1 = nil
		via2 = nil
		pairsToProcess = nil

		if(axlSelect(?prompt "BoomFlow: Click 1 diff via or box-select 1+ diff pairs. RMB -> Done/Oops/Cancel.") then
			sel = axlGetSelSet()
			cond(
				(length(sel) == 2
					via1 = car(sel)
					via2 = cadr(sel)
					when(via1 != via2
						pairsToProcess = list(list(via1 via2))
					)
				)
				(length(sel) == 1
					via1 = car(sel)
					; Smart 1-click: auto-find mate via in the same differential pair
					via2 = boomflow_dvk_find_mate_via(via1 autoMateUU)
					unless(via2
						; Fallback to manual 2nd via click via axlSingleSelectPoint
						axlHighlightObject(via1)
						axlClearSelSet()
						axlMsgPut("BoomFlow: Click 2nd via to pair with selected via.")
						when(boomflow_dvk_state->pickContinue && axlSingleSelectPoint()
							sel = axlGetSelSet()
							when(sel
								via2 = car(sel)
							)
						)
					)
					when(via1 && via2
						if(via1 == via2 then
							axlMsgPut("BoomFlow DiffViaKeepout: Same via selected twice; skipped.")
						else
							pairsToProcess = list(list(via1 via2))
						)
					)
				)
				(length(sel) > 2
					pairsToProcess = boomflow_dvk_extract_pairs_from_selection(sel autoMateUU)
					unless(pairsToProcess
						axlMsgPut("BoomFlow DiffViaKeepout: Selected %d vias, but no matched diff pairs were found." length(sel))
					)
				)
			)

			when(pairsToProcess
				axlDBTransactionMark(boomflow_dvk_state->pickTx)
				createdCount = 0
				skippedCount = 0
				existingMap = makeTable("bf_dvk_pick_existing" nil)
				foreach(sub layers
					existingMap[sub] = boomflow_dvk_existing_keepout_shapes(strcat("ROUTE KEEPOUT/" sub))
				)
				foreach(pair pairsToProcess
					foreach(sub layers
						res = boomflow_dvk_create_keepout_single(
							car(pair)
							cadr(pair)
							sub
							expandUU
							allowVias
							allowRoutes
							existingMap[sub]
						)
						status = car(res)
						cond(
							(status == 'created
								createdCount = createdCount + 1
								when(cadr(res)
									existingMap[sub] = cons(cadr(res) existingMap[sub])
								)
							)
							(status == 'skipped skippedCount = skippedCount + 1)
						)
					)
				)
				cond(
					(createdCount > 0
						when(autoUpdate
							errset(axlShapeDynamicUpdate(nil t) nil)
						)
						if(skippedCount > 0 then
							axlMsgPut("BoomFlow DiffViaKeepout: Matched %d pair(s) -> created %d keepout(s), skipped %d existing." length(pairsToProcess) createdCount skippedCount)
						else
							axlMsgPut("BoomFlow DiffViaKeepout: Matched %d pair(s) -> created %d keepout shape(s)." length(pairsToProcess) createdCount)
						)
					)
					(skippedCount > 0
						axlMsgPut("BoomFlow DiffViaKeepout: Keepout already exists for all %d selected pair(s) (skipped)." length(pairsToProcess))
					)
					(t
						axlMsgPut("BoomFlow DiffViaKeepout: Failed to create keepout for selected vias.")
					)
				)
			)
		else
			boomflow_dvk_state->pickContinue = nil
		)
	)

	; Commit if still open
	when(boomflow_dvk_state->pickTx
		errset(axlDBTransactionCommit(boomflow_dvk_state->pickTx) nil)
		boomflow_dvk_state->pickTx = nil
	)

	; Restore UI state cleanly
	axlClearSelSet()
	axlDehighlightObject(nil)
	when(prevPopup
		errset(axlUIPopupSet(prevPopup) nil)
	)
	when(savedFilter
		errset(axlSetFindFilter(?enabled car(savedFilter) ?onButtons cadr(savedFilter)) nil)
	)
	errset(axlFinishEnterFun() nil)
	t
)
)

axlCmdRegister("bf_diff_via_keepout_pick" 'boomflow_DiffViaKeepout_PickCmd ?cmdType "interactive")

procedure( boomflow_DiffViaKeepout_StartPick(expandVal unit layersStr allowVias allowRoutes autoUpdateShape)
prog((design layers expandNum expandUU)
	design = axlDBGetDesign()
	unless(design
		return("{\"ok\":false,\"error\":\"No design is open in Allegro.\"}")
	)

	layers = boomflow_dvk_parse_layers(layersStr)
	unless(layers
		return("{\"ok\":false,\"error\":\"No valid ROUTE KEEPOUT layers selected.\"}")
	)

	expandNum = boomflow_dvk_num(expandVal 6.0)
	when(expandNum < 0.0
		return("{\"ok\":false,\"error\":\"Expand clearance must be >= 0.\"}")
	)

	expandUU = boomflow_dvk_to_uu(expandNum unit)
	unless(numberp(expandUU) && expandUU >= 0.0
		return("{\"ok\":false,\"error\":\"Failed to convert expand clearance to design units.\"}")
	)

	boomflow_dvk_state->expandUU = expandUU
	boomflow_dvk_state->layers = layers
	boomflow_dvk_state->allowVias = boomflow_dvk_bool(allowVias)
	boomflow_dvk_state->allowRoutes = boomflow_dvk_bool(allowRoutes)
	boomflow_dvk_state->autoUpdateShape = boomflow_dvk_bool(autoUpdateShape)

	; Queue interactive command without blocking TCP bridge
	boomflow_dvk_emit_pick_state("started")
	axlShell("bf_diff_via_keepout_pick")

	return(sprintf(nil
		"{\"ok\":true,\"mode\":\"pick\",\"layerCount\":%d,\"layers\":%s}"
		length(layers)
		boomflow_dvk_json_str(buildString(layers ","))
	))
)
)

; ── Public Entry 3: Board-Wide Batch Mode ────────────────────────────────────

procedure( boomflow_DiffViaKeepout_Batch(expandVal unit layersStr maxPitchVal allowVias allowRoutes autoUpdateShape skipExisting diffPairFilter)
prog((design layers expandNum expandUU maxPitchNum maxPitchUU allowV allowR autoUpd doSkip filterList tx existingMap dpScanned pairsMatched shapesCreated shapesSkipped shapesError runRet)
	design = axlDBGetDesign()
	unless(design
		return("{\"ok\":false,\"error\":\"No design is open in Allegro.\"}")
	)

	layers = boomflow_dvk_parse_layers(layersStr)
	unless(layers
		return("{\"ok\":false,\"error\":\"No valid ROUTE KEEPOUT layers selected.\"}")
	)

	expandNum = boomflow_dvk_num(expandVal 6.0)
	when(expandNum < 0.0
		return("{\"ok\":false,\"error\":\"Expand clearance must be >= 0.\"}")
	)
	expandUU = boomflow_dvk_to_uu(expandNum unit)

	maxPitchNum = boomflow_dvk_num(maxPitchVal 60.0)
	when(maxPitchNum <= 0.0
		return("{\"ok\":false,\"error\":\"Max pair pitch must be greater than 0.\"}")
	)
	maxPitchUU = boomflow_dvk_to_uu(maxPitchNum unit)

	allowV = boomflow_dvk_bool(allowVias)
	allowR = boomflow_dvk_bool(allowRoutes)
	autoUpd = boomflow_dvk_bool(autoUpdateShape)
	doSkip = boomflow_dvk_bool(skipExisting)

	filterList = nil
	when(stringp(diffPairFilter) && diffPairFilter != ""
		foreach(tok parseString(diffPairFilter ",;|")
			when(tok != ""
				filterList = cons(upperCase(tok) filterList)
			)
		)
	)

	dpScanned = 0
	pairsMatched = 0
	shapesCreated = 0
	shapesSkipped = 0
	shapesError = 0

	; Pre-index existing keepout shapes per target layer if skipExisting is enabled
	existingMap = makeTable("bf_dvk_existing" nil)
	when(doSkip
		foreach(sub layers
			existingMap[sub] = boomflow_dvk_existing_keepout_shapes(strcat("ROUTE KEEPOUT/" sub))
		)
	)

	tx = axlDBTransactionStart()
	axlDBTransactionMark(tx)

	runRet = errset(
		axlDBCloak(
			progn(
				foreach(dp design->diffpair
					when(dp && dp->name
						when(!filterList || member(upperCase(dp->name) filterList)
							let((members n1 n2 v1 v2 viaPairs)
								dpScanned = dpScanned + 1
								members = dp->groupMembers
								when(listp(members) && length(members) == 2
									n1 = car(members)
									n2 = cadr(members)
									v1 = boomflow_dvk_collect_net_vias(n1)
									v2 = boomflow_dvk_collect_net_vias(n2)
									when(v1 && v2
										viaPairs = boomflow_dvk_match_via_pairs(v1 v2 maxPitchUU)
										foreach(pair viaPairs
											pairsMatched = pairsMatched + 1
											foreach(sub layers
												let((res st newShp)
													res = boomflow_dvk_create_keepout_single(
														car(pair)
														cadr(pair)
														sub
														expandUU
														allowV
														allowR
														if(doSkip then existingMap[sub] else nil)
													)
													st = car(res)
													newShp = cadr(res)
													cond(
														(st == 'created
															shapesCreated = shapesCreated + 1
															when(doSkip && newShp
																existingMap[sub] = cons(newShp existingMap[sub])
															)
														)
														(st == 'skipped shapesSkipped = shapesSkipped + 1)
														(t shapesError = shapesError + 1)
													)
												)
											)
										)
									)
								)
							)
						)
					)
				)
				t
			)
			'shape
		)
		t
	)

	if(runRet then
		axlDBTransactionCommit(tx)
		foreach(sub layers
			errset(axlVisibleLayer(strcat("ROUTE KEEPOUT/" sub) t) nil)
		)
		when(autoUpd && shapesCreated > 0
			errset(axlShapeDynamicUpdate(nil t) nil)
		)
		errset(axlVisibleUpdate(t) nil)
		return(sprintf(nil
			"{\"ok\":true,\"mode\":\"batch\",\"diffPairsScanned\":%d,\"viaPairsMatched\":%d,\"shapesCreated\":%d,\"shapesSkipped\":%d,\"shapesError\":%d}"
			dpScanned
			pairsMatched
			shapesCreated
			shapesSkipped
			shapesError
		))
	else
		errset(axlDBTransactionRollback(tx) nil)
		return("{\"ok\":false,\"error\":\"Batch execution failed in Allegro; changes were rolled back.\"}")
	)
)
)
