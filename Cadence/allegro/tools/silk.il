;; =====================================================================
;; BoomFlow Vector Silkscreen Adapter for Cadence Allegro (16.6 / 17.x+)
;; Combines BoomFlow's proven interactive placement box (axlEnterPoint +
;; axlAddSimpleMoveDynamics) with true-vector L2A/1 & L2A/2 geometry
;; (native circular arcs via axlPathArcCenter, DB precision rounding,
;; curve-preserving non-void partitioning, transactional rollback,
;; generic grouping with ownership-verified undo, and live layers).
;;
;; Encoding: UTF-8 without BOM; executable code strictly ASCII.
;; Geometry protocol & arc builders adapted from SilkImport (MIT License).
;; =====================================================================

;; [1] Persistent state across bridge reloads (never store dbids across calls)
unless(boundp('boomflow_silk_job) boomflow_silk_job = nil)
unless(boundp('boomflow_silk_design) boomflow_silk_design = nil)
unless(boundp('boomflow_silk_mark) boomflow_silk_mark = nil)
unless(boundp('boomflow_silk_lastID) boomflow_silk_lastID = nil)
unless(boundp('boomflow_silk_lastDesign) boomflow_silk_lastDesign = nil)
unless(boundp('boomflow_silk_lastGroup) boomflow_silk_lastGroup = nil)
unless(boundp('boomflow_silk_lastCount) boomflow_silk_lastCount = 0)
unless(boundp('boomflow_silk_groupSeq) boomflow_silk_groupSeq = 0)
unless(boundp('boomflow_silk_collapsedLines) boomflow_silk_collapsedLines = 0)

;; Clean up any leftover timer/state from previous experimental builds on reload
when(boundp('boomflow_silk_timer) && boomflow_silk_timer
	errset(axlUIWTimerRemove(boomflow_silk_timer) t)
	boomflow_silk_timer = nil
)
when(boundp('boomflow_silk_nativeGroup)
	boomflow_silk_nativeGroup = nil
)

;; [2] Pure-data validation for lineread payloads (never eval/load geometry)
procedure( boomflow_Silk_ValidateFlat(flat minCount)
	unless(listp(flat) && length(flat) >= minCount && mod(length(flat) 2) == 0
		error("BoomFlow Silk: invalid point list\n")
	)
	foreach(v flat
		unless(numberp(v) && abs(v) <= 1000000.0
			error("BoomFlow Silk: invalid coordinate\n")
		)
	)
	t
)

procedure( boomflow_Silk_ValidateCurve(data)
let((count previous endpoint centre r1 r2)
	unless(listp(data) && length(data) == 3
		error("BoomFlow Silk: invalid curved path\n")
	)
	boomflow_Silk_ValidateFlat(list(car(data) cadr(data)) 2)
	previous = list(car(data) cadr(data))
	count = 2
	unless(caddr(data) && listp(caddr(data))
		error("BoomFlow Silk: empty curve segments\n")
	)
	foreach(seg caddr(data)
		unless(listp(seg) && ((car(seg) == 'L && length(seg) == 3) || (car(seg) == 'A && length(seg) == 6))
			error("BoomFlow Silk: invalid curve segment\n")
		)
		endpoint = list(cadr(seg) caddr(seg))
		boomflow_Silk_ValidateFlat(endpoint 2)
		when(car(seg) == 'A
			centre = list(nth(3 seg) nth(4 seg))
			boomflow_Silk_ValidateFlat(centre 2)
			unless(nth(5 seg) == t || nth(5 seg) == nil
				error("BoomFlow Silk: invalid arc direction\n")
			)
			r1 = sqrt(expt(car(previous) - car(centre) 2) + expt(cadr(previous) - cadr(centre) 2))
			r2 = sqrt(expt(car(endpoint) - car(centre) 2) + expt(cadr(endpoint) - cadr(centre) 2))
			unless(r1 > 0 && abs(r1 - r2) <= max(0.00000001 r1 * 0.000001)
				error("BoomFlow Silk: inconsistent arc radius\n")
			)
		)
		previous = endpoint
		count = count + 6
	)
	count
)
)

procedure( boomflow_Silk_ValidateJob(job)
let((count)
	unless(listp(job) && ((car(job) == "L2A/1" && (length(job) == 7 || length(job) == 8)) ||
		(car(job) == "L2A/2" && length(job) == 10))
		error("BoomFlow Silk: incompatible geometry protocol\n")
	)
	when(length(job) >= 8
		unless(stringp(nth(7 job))
			error("BoomFlow Silk: invalid target design identity\n")
		)
	)
	unless(stringp(nth(1 job)) && stringp(nth(2 job))
		error("BoomFlow Silk: invalid job ID or layer\n")
	)
	unless(numberp(nth(3 job)) && nth(3 job) >= 0.0
		error("BoomFlow Silk: invalid stroke width\n")
	)
	count = 0
	foreach(group nth(4 job)
		unless(listp(group) && group
			error("BoomFlow Silk: invalid polygon\n")
		)
		foreach(ring group
			boomflow_Silk_ValidateFlat(ring 6)
			count = count + length(ring)
		)
	)
	foreach(line nth(5 job)
		boomflow_Silk_ValidateFlat(line 4)
		count = count + length(line)
	)
	foreach(ring nth(6 job)
		boomflow_Silk_ValidateFlat(ring 6)
		count = count + length(ring)
	)
	when(car(job) == "L2A/2"
		foreach(group nth(8 job)
			unless(group && listp(group)
				error("BoomFlow Silk: invalid curved region\n")
			)
			foreach(path group
				count = count + boomflow_Silk_ValidateCurve(path)
			)
		)
		foreach(path nth(9 job)
			count = count + boomflow_Silk_ValidateCurve(path)
		)
	)
	unless(count > 0 && count <= 2000000
		error("BoomFlow Silk: geometry budget exceeded\n")
	)
	t
)
)

;; [3] Coordinate conversion, bounding box & database quantization
procedure( boomflow_Silk_PerMM()
let((k)
	k = axlMKSConvert(1.0 "MILLIMETERS")
	unless(k && k > 0.0
		error("BoomFlow Silk: design units unavailable\n")
	)
	k
)
)

procedure( boomflow_Silk_JobBounds(k)
let((all minX minY maxX maxY rest x y halfW hasLines)
	all = nth(5 boomflow_silk_job)
	foreach(group nth(4 boomflow_silk_job)
		all = append(group all)
	)
	when(car(boomflow_silk_job) == "L2A/2"
		all = append(nth(6 boomflow_silk_job) all)
	)
	foreach(flat all
		rest = flat
		while(rest
			x = car(rest) * k
			y = cadr(rest) * k
			minX = if(minX min(minX x) x)
			maxX = if(maxX max(maxX x) x)
			minY = if(minY min(minY y) y)
			maxY = if(maxY max(maxY y) y)
			rest = cddr(rest)
		)
	)
	unless(minX
		error("BoomFlow Silk: empty geometry\n")
	)
	hasLines = (nth(5 boomflow_silk_job) != nil) ||
		(car(boomflow_silk_job) == "L2A/2" && nth(9 boomflow_silk_job) != nil)
	halfW = if(hasLines (nth(3 boomflow_silk_job) * k) / 2.0 0.0)
	list(list(minX - halfW minY - halfW) list(maxX + halfW maxY + halfW))
)
)

procedure( boomflow_Silk_Points(flat k origin quantize)
let((out rest x y units dbu)
	out = nil
	rest = flat
	when(quantize
		units = axlDBGetDesignUnits()
		dbu = nth(2 units)
		unless(numberp(dbu) && dbu > 0
			quantize = nil
		)
	)
	while(rest
		x = car(origin) + car(rest) * k
		y = cadr(origin) + cadr(rest) * k
		when(quantize
			x = round(x * dbu) / float(dbu)
			y = round(y * dbu) / float(dbu)
		)
		unless(out && equal(car(out) list(x y))
			out = cons(list(x y) out)
		)
		rest = cddr(rest)
	)
	reverse(out)
)
)

procedure( boomflow_Silk_Path(flat k origin closed quantize)
let((pts path)
	pts = boomflow_Silk_Points(flat k origin quantize)
	unless(length(pts) >= if(closed 3 2)
		error("BoomFlow Silk: collapsed geometry\n")
	)
	path = axlPathStart(list(car(pts)))
	foreach(pt cdr(pts)
		path = axlPathLine(path 0.0 pt)
	)
	when(closed
		path = axlPathLine(path 0.0 car(pts))
	)
	unless(path
		error("BoomFlow Silk: path construction failed\n")
	)
	path
)
)

procedure( boomflow_Silk_CurvePath(data k origin @optional width)
let((path)
	unless(width width = 0.0)
	path = axlPathStart(list(list(car(origin) + car(data) * k cadr(origin) + cadr(data) * k)))
	foreach(seg caddr(data)
		if(car(seg) == 'L then
			path = axlPathLine(path width list(car(origin) + cadr(seg) * k cadr(origin) + caddr(seg) * k))
		else
			path = axlPathArcCenter(
				path
				width
				list(car(origin) + cadr(seg) * k cadr(origin) + caddr(seg) * k)
				nth(5 seg)
				list(car(origin) + nth(3 seg) * k cadr(origin) + nth(4 seg) * k)
			)
		)
		unless(path
			error("BoomFlow Silk: native curve rejected at PCB precision\n")
		)
	)
	path
)
)

procedure( boomflow_Silk_RoundedLine(flat k origin @optional units)
let((out point x y dbu step dx dy)
	unless(units units = axlDBGetDesignUnits())
	dbu = nth(2 units)
	foreach(point boomflow_Silk_Points(flat k origin nil)
		if(numberp(dbu) && dbu > 0 then
			x = round(car(point) * dbu) / float(dbu)
			y = round(cadr(point) * dbu) / float(dbu)
		else
			x = axlMKS2UU(sprintf(nil "%.12f" car(point)))
			y = axlMKS2UU(sprintf(nil "%.12f" cadr(point)))
		)
		unless(numberp(x) && numberp(y)
			error("BoomFlow Silk: coordinate rounding failed\n")
		)
		unless(out && equal(car(out) list(x y))
			out = cons(list(x y) out)
		)
	)
	out = reverse(out)
	when(length(out) == 1 && length(flat) == 4
		if(numberp(dbu) && dbu > 0 then
			step = 1.0 / dbu
		else
			unless(integerp(cadr(units))
				error("BoomFlow Silk: database accuracy unavailable\n")
			)
			step = expt(10.0 -cadr(units))
		)
		dx = nth(2 flat) - car(flat)
		dy = nth(3 flat) - cadr(flat)
		point = car(out)
		out = list(
			point
			if(abs(dx) >= abs(dy) then
				list(car(point) + if(dx >= 0 step -step) cadr(point))
			else
				list(car(point) cadr(point) + if(dy >= 0 step -step))
			)
		)
		boomflow_silk_collapsedLines = boomflow_silk_collapsedLines + 1
	)
	out
)
)

;; [4] Database geometry builders (Shapes, native Arcs, Lines)
procedure( boomflow_Silk_Filled(group layer origin k)
let((polys cuts converted result created drc)
	polys = axlPolyFromDB(boomflow_Silk_Path(car(group) k origin t t))
	unless(polys
		error("BoomFlow Silk: outer polygon conversion failed\n")
	)
	when(cdr(group)
		foreach(hole cdr(group)
			converted = axlPolyFromDB(boomflow_Silk_Path(hole k origin t t))
			unless(converted
				error("BoomFlow Silk: hole polygon conversion failed\n")
			)
			cuts = append(converted cuts)
		)
		polys = axlPolyOperation(polys cuts 'ANDNOT)
		unless(polys
			error("BoomFlow Silk: native polygon difference failed\n")
		)
	)
	foreach(poly polys
		result = axlDBCreateShape(poly t layer nil nil)
		unless(result && car(result)
			error("BoomFlow Silk: filled shape creation failed\n")
		)
		created = cons(car(result) created)
		when(cadr(result) drc = t)
	)
	list(created drc)
)
)

procedure( boomflow_Silk_CurveFilled(group layer origin k)
let((polys cuts result created pending poly hole box mid rect left right n)
	polys = axlPolyFromDB(boomflow_Silk_CurvePath(car(group) k origin))
	unless(polys
		error("BoomFlow Silk: curve polygon conversion failed\n")
	)
	foreach(path cdr(group)
		cuts = append(axlPolyFromDB(boomflow_Silk_CurvePath(path k origin)) cuts)
	)
	when(cuts
		polys = axlPolyOperation(polys cuts 'ANDNOT)
	)
	unless(polys
		error("BoomFlow Silk: curved region difference failed\n")
	)
	pending = polys
	polys = nil
	n = 0
	while(pending
		poly = car(pending)
		pending = cdr(pending)
		n = n + 1
		when(n > 20000
			error("BoomFlow Silk: curved hole partition budget exceeded\n")
		)
		if(poly->holes && !axlOK2Void(layer) then
			hole = car(poly->holes)
			box = poly->bBox
			mid = (caar(hole->bBox) + caadr(hole->bBox)) / 2.0
			rect = axlPathStart(list(
				list(caar(box) - k cadar(box) - k)
				list(mid cadar(box) - k)
				list(mid cadadr(box) + k)
				list(caar(box) - k cadadr(box) + k)
				list(caar(box) - k cadar(box) - k)
			))
			left = axlPolyFromDB(rect)
			right = axlPolyOperation(list(poly) left 'ANDNOT)
			left = axlPolyOperation(list(poly) left 'AND)
			unless(left && right
				error("BoomFlow Silk: curve-preserving partition failed\n")
			)
			pending = append(left append(right pending))
		else
			polys = cons(poly polys)
		)
	)
	foreach(poly polys
		result = axlDBCreateShape(poly t layer nil nil)
		unless(result && car(result)
			error("BoomFlow Silk: native curved shape creation failed\n")
		)
		created = cons(car(result) created)
	)
	list(created nil)
)
)

procedure( boomflow_Silk_CreateGeometry(origin k)
let((layer groups result count drc width created group points units)
	layer = nth(2 boomflow_silk_job)
	count = 0
	drc = nil
	boomflow_silk_collapsedLines = 0
	groups = if(car(boomflow_silk_job) == "L2A/2" nil nth(4 boomflow_silk_job))
	unless(axlOK2Void(layer) || car(boomflow_silk_job) == "L2A/2"
		groups = nil
		foreach(ring nth(6 boomflow_silk_job)
			groups = cons(list(ring) groups)
		)
	)
	foreach(group groups
		result = boomflow_Silk_Filled(group layer origin k)
		created = append(car(result) created)
		when(cadr(result) drc = t)
		count = count + length(car(result))
	)
	when(car(boomflow_silk_job) == "L2A/2"
		foreach(group nth(8 boomflow_silk_job)
			result = boomflow_Silk_CurveFilled(group layer origin k)
			created = append(car(result) created)
			count = count + length(car(result))
		)
	)
	width = nth(3 boomflow_silk_job) * k
	units = axlDBGetDesignUnits()
	foreach(line nth(5 boomflow_silk_job)
		unless(width > 0.0
			error("BoomFlow Silk: zero line width\n")
		)
		points = boomflow_Silk_RoundedLine(line k origin units)
		unless(length(points) >= 2
			error("BoomFlow Silk: line collapses at PCB precision; increase artwork size or use Shape\n")
		)
		result = axlDBCreateLine(points width layer 'line nil)
		unless(result && car(result)
			error("BoomFlow Silk: drawing line creation failed\n")
		)
		when(result && car(result)
			count = count + length(car(result))
			created = append(car(result) created)
			when(cadr(result) drc = t)
		)
	)
	when(car(boomflow_silk_job) == "L2A/2"
		foreach(path nth(9 boomflow_silk_job)
			result = axlDBCreatePath(boomflow_Silk_CurvePath(path k origin width) layer nil nil)
			unless(result && car(result)
				error("BoomFlow Silk: native curved line rejected\n")
			)
			created = append(car(result) created)
			count = count + length(car(result))
		)
	)
	unless(count > 0
		error("BoomFlow Silk: no entities created\n")
	)
	list(count drc created)
)
)

procedure( boomflow_Silk_Create(origin k)
let((result count drc created tagged group groupName)
	;; Create shapes/lines directly on the board layer (avoiding symbol-container quirks)
	;; and wrap them in a generic group tagged for ownership-verified Undo.
	result = boomflow_Silk_CreateGeometry(origin k)
	count = car(result)
	drc = cadr(result)
	created = caddr(result)
	unless(axlDBGetPropDictEntry("BOOMFLOW_SILK_JOB")
		unless(axlDBCreatePropDictEntry("BOOMFLOW_SILK_JOB" "string" t)
			error("BoomFlow Silk: cannot register ownership property\n")
		)
	)
	tagged = axlDBAddProp(created list("BOOMFLOW_SILK_JOB" nth(1 boomflow_silk_job)))
	unless(tagged && length(car(tagged)) == length(created)
		error("BoomFlow Silk: cannot tag all imported entities\n")
	)
	boomflow_silk_groupSeq = boomflow_silk_groupSeq + 1
	groupName = sprintf(nil "BFSILK_%d_%d" ipcGetPid() boomflow_silk_groupSeq)
	group = axlDBCreateGroup(groupName "generic" created)
	unless(group
		error("BoomFlow Silk: cannot create import group\n")
	)
	list(count drc created group->name)
)
)

;; [5] Cursor placement box (BoomFlow original proven interaction)
procedure( boomflow_Silk_PickOriginFromCursor(jobBox)
let((minX minY maxX maxY w h box pick)
	minX = caar(jobBox)
	minY = cadar(jobBox)
	maxX = caadr(jobBox)
	maxY = cadadr(jobBox)
	w = max(0.0 maxX - minX)
	h = max(0.0 maxY - minY)
	box = list(list(0.0 0.0) list(w h))
	axlClearDynamics()
	axlAddSimpleMoveDynamics(0:0 axlPathStart(box) "box" ?ref_point 0:0)
	axlMsgPut("BoomFlow Silk: Pick placement point (Esc or right-click Cancel to cancel).")
	pick = axlEnterPoint()
	axlClearDynamics()
	if(pick then
		list(car(pick) - minX cadr(pick) - minY)
	else
		nil
	)
)
)

procedure( boomflow_Silk_FindGroup(name)
let((found rest)
	rest = axlDBGetDesign()->groups
	while(rest && !found
		when(car(rest)->name == name
			found = car(rest)
		)
		rest = cdr(rest)
	)
	found
)
)

procedure( boomflow_Silk_SaveAndSuspendAppMode()
let((prev res)
	prev = nil
	when(getd('axlUIAppMode)
		res = errset(axlUIAppMode('mode) t)
		when(res && stringp(car(res)) && car(res) != ""
			prev = car(res)
			errset(axlUIAppMode('none) t)
		)
	)
	prev
)
)

procedure( boomflow_Silk_RestoreAppMode(prev)
	when(prev && stringp(prev) && prev != "" && getd('axlUIAppMode)
		errset(axlUIAppMode('set prev) t)
	)
	t
)

;; [6] BoomFlow TCP Bridge entry points (synchronous, zero polling/status files)
procedure( boomflow_Silk_SubmitVector(geomFile placeMode xMm yMm)
prog((port data attempt k jobBox origin created layer modeText minX minY prevAppMode)
	unless(axlDBGetDesign()
		when(isFile(geomFile) deleteFile(geomFile))
		return("ERROR:NO_DESIGN:No open PCB design in Allegro.")
	)
	unless(isFile(geomFile)
		return("ERROR:FILE_NOT_FOUND:Geometry file not found.")
	)
	port = infile(geomFile)
	unless(port
		return("ERROR:FILE_OPEN_FAILED:Cannot open geometry file.")
	)
	attempt = errset(data = car(lineread(port)) t)
	close(port)
	deleteFile(geomFile)
	unless(attempt && data
		return("ERROR:PAYLOAD_PARSE:Failed to read vector geometry payload.")
	)
	attempt = errset(boomflow_Silk_ValidateJob(data) t)
	unless(attempt
		return("ERROR:PAYLOAD_INVALID:Vector geometry payload failed validation.")
	)
	layer = nth(2 data)
	unless(axlIsLayer(layer)
		return(sprintf(nil "ERROR:LAYER_NOT_FOUND:%s" layer))
	)

	boomflow_silk_job = data
	boomflow_silk_design = sprintf(nil "%L" axlDBGetDesign())

	attempt = errset(progn(
		k = boomflow_Silk_PerMM()
		jobBox = boomflow_Silk_JobBounds(k)
		t
	) t)
	unless(attempt
		boomflow_silk_job = nil
		return("ERROR:GEOMETRY_BOUNDS:Failed to compute vector geometry bounds.")
	)

	axlVisibleLayer(layer t)
	prevAppMode = nil

	modeText = lowerCase(sprintf(nil "%s" or(placeMode "pick")))
	if(equal(modeText "xy") then
		when(stringp(xMm) xMm = atof(xMm))
		when(stringp(yMm) yMm = atof(yMm))
		unless(numberp(xMm) xMm = 0.0)
		unless(numberp(yMm) yMm = 0.0)
		minX = caar(jobBox)
		minY = cadar(jobBox)
		origin = list(xMm * k - minX yMm * k - minY)
	else
		prevAppMode = boomflow_Silk_SaveAndSuspendAppMode()
		origin = boomflow_Silk_PickOriginFromCursor(jobBox)
		unless(origin
			boomflow_silk_job = nil
			boomflow_Silk_RestoreAppMode(prevAppMode)
			axlMsgPut("BoomFlow Silk: placement cancelled.")
			return("CANCEL")
		)
	)

	boomflow_silk_mark = nil
	attempt = errset(progn(
		unless(boomflow_silk_design == sprintf(nil "%L" axlDBGetDesign())
			error("BoomFlow Silk: active design changed\n")
		)
		boomflow_silk_mark = axlDBTransactionStart()
		unless(boomflow_silk_mark
			error("BoomFlow Silk: transaction start failed\n")
		)
		created = boomflow_Silk_Create(origin k)
		unless(created
			error("BoomFlow Silk: vector creation returned nil\n")
		)
		unless(axlDBTransactionCommit(boomflow_silk_mark)
			error("BoomFlow Silk: commit failed\n")
		)
		boomflow_silk_mark = nil
		boomflow_silk_lastID = nth(1 data)
		boomflow_silk_lastGroup = nth(3 created)
		boomflow_silk_lastCount = length(caddr(created))
		boomflow_silk_lastDesign = boomflow_silk_design
		boomflow_silk_job = nil
		axlVisibleUpdate(t)
		axlMsgPut("BoomFlow Silk: placed %d entities on %s." car(created) layer)
		t
	) t)
	if(attempt then
		boomflow_Silk_RestoreAppMode(prevAppMode)
		return(sprintf(nil "PLACED|%d|%L|%d" car(created) cadr(created) boomflow_silk_collapsedLines))
	else
		when(boomflow_silk_mark
			errset(axlDBTransactionRollback(boomflow_silk_mark) t)
			boomflow_silk_mark = nil
		)
		boomflow_silk_job = nil
		boomflow_Silk_RestoreAppMode(prevAppMode)
		return("ERROR:PLACE_FAILED:Failed to create vector silkscreen in Allegro; rolled back.")
	)
)
)

procedure( boomflow_Silk_UndoLast()
prog((mark attempt ids group)
	unless(boomflow_silk_lastGroup
		return("ERROR:NO_LAST:No recent BoomFlow silk placement to undo.")
	)
	unless(axlDBGetDesign() && boomflow_silk_lastDesign == sprintf(nil "%L" axlDBGetDesign())
		return("ERROR:DESIGN_MISMATCH:Last silk placement belongs to another design.")
	)
	attempt = errset(progn(
		group = boomflow_Silk_FindGroup(boomflow_silk_lastGroup)
		unless(group
			error("BoomFlow Silk: last import group no longer exists\n")
		)
		ids = group->groupMembers
		unless(length(ids) == boomflow_silk_lastCount
			error("BoomFlow Silk: import group members changed; undo aborted\n")
		)
		foreach(obj ids
			unless(cadr(assoc('BOOMFLOW_SILK_JOB axlDBGetProperties(obj))) == boomflow_silk_lastID
				error("BoomFlow Silk: ownership mismatch; undo aborted\n")
			)
		)
		mark = axlDBTransactionStart()
		unless(mark
			error("BoomFlow Silk: undo transaction failed\n")
		)
		unless(axlDBDisbandGroup(group)
			error("BoomFlow Silk: cannot disband import group\n")
		)
		unless(axlDeleteObject(ids)
			error("BoomFlow Silk: cannot remove imported objects\n")
		)
		unless(axlDBTransactionCommit(mark)
			error("BoomFlow Silk: undo commit failed\n")
		)
		mark = nil
		boomflow_silk_lastGroup = nil
		boomflow_silk_lastID = nil
		boomflow_silk_lastCount = 0
		axlVisibleUpdate(t)
		axlMsgPut("BoomFlow Silk: latest silkscreen placement removed.")
		t
	) t)
	if(attempt then
		return("UNDONE")
	else
		when(mark errset(axlDBTransactionRollback(mark) t))
		return("ERROR:UNDO_FAILED:Could not undo last silk placement (it may have been edited or deleted).")
	)
)
)

procedure( boomflow_Silk_GetLayers()
let((layers group)
	layers = nil
	when(axlDBGetDesign()
		foreach(class list("BOARD GEOMETRY" "PACKAGE GEOMETRY" "ETCH" "BOUNDARY" "DRAWING FORMAT" "MANUFACTURING")
			group = axlGetParam(strcat("paramLayerGroup:" class))
			when(group
				foreach(sub group->groupMembers
					layers = cons(strcat(class "/" sub) layers)
				)
			)
		)
	)
	if(layers then buildString(reverse(layers) "|") else "")
)
)
t
