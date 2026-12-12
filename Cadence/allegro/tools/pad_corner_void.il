; ============================================================================
; BoomFlow Pad Corner Voiding Tool
; File: Cadence/allegro/tools/pad_corner_void.il
; Supports:
;   1. Context query (ETCH layers with dynamic/static shape counts, ROUTE KEEPOUT
;      layers, design units, currently selected pin count)
;   2. Interactive pick / box-select mode (click 1 pad or box-select N pads,
;      RMB Done/Oops/Cancel with safe transaction mark/oops/rollback/commit)
;   3. Apply-to-current-selection mode (supports selected pins or whole symbols)
;
; Voiding methods:
;   - "void"    : Direct permanent manual void on dynamic shapes (BOUNDARY/<layer>)
;                 and static filled shapes (ETCH/<layer>) — zero P-K DRC!
;                 Batches multiple corner voids per shape (single open/close pass).
;                 Edge-straddling voids on static shapes fall back to boolean ANDNOT.
;   - "keepout" : Native-arc rounded-rectangle ROUTE KEEPOUT shapes with optional
;                 pins_allowed / vias_allowed / routes_allowed properties.
; ============================================================================

unless(boundp('boomflow_pcv_state)
	defvar(boomflow_pcv_state ncons(nil))
)

; ── JSON & Parsing Helpers ───────────────────────────────────────────────────

procedure( boomflow_pcv_json_escape(str)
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

procedure( boomflow_pcv_json_str(str)
	sprintf(nil "\"%s\"" boomflow_pcv_json_escape(str))
)

procedure( boomflow_pcv_bool(val)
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

procedure( boomflow_pcv_num(val fallback)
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

procedure( boomflow_pcv_to_uu(val unit)
let((u)
	u = lowerCase(if(stringp(unit) then unit else "mil"))
	if(u == "mm" then
		axlMKS2UU(sprintf(nil "%.6f mm" float(val)))
	else
		axlMKS2UU(sprintf(nil "%.6f mil" float(val)))
	)
)
)

procedure( boomflow_pcv_db_eps()
let((units acc step)
	units = car(errset(axlDBGetDesignUnits() nil))
	acc = if(listp(units) && integerp(cadr(units)) then cadr(units) else 2)
	step = expt(10.0 -acc)
	max(0.0001 0.55 * step)
)
)

procedure( boomflow_pcv_unwrap_dbid(val)
let((cur)
	cur = val
	while(listp(cur) && cur != nil
		cur = car(cur)
	)
	cur
)
)

procedure( boomflow_pcv_ensure_no_open_shape()
let((active)
	active = car(errset(axlDBActiveShape() nil))
	when(active
		errset(axlDBCreateCloseShape(active t) nil)
	)
	t
)
)

; ── Geometry Helpers ─────────────────────────────────────────────────────────

procedure( boomflow_pcv_point_p(xy)
	listp(xy) && numberp(car(xy)) && numberp(cadr(xy))
)

procedure( boomflow_pcv_bbox_p(bbox)
	listp(bbox) && boomflow_pcv_point_p(car(bbox)) && boomflow_pcv_point_p(cadr(bbox))
)

procedure( boomflow_pcv_bbox_intersects_p(bb1 bb2)
	if(boomflow_pcv_bbox_p(bb1) && boomflow_pcv_bbox_p(bb2) then
		!(float(caadr(bb1)) < float(caar(bb2)) ||
		  float(caar(bb1)) > float(caadr(bb2)) ||
		  float(cadadr(bb1)) < float(cadar(bb2)) ||
		  float(cadar(bb1)) > float(cadadr(bb2)))
	else
		nil
	)
)

procedure( boomflow_pcv_pt_close_p(p1 p2 eps)
	abs(float(car(p1)) - float(car(p2))) <= eps &&
	abs(float(cadr(p1)) - float(cadr(p2))) <= eps
)

procedure( boomflow_pcv_norm_angle(deg)
let((a)
	a = float(if(numberp(deg) then deg else 0.0))
	while(a < 0.0
		a = a + 360.0
	)
	while(a >= 360.0
		a = a - 360.0
	)
	a
)
)

procedure( boomflow_pcv_is_ortho_angle(deg)
let((a rem)
	a = boomflow_pcv_norm_angle(deg)
	rem = a - 90.0 * round(a / 90.0)
	abs(rem) < 0.01
)
)

procedure( boomflow_pcv_rotate_offset(dx dy angleDeg)
let((rad ca sa)
	rad = float(angleDeg) * 0.017453292519943295
	ca = cos(rad)
	sa = sin(rad)
	list(float(dx) * ca - float(dy) * sa float(dx) * sa + float(dy) * ca)
)
)

procedure( boomflow_pcv_strip_etch_prefix(layerName)
let((s)
	s = if(stringp(layerName) then layerName else "")
	if(rexMatchp("^ETCH/" upperCase(s)) then
		substring(s 6)
	else
		if(rexMatchp("^BOUNDARY/" upperCase(s)) then
			substring(s 10)
		else
			s
		)
	)
)
)

procedure( boomflow_pcv_ensure_etch_layer(subOrLayer)
let((sub)
	sub = boomflow_pcv_strip_etch_prefix(subOrLayer)
	if(sub != "" then strcat("ETCH/" sub) else "")
)
)

; Build a CCW rounded-rectangle r_path centered at (cx cy) with width w, height h,
; corner radius r, rotated by angleDeg.
; Tries native circular arcs via axlPathArcCenter first; if coarse DB precision
; rejects an arc segment, falls back smoothly to an 8-segment-per-corner polyline.
procedure( boomflow_pcv_make_rounded_rect_path(cx cy w h r angleDeg)
prog((hw hh rad eps ca sa radAng p p1 p2 p3 p4 p5 p6 p7 p8 c1 c2 c3 c4 ok polyPath segs pts cornerSpecs)
	hw = float(w) / 2.0
	hh = float(h) / 2.0
	eps = boomflow_pcv_db_eps()
	when(hw <= eps || hh <= eps
		return(nil)
	)
	rad = min(max(float(r) 0.0) hw hh)
	radAng = float(angleDeg) * 0.017453292519943295
	ca = cos(radAng)
	sa = sin(radAng)

	; Helper inline closure via lambda
	let((tx)
		tx = lambda((lx ly)
			list(float(cx) + float(lx) * ca - float(ly) * sa
			     float(cy) + float(lx) * sa + float(ly) * ca)
		)

		; Sharp rectangle case (radius effectively zero)
		when(rad <= eps
			p1 = funcall(tx -hw -hh)
			p2 = funcall(tx hw -hh)
			p3 = funcall(tx hw hh)
			p4 = funcall(tx -hw hh)
			p = axlPathStart(list(p1))
			when(p p = axlPathLine(p 0.0 p2))
			when(p p = axlPathLine(p 0.0 p3))
			when(p p = axlPathLine(p 0.0 p4))
			when(p p = axlPathLine(p 0.0 p1))
			return(p)
		)

		; Attempt native circular arcs (exact geometry)
		p1 = funcall(tx (-hw + rad) -hh)
		p2 = funcall(tx (hw - rad) -hh)
		p3 = funcall(tx hw (-hh + rad))
		p4 = funcall(tx hw (hh - rad))
		p5 = funcall(tx (hw - rad) hh)
		p6 = funcall(tx (-hw + rad) hh)
		p7 = funcall(tx -hw (hh - rad))
		p8 = funcall(tx -hw (-hh + rad))

		c1 = funcall(tx (hw - rad) (-hh + rad))
		c2 = funcall(tx (hw - rad) (hh - rad))
		c3 = funcall(tx (-hw + rad) (hh - rad))
		c4 = funcall(tx (-hw + rad) (-hh + rad))

		ok = t
		p = car(errset(axlPathStart(list(p1)) nil))
		unless(p ok = nil)

		when(ok && !boomflow_pcv_pt_close_p(p1 p2 eps)
			p = car(errset(axlPathLine(p 0.0 p2) nil))
			unless(p ok = nil)
		)
		when(ok
			p = car(errset(axlPathArcCenter(p 0.0 p3 nil c1) nil))
			unless(p ok = nil)
		)
		when(ok && !boomflow_pcv_pt_close_p(p3 p4 eps)
			p = car(errset(axlPathLine(p 0.0 p4) nil))
			unless(p ok = nil)
		)
		when(ok
			p = car(errset(axlPathArcCenter(p 0.0 p5 nil c2) nil))
			unless(p ok = nil)
		)
		when(ok && !boomflow_pcv_pt_close_p(p5 p6 eps)
			p = car(errset(axlPathLine(p 0.0 p6) nil))
			unless(p ok = nil)
		)
		when(ok
			p = car(errset(axlPathArcCenter(p 0.0 p7 nil c3) nil))
			unless(p ok = nil)
		)
		when(ok && !boomflow_pcv_pt_close_p(p7 p8 eps)
			p = car(errset(axlPathLine(p 0.0 p8) nil))
			unless(p ok = nil)
		)
		when(ok
			p = car(errset(axlPathArcCenter(p 0.0 p1 nil c4) nil))
			unless(p ok = nil)
		)

		when(ok && p
			return(p)
		)

		; Polygonal fallback (8 segments per 90-deg corner) for coarse DB precision
		segs = 8
		pts = nil
		cornerSpecs = list(
			list((hw - rad) (-hh + rad) -1.5707963267948966 0.0)
			list((hw - rad) (hh - rad) 0.0 1.5707963267948966)
			list((-hw + rad) (hh - rad) 1.5707963267948966 3.141592653589793)
			list((-hw + rad) (-hh + rad) 3.141592653589793 4.71238898038469)
		)
		foreach(spec cornerSpecs
			let((lcx lcy a0 a1 k a pt)
				lcx = nth(0 spec)
				lcy = nth(1 spec)
				a0 = nth(2 spec)
				a1 = nth(3 spec)
				for(k 0 segs
					a = a0 + (a1 - a0) * float(k) / float(segs)
					pt = funcall(tx (lcx + rad * cos(a)) (lcy + rad * sin(a)))
					when(!pts || !boomflow_pcv_pt_close_p(car(pts) pt eps)
						pts = cons(pt pts)
					)
				)
			)
		)
		pts = reverse(pts)
		when(length(pts) >= 3
			polyPath = car(errset(axlPathStart(list(car(pts))) nil))
			foreach(pt cdr(pts)
				when(polyPath
					polyPath = car(errset(axlPathLine(polyPath 0.0 pt) nil))
				)
			)
			when(polyPath && !boomflow_pcv_pt_close_p(car(last(pts)) car(pts) eps)
				polyPath = car(errset(axlPathLine(polyPath 0.0 car(pts)) nil))
			)
			return(polyPath)
		)
	)
	return(nil)
)
)

; Compute 4-corner r_path bounding box in world units
procedure( boomflow_pcv_rect_bbox(cx cy w h angleDeg)
let((hw hh rad ca sa rx ry)
	hw = float(w) / 2.0
	hh = float(h) / 2.0
	rad = float(angleDeg) * 0.017453292519943295
	ca = abs(cos(rad))
	sa = abs(sin(rad))
	rx = hw * ca + hh * sa
	ry = hw * sa + hh * ca
	list(list(float(cx) - rx float(cy) - ry) list(float(cx) + rx float(cy) + ry))
)
)

; ── Pad Oriented Bounding Box (OBB) Resolution ───────────────────────────────

procedure( boomflow_pcv_valid_pad_p(pad)
let((bb w h fig)
	if(pad && boomflow_pcv_bbox_p(pad->bBox) then
		fig = upperCase(if(stringp(pad->figureName) then pad->figureName else ""))
		if(fig == "NULL" || fig == "" then
			nil
		else
			bb = pad->bBox
			w = abs(float(caadr(bb)) - float(caar(bb)))
			h = abs(float(cadadr(bb)) - float(cadar(bb)))
			w > 0.0001 && h > 0.0001
		)
	else
		nil
	)
)
)

procedure( boomflow_pcv_resolve_pin_pad(pin targetSubLayer)
prog((candidates se lyr pad)
	unless(pin
		return(nil)
	)
	candidates = nil
	when(stringp(targetSubLayer) && targetSubLayer != "" && upperCase(targetSubLayer) != "ALL"
		candidates = cons(boomflow_pcv_ensure_etch_layer(targetSubLayer) candidates)
	)
	se = pin->startEnd
	when(listp(se)
		when(stringp(car(se)) && car(se) != ""
			candidates = cons(boomflow_pcv_ensure_etch_layer(car(se)) candidates)
		)
		when(stringp(cadr(se)) && cadr(se) != ""
			candidates = cons(boomflow_pcv_ensure_etch_layer(cadr(se)) candidates)
		)
	)
	candidates = cons("ETCH/TOP" candidates)
	candidates = cons("ETCH/BOTTOM" candidates)
	candidates = reverse(candidates)

	foreach(c candidates
		when(c != ""
			pad = car(errset(axlDBGetPad(pin c "REGULAR") nil))
			when(boomflow_pcv_valid_pad_p(pad)
				return(list(pad c))
			)
		)
	)
	return(nil)
)
)

; Look up the unrotated padstack definition pad corresponding to instance etch layer.
procedure( boomflow_pcv_find_def_pad(pin instEtchLayer)
prog((def sub etchSubs mirrorSub tryLayers pd)
	def = pin->definition
	unless(def
		return(nil)
	)
	sub = boomflow_pcv_strip_etch_prefix(instEtchLayer)
	tryLayers = list(strcat("ETCH/" sub))
	when(pin->isMirrored
		etchSubs = axlSubclasses("ETCH")
		cond(
			(upperCase(sub) == "TOP" mirrorSub = "BOTTOM")
			(upperCase(sub) == "BOTTOM" mirrorSub = "TOP")
			(etchSubs
				let((idx n)
					n = length(etchSubs)
					idx = 0
					for(i 0 (n - 1)
						when(upperCase(nth(i etchSubs)) == upperCase(sub)
							idx = i
						)
					)
					mirrorSub = nth((n - 1 - idx) etchSubs)
				)
			)
		)
		when(mirrorSub
			tryLayers = cons(strcat("ETCH/" mirrorSub) tryLayers)
		)
	)
	tryLayers = append(tryLayers list("ETCH/TOP" "ETCH/BOTTOM"))
	foreach(tl tryLayers
		pd = car(errset(axlDBGetPad(def tl "REGULAR") nil))
		when(boomflow_pcv_valid_pad_p(pd)
			return(pd)
		)
	)
	; Fallback to first valid REGULAR pad in definition
	when(def->pads
		foreach(dp def->pads
			when(dp && dp->type == "REGULAR" && boomflow_pcv_valid_pad_p(dp)
				return(dp)
			)
		)
	)
	return(nil)
)
)

; Returns DPL-like list: list(centerX centerY halfW halfH angleDeg)
; representing the exact oriented bounding rectangle of pin's REGULAR pad.
procedure( boomflow_pcv_pin_obb(pin targetSubLayer)
prog((resolved pad padLayer px py rot fig bb cx cy hw hh defPad dbb minU maxU minV maxV polys)
	unless(pin && boomflow_pcv_point_p(pin->xy)
		return(nil)
	)
	resolved = boomflow_pcv_resolve_pin_pad(pin targetSubLayer)
	unless(resolved
		return(nil)
	)
	pad = car(resolved)
	padLayer = cadr(resolved)
	px = float(car(pin->xy))
	py = float(cadr(pin->xy))
	rot = boomflow_pcv_norm_angle(pin->rotation)
	fig = upperCase(if(stringp(pad->figureName) then pad->figureName else ""))
	bb = pad->bBox

	; World center from instance pad->bBox (exact for all symmetric pads & offsets)
	cx = px + (float(caar(bb)) + float(caadr(bb))) / 2.0
	cy = py + (float(cadar(bb)) + float(cadadr(bb))) / 2.0

	; 1. Circle / Round pad: invariant under rotation
	when(fig == "CIRCLE" || fig == "ROUND"
		hw = abs(float(caadr(bb)) - float(caar(bb))) / 2.0
		hh = abs(float(cadadr(bb)) - float(cadar(bb))) / 2.0
		return(list(cx cy hw hh rot))
	)

	; 2. Orthogonal rotation (0 / 90 / 180 / 270 deg): instance pad->bBox is exact!
	; Preserve rot and swap half-extents at 90/270 so non-square corner voids & offsets rotate with pad.
	when(boomflow_pcv_is_ortho_angle(rot)
		let((bx by q)
			bx = abs(float(caadr(bb)) - float(caar(bb))) / 2.0
			by = abs(float(cadadr(bb)) - float(cadar(bb))) / 2.0
			q = mod(round(rot / 90.0) 2)
			if(q == 1 then
				return(list(cx cy by bx rot))
			else
				return(list(cx cy bx by rot))
			)
		)
	)

	; 3. Arbitrary angle (e.g. 30 / 45 / 135 deg): use unrotated padstack definition
	defPad = boomflow_pcv_find_def_pad(pin padLayer)
	when(defPad && boomflow_pcv_valid_pad_p(defPad)
		dbb = defPad->bBox
		minU = float(caar(dbb))
		maxU = float(caadr(dbb))
		minV = float(cadar(dbb))
		maxV = float(cadadr(dbb))
		when(pin->isMirrored
			let((tmpMin tmpMax)
				tmpMin = -maxU
				tmpMax = -minU
				minU = tmpMin
				maxU = tmpMax
			)
		)
		let((lu lv wOff)
			lu = (minU + maxU) / 2.0
			lv = (minV + maxV) / 2.0
			wOff = boomflow_pcv_rotate_offset(lu lv rot)
			cx = px + car(wOff)
			cy = py + cadr(wOff)
			hw = abs(maxU - minU) / 2.0
			hh = abs(maxV - minV) / 2.0
			when(hw > 0.0001 && hh > 0.0001
				return(list(cx cy hw hh rot))
			)
		)
	)

	; 4. Final fallback: rotate axlPolyFromDB vertices back by -rot
	polys = car(errset(axlPolyFromDB(pin ?layer padLayer ?padType "REGULAR") nil))
	when(polys
		let((inited rad ca sa)
			rad = -rot * 0.017453292519943295
			ca = cos(rad)
			sa = sin(rad)
			inited = nil
			foreach(pl polys
				foreach(v pl->vertices
					let((pt dx dy u vCoord)
						pt = car(v)
						when(boomflow_pcv_point_p(pt)
							dx = float(car(pt)) - px
							dy = float(cadr(pt)) - py
							u = dx * ca - dy * sa
							vCoord = dx * sa + dy * ca
							if(!inited then
								minU = u maxU = u minV = vCoord maxV = vCoord
								inited = t
							else
								when(u < minU minU = u)
								when(u > maxU maxU = u)
								when(vCoord < minV minV = vCoord)
								when(vCoord > maxV maxV = vCoord)
							)
						)
					)
				)
			)
			when(inited && (maxU - minU) > 0.0001 && (maxV - minV) > 0.0001
				let((wOff)
					wOff = boomflow_pcv_rotate_offset((minU + maxU) / 2.0 (minV + maxV) / 2.0 rot)
					return(list(px + car(wOff) py + cadr(wOff) (maxU - minU) / 2.0 (maxV - minV) / 2.0 rot))
				)
			)
		)
	)

	; Fallback to axis-aligned bbox
	hw = abs(float(caadr(bb)) - float(caar(bb))) / 2.0
	hh = abs(float(cadadr(bb)) - float(cadar(bb))) / 2.0
	return(list(cx cy hw hh 0.0))
)
)

; Compute the 4 corner void descriptors for one pin on one target subclass.
; Each item is: list(rpath poly bbox worldCenterXY)
procedure( boomflow_pcv_build_pin_corners(pin targetSubLayer cfg)
prog((obb cx cy hw hh ang vw vh rad align offX offY baseU baseV signs results)
	obb = boomflow_pcv_pin_obb(pin targetSubLayer)
	unless(obb
		return(nil)
	)
	cx = nth(0 obb)
	cy = nth(1 obb)
	hw = nth(2 obb)
	hh = nth(3 obb)
	ang = nth(4 obb)

	vw = cfg->widthUU
	vh = cfg->heightUU
	rad = cfg->radiusUU
	align = cfg->alignMode
	offX = cfg->offsetXUU
	offY = cfg->offsetYUU

	cond(
		(align == "outer"
			baseU = hw + vw / 2.0 + offX
			baseV = hh + vh / 2.0 + offY
		)
		(align == "inner"
			baseU = max(0.0 (hw - vw / 2.0)) + offX
			baseV = max(0.0 (hh - vh / 2.0)) + offY
		)
		(t ; "center" (default): void center sits on each pad corner vertex
			baseU = hw + offX
			baseV = hh + offY
		)
	)

	signs = '((-1.0 -1.0) (1.0 -1.0) (1.0 1.0) (-1.0 1.0))
	results = nil
	foreach(sg signs
		let((lu lv wOff wcx wcy rpath polys vPoly vBBox)
			lu = car(sg) * baseU
			lv = cadr(sg) * baseV
			wOff = boomflow_pcv_rotate_offset(lu lv ang)
			wcx = cx + car(wOff)
			wcy = cy + cadr(wOff)
			rpath = boomflow_pcv_make_rounded_rect_path(wcx wcy vw vh rad ang)
			when(rpath
				polys = car(errset(axlPolyFromDB(rpath) nil))
				vPoly = if(listp(polys) then car(polys) else nil)
				vBBox = if(vPoly && boomflow_pcv_bbox_p(vPoly->bBox) then
					vPoly->bBox
				else
					boomflow_pcv_rect_bbox(wcx wcy vw vh ang)
				)
				results = cons(list(rpath vPoly vBBox list(wcx wcy)) results)
			)
		)
	)
	return(reverse(results))
)
)

; ── Layer & Selection Helpers ────────────────────────────────────────────────

procedure( boomflow_pcv_parse_layers(layersStr voidMethod)
let((validMembers raw result norm)
	validMembers = if(voidMethod == "keepout" then
		axlSubclasses("ROUTE KEEPOUT")
	else
		axlSubclasses("ETCH")
	)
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

procedure( boomflow_pcv_pin_auto_layers(pin voidMethod)
let((etchSubs rkSubs validSubs se sSub eSub result)
	etchSubs = axlSubclasses("ETCH")
	rkSubs = axlSubclasses("ROUTE KEEPOUT")
	validSubs = if(voidMethod == "keepout" then rkSubs else etchSubs)
	result = nil
	se = pin->startEnd
	sSub = if(listp(se) && stringp(car(se)) then boomflow_pcv_strip_etch_prefix(car(se)) else "")
	eSub = if(listp(se) && stringp(cadr(se)) then boomflow_pcv_strip_etch_prefix(cadr(se)) else "")

	if(pin->isThrough then
		if(voidMethod == "keepout" then
			; For through-hole keepout in auto mode, target start & end outer layers
			foreach(cand list(sSub eSub)
				when(cand != ""
					foreach(m validSubs
						when(upperCase(m) == upperCase(cand) && !member(m result)
							result = cons(m result)
						)
					)
				)
			)
		else
			; For manual copper void in auto mode, inspect every ETCH layer where pin has a valid pad
			foreach(sub etchSubs
				let((pd)
					pd = car(errset(axlDBGetPad(pin strcat("ETCH/" sub) "REGULAR") nil))
					when(boomflow_pcv_valid_pad_p(pd) && !member(sub result)
						result = cons(sub result)
					)
				)
			)
		)
	else
		; SMD pin: target its exact mounting layer
		when(sSub != ""
			foreach(m validSubs
				when(upperCase(m) == upperCase(sSub) && !member(m result)
					result = cons(m result)
				)
			)
		)
	)

	; Safety fallback if startEnd was blank
	unless(result
		let((fb)
			fb = if(pin->isMirrored then "BOTTOM" else "TOP")
			foreach(m validSubs
				when(upperCase(m) == fb && !member(m result)
					result = cons(m result)
				)
			)
		)
	)
	reverse(result)
)
)

procedure( boomflow_pcv_extract_pins_from_objects(objs allowSymbolExpand)
let((seen pins)
	seen = makeTable("bf_pcv_seen_pins" nil)
	pins = nil
	foreach(obj objs
		cond(
			(obj && obj->objType == "pin" && boomflow_pcv_point_p(obj->xy)
				unless(seen[obj]
					seen[obj] = t
					pins = cons(obj pins)
				)
			)
			(allowSymbolExpand && obj && obj->objType == "symbol" && obj->pins
				foreach(p obj->pins
					when(p && p->objType == "pin" && boomflow_pcv_point_p(p->xy) && !seen[p]
						seen[p] = t
						pins = cons(p pins)
					)
				)
			)
			(allowSymbolExpand && obj && obj->objType == "component" && obj->symbol && obj->symbol->pins
				foreach(p obj->symbol->pins
					when(p && p->objType == "pin" && boomflow_pcv_point_p(p->xy) && !seen[p]
						seen[p] = t
						pins = cons(p pins)
					)
				)
			)
		)
	)
	reverse(pins)
)
)

; ── Shape & Void Operations ──────────────────────────────────────────────────

; Collect editable copper shapes on subclass subLayer:
;   - Dynamic shapes from BOUNDARY/<subLayer> (class BOUNDARY holds permanent manual voids)
;   - Static filled shapes from ETCH/<subLayer> where shapeBoundary == nil
; Returns list of list(shpDbid isDynamic outerPolyList)
procedure( boomflow_pcv_collect_layer_shapes(subLayer)
let((items bnds etchs)
	items = nil
	bnds = car(errset(axlDBGetShapes(strcat("BOUNDARY/" subLayer)) nil))
	foreach(b bnds
		when(b && b->shapeIsBoundary && boomflow_pcv_bbox_p(b->bBox)
			items = cons(list(b t nil) items)
		)
	)
	etchs = car(errset(axlDBGetShapes(strcat("ETCH/" subLayer)) nil))
	foreach(s etchs
		when(s && s->shapeBoundary == nil && s->fill && boomflow_pcv_bbox_p(s->bBox)
			items = cons(list(s nil nil) items)
		)
	)
	reverse(items)
)
)

procedure( boomflow_pcv_shape_matches_net_p(shp pin netScope)
	if(netScope == "same" then
		pin->net != nil && shp->net != nil && shp->net == pin->net
	else
		t
	)
)

; Filter out nil placeholders returned by axlPolyOperation (Allegro returns '(nil) for empty sets!)
procedure( boomflow_pcv_filter_valid_polys(polyRes)
let((out)
	out = nil
	when(listp(polyRes)
		foreach(p polyRes
			when(p && (!numberp(p->area) || abs(float(p->area)) > 1e-9)
				out = cons(p out)
			)
		)
	)
	reverse(out)
)
)

procedure( boomflow_pcv_poly_op(polysA polysB op)
let((res)
	if(!polysA || !polysB then
		nil
	else
		res = car(errset(axlPolyOperation(polysA polysB op) nil))
		boomflow_pcv_filter_valid_polys(res)
	)
)
)

procedure( boomflow_pcv_poly_list_area(polys)
let((total)
	total = 0.0
	foreach(p polys
		when(p && numberp(p->area)
			total = total + abs(float(p->area))
		)
	)
	total
)
)

; Returns t if >= 99% of vPoly's area is covered by existing void dbids/polys.
procedure( boomflow_pcv_poly_covered_p(vPoly hitPolys)
let((origArea rem remArea)
	if(!vPoly || !hitPolys then
		nil
	else
		origArea = if(numberp(vPoly->area) then abs(float(vPoly->area)) else 0.0)
		rem = boomflow_pcv_poly_op(list(vPoly) hitPolys 'ANDNOT)
		if(!rem then
			t
		else
			if(origArea > 0.0 then
				remArea = boomflow_pcv_poly_list_area(rem)
				remArea <= origArea * 0.01
			else
				nil
			)
		)
	)
)
)

; Returns t if vPoly is already covered by existing void dbids or pending corner entries.
procedure( boomflow_pcv_already_covered_by_voids_p(vPoly vBBox existingVoids @optional pendingEntries)
prog((hitPolys)
	unless(vPoly && (existingVoids || pendingEntries)
		return(nil)
	)
	hitPolys = nil
	foreach(vd existingVoids
		when(vd && boomflow_pcv_bbox_intersects_p(vBBox vd->bBox)
			let((vp)
				vp = boomflow_pcv_filter_valid_polys(car(errset(axlPolyFromDB(vd) nil)))
				foreach(p vp
					hitPolys = cons(p hitPolys)
				)
			)
		)
	)
	foreach(entry pendingEntries
		when(cadr(entry) && boomflow_pcv_bbox_intersects_p(vBBox nth(2 entry))
			hitPolys = cons(cadr(entry) hitPolys)
		)
	)
	return(boomflow_pcv_poly_covered_p(vPoly hitPolys))
)
)

; Same helper for existing ROUTE KEEPOUT shapes
procedure( boomflow_pcv_already_covered_by_keepouts_p(vPoly vBBox existingRk)
prog((hitPolys)
	unless(vPoly && existingRk
		return(nil)
	)
	hitPolys = nil
	foreach(rk existingRk
		when(rk && boomflow_pcv_bbox_intersects_p(vBBox rk->bBox)
			let((rp)
				rp = boomflow_pcv_filter_valid_polys(car(errset(axlPolyFromDB(rk) nil)))
				foreach(p rp
					hitPolys = cons(p hitPolys)
				)
			)
		)
	)
	return(boomflow_pcv_poly_covered_p(vPoly hitPolys))
)
)

; Check if a corner void intersects a shape's polygon.
; Returns: 'outside | 'inside | 'straddle
procedure( boomflow_pcv_classify_vs_shape(vPoly vBBox shp outerPolyCache)
prog((outerPolys inter outside)
	unless(boomflow_pcv_bbox_intersects_p(vBBox shp->bBox)
		return('outside)
	)
	outerPolys = outerPolyCache[shp]
	unless(outerPolys
		let((raw)
			raw = boomflow_pcv_filter_valid_polys(car(errset(axlPolyFromDB(shp) nil)))
			outerPolys = raw
			when(outerPolys
				outerPolyCache[shp] = outerPolys
			)
		)
	)
	unless(outerPolys
		return('outside)
	)
	unless(vPoly
		return('inside)
	)
	inter = boomflow_pcv_poly_op(list(vPoly) outerPolys 'AND)
	unless(inter
		return('outside)
	)
	let((origArea interArea outArea)
		origArea = if(numberp(vPoly->area) then abs(float(vPoly->area)) else 0.0)
		interArea = boomflow_pcv_poly_list_area(inter)
		; Ignore sub-1% arc quantization tangent slivers from previously notched edges
		when(origArea > 0.0 && interArea <= origArea * 0.01
			return('outside)
		)
		outside = boomflow_pcv_poly_op(list(vPoly) outerPolys 'ANDNOT)
		if(outside then
			outArea = boomflow_pcv_poly_list_area(outside)
			if(origArea > 0.0 && outArea <= origArea * 0.005 then
				return('inside)
			else
				return('straddle)
			)
		else
			return('inside)
		)
	)
)
)

procedure( boomflow_pcv_static_needs_boolean_p(vPoly vBBox existingVoids pendingEntries)
prog((hitPolys inter origArea)
	unless(vPoly && (existingVoids || pendingEntries)
		return(nil)
	)
	hitPolys = nil
	foreach(vd existingVoids
		when(vd && boomflow_pcv_bbox_intersects_p(vBBox vd->bBox)
			foreach(p boomflow_pcv_filter_valid_polys(car(errset(axlPolyFromDB(vd) nil)))
				hitPolys = cons(p hitPolys)
			)
		)
	)
	foreach(entry pendingEntries
		when(cadr(entry) && boomflow_pcv_bbox_intersects_p(vBBox nth(2 entry))
			hitPolys = cons(cadr(entry) hitPolys)
		)
	)
	unless(hitPolys
		return(nil)
	)
	inter = boomflow_pcv_poly_op(list(vPoly) hitPolys 'AND)
	unless(inter
		return(nil)
	)
	origArea = if(numberp(vPoly->area) then abs(float(vPoly->area)) else 0.0)
	return(origArea <= 0.0 || boomflow_pcv_poly_list_area(inter) > origArea * 0.005)
)
)

; Copy user-friendly properties from old static shape to replacement static shape
procedure( boomflow_pcv_copy_shape_props(srcShp dstShp)
let((propVal)
	when(srcShp && dstShp && srcShp->prop
		foreach(pName '(FIXED NO_DRC NO_SHAPE_CONNECT DYN_CLEARANCE_TYPE DYN_THERMAL_CON_TYPE)
			propVal = get(srcShp->prop pName)
			when(propVal != nil
				errset(axlDBAddProp(dstShp list(symbolToString(pName) propVal)) nil)
			)
		)
	)
	t
)
)

; Apply a batch of pending corner entries to ONE static shape using boolean ANDNOT
; when any corner straddles the outer boundary.
; Returns number of applied voids (or 0 on failure, leaving original shape intact).
procedure( boomflow_pcv_notch_static_shape(statShp pendingEntries)
prog((voidPolys basePolys voidPolyList diffPolys layerName netName fillSpec createdShapes)
	layerName = statShp->layer
	netName = if(statShp->net && statShp->net->name then statShp->net->name else nil)
	fillSpec = or(statShp->fill t)

	basePolys = boomflow_pcv_filter_valid_polys(car(errset(axlPolyFromDB(statShp) nil)))
	unless(basePolys
		return(0)
	)

	; Subtract existing voids too so axlDBCreateShape reproduces existing cutouts
	voidPolyList = nil
	foreach(vd statShp->voids
		let((vp)
			vp = boomflow_pcv_filter_valid_polys(car(errset(axlPolyFromDB(vd) nil)))
			foreach(p vp
				voidPolyList = cons(p voidPolyList)
			)
		)
	)
	when(voidPolyList
		let((withOldVoids)
			withOldVoids = boomflow_pcv_poly_op(basePolys voidPolyList 'ANDNOT)
			when(withOldVoids
				basePolys = withOldVoids
			)
		)
	)

	voidPolys = nil
	foreach(entry pendingEntries
		when(cadr(entry)
			voidPolys = cons(cadr(entry) voidPolys)
		)
	)
	unless(voidPolys
		return(0)
	)

	diffPolys = boomflow_pcv_poly_op(basePolys voidPolys 'ANDNOT)
	unless(diffPolys
		; Voiding would completely erase the entire static shape -> abort safely
		return(0)
	)

	createdShapes = nil
	foreach(dp diffPolys
		let((res db)
			res = if(netName then
				car(errset(axlDBCreateShape(dp fillSpec layerName netName) nil))
			else
				car(errset(axlDBCreateShape(dp fillSpec layerName) nil))
			)
			db = boomflow_pcv_unwrap_dbid(res)
			when(db
				boomflow_pcv_copy_shape_props(statShp db)
				createdShapes = cons(db createdShapes)
			)
		)
	)

	if(createdShapes then
		errset(axlDeleteObject(statShp) nil)
		return(length(pendingEntries))
	else
		return(0)
	)
)
)

; Core batch executor for a list of pins (used by BOTH Pick and ApplySelected).
; Assumes caller manages transaction and (optionally) axlDBCloak.
; Returns DPL with stats:
;   pinsProcessed, cornersTarget, cornersVoided, cornersSkipped,
;   cornersNoCopper, cornersError, shapesModified, keepoutsCreated, touchedDynShapes
procedure( boomflow_pcv_process_pins(pins cfg)
let((stats layerShapesCache outerPolyCache rkShapesCache shapeQueue shapeIsDyn shapeHasStraddle queuedShapes touchedDyn)
	stats = ncons(nil)
	stats->pinsProcessed = 0
	stats->cornersTarget = 0
	stats->cornersVoided = 0
	stats->cornersSkipped = 0
	stats->cornersNoCopper = 0
	stats->cornersError = 0
	stats->shapesModified = 0
	stats->keepoutsCreated = 0
	stats->touchedDynShapes = nil

	layerShapesCache = makeTable("bf_pcv_lsc" nil)
	outerPolyCache = makeTable("bf_pcv_opc" nil)
	rkShapesCache = makeTable("bf_pcv_rkc" nil)
	shapeQueue = makeTable("bf_pcv_sq" nil)
	shapeIsDyn = makeTable("bf_pcv_sid" nil)
	shapeHasStraddle = makeTable("bf_pcv_shs" nil)
	queuedShapes = nil
	touchedDyn = nil

	if(cfg->voidMethod == "keepout" then
		; ── ROUTE KEEPOUT MODE ───────────────────────────────────────────────
		foreach(pin pins
			let((pinLayers)
				pinLayers = if(cfg->layerMode == "manual" then
					cfg->layers
				else
					boomflow_pcv_pin_auto_layers(pin "keepout")
				)
				when(pinLayers
					stats->pinsProcessed = stats->pinsProcessed + 1
					foreach(sub pinLayers
						let((layerName corners rkList)
							layerName = strcat("ROUTE KEEPOUT/" sub)
							unless(rkShapesCache[sub]
								let((allRk)
									allRk = car(errset(axlDBGetShapes(layerName) nil))
									rkShapesCache[sub] = if(allRk then allRk else 'empty)
								)
							)
							rkList = if(rkShapesCache[sub] == 'empty then nil else rkShapesCache[sub])
							corners = boomflow_pcv_build_pin_corners(pin sub cfg)
							if(!corners then
								stats->cornersError = stats->cornersError + 4
							else
								foreach(c corners
									let((rpath vPoly vBBox res shpDbid)
										stats->cornersTarget = stats->cornersTarget + 1
										rpath = nth(0 c)
										vPoly = nth(1 c)
										vBBox = nth(2 c)
										if(cfg->skipExisting && boomflow_pcv_already_covered_by_keepouts_p(vPoly vBBox rkList) then
											stats->cornersSkipped = stats->cornersSkipped + 1
										else
											res = car(errset(axlDBCreateShape(rpath t layerName) nil))
											shpDbid = boomflow_pcv_unwrap_dbid(res)
											if(shpDbid then
												when(cfg->allowPins
													errset(axlDBAddProp(shpDbid list("pins_allowed" t)) nil)
												)
												when(cfg->allowVias
													errset(axlDBAddProp(shpDbid list("vias_allowed" t)) nil)
												)
												when(cfg->allowRoutes
													errset(axlDBAddProp(shpDbid list("routes_allowed" t)) nil)
												)
												rkList = cons(shpDbid rkList)
												rkShapesCache[sub] = rkList
												stats->keepoutsCreated = stats->keepoutsCreated + 1
												stats->cornersVoided = stats->cornersVoided + 1
											else
												stats->cornersError = stats->cornersError + 1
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
	else
		; ── MANUAL COPPER VOID MODE (DEFAULT) ────────────────────────────────
		; Phase 1: Plan & group all corner voids per target copper shape
		foreach(pin pins
			let((pinLayers)
				pinLayers = if(cfg->layerMode == "manual" then
					cfg->layers
				else
					boomflow_pcv_pin_auto_layers(pin "void")
				)
				when(pinLayers
					stats->pinsProcessed = stats->pinsProcessed + 1
					foreach(sub pinLayers
						let((layerItems corners)
							unless(layerShapesCache[sub]
								let((found)
									found = boomflow_pcv_collect_layer_shapes(sub)
									layerShapesCache[sub] = if(found then found else 'empty)
								)
							)
							layerItems = if(layerShapesCache[sub] == 'empty then nil else layerShapesCache[sub])
							corners = boomflow_pcv_build_pin_corners(pin sub cfg)
							if(!corners then
								stats->cornersError = stats->cornersError + 4
							else
								foreach(c corners
									let((rpath vPoly vBBox hitAny queuedAny skippedAny)
										stats->cornersTarget = stats->cornersTarget + 1
										rpath = nth(0 c)
										vPoly = nth(1 c)
										vBBox = nth(2 c)
										hitAny = nil
										queuedAny = nil
										skippedAny = nil
										foreach(item layerItems
											let((shp isDyn cls)
												shp = nth(0 item)
												isDyn = nth(1 item)
												when(boomflow_pcv_shape_matches_net_p(shp pin cfg->netScope) && boomflow_pcv_bbox_intersects_p(vBBox shp->bBox)
													if(cfg->skipExisting && boomflow_pcv_already_covered_by_voids_p(vPoly vBBox shp->voids shapeQueue[shp]) then
														hitAny = t
														skippedAny = t
													else
														cls = boomflow_pcv_classify_vs_shape(vPoly vBBox shp outerPolyCache)
														when(cls == 'inside || cls == 'straddle
															hitAny = t
															unless(shapeQueue[shp]
																queuedShapes = cons(shp queuedShapes)
																shapeIsDyn[shp] = isDyn
															)
															when(!isDyn && (cls == 'straddle || boomflow_pcv_static_needs_boolean_p(vPoly vBBox shp->voids shapeQueue[shp]))
																shapeHasStraddle[shp] = t
															)
															shapeQueue[shp] = cons(c shapeQueue[shp])
															queuedAny = t
														)
													)
												)
											)
										)
										cond(
											(!hitAny stats->cornersNoCopper = stats->cornersNoCopper + 1)
											(!queuedAny && skippedAny stats->cornersSkipped = stats->cornersSkipped + 1)
										)
									)
								)
							)
						)
					)
				)
			)
		)

		; Phase 2: Execute batched void insertions (1 open/close cycle per copper shape!)
		foreach(shp reverse(queuedShapes)
			let((entries isDyn hasStraddle openShp addedThisShape closeRes)
				entries = reverse(shapeQueue[shp])
				isDyn = shapeIsDyn[shp]
				hasStraddle = shapeHasStraddle[shp]
				addedThisShape = 0

				if(!isDyn && hasStraddle then
					; Static shape with edge-straddling cutout: clean boolean ANDNOT notch
					addedThisShape = boomflow_pcv_notch_static_shape(shp entries)
					if(addedThisShape > 0 then
						stats->shapesModified = stats->shapesModified + 1
						stats->cornersVoided = stats->cornersVoided + addedThisShape
					else
						stats->cornersError = stats->cornersError + length(entries)
					)
				else
					; Dynamic shape (BOUNDARY) or interior-only static shape (ETCH):
					; Open once -> create all voids with native arcs -> unconditionally close!
					boomflow_pcv_ensure_no_open_shape()
					openShp = car(errset(axlDBOpenShape(shp) nil))
					if(openShp then
						foreach(entry entries
							let((vRes)
								vRes = car(errset(axlDBCreateVoid(openShp nth(0 entry)) nil))
								if(vRes then
									addedThisShape = addedThisShape + 1
								else
									stats->cornersError = stats->cornersError + 1
								)
							)
						)
						closeRes = car(errset(axlDBCreateCloseShape(openShp t) nil))
						boomflow_pcv_ensure_no_open_shape()
						when(addedThisShape > 0
							stats->shapesModified = stats->shapesModified + 1
							stats->cornersVoided = stats->cornersVoided + addedThisShape
							when(isDyn
								let((closedDb)
									closedDb = boomflow_pcv_unwrap_dbid(closeRes)
									touchedDyn = cons(or(closedDb shp) touchedDyn)
								)
							)
						)
					else
						stats->cornersError = stats->cornersError + length(entries)
					)
				)
			)
		)
		stats->touchedDynShapes = touchedDyn
	)

	stats
)
)

procedure( boomflow_pcv_update_dynamic_shapes(touchedDyn fullBoard)
	if(fullBoard then
		errset(axlShapeDynamicUpdate(nil t) nil)
	else
		foreach(bnd touchedDyn
			when(bnd
				errset(axlShapeDynamicUpdate(bnd t) nil)
			)
		)
	)
	t
)

; Build & validate config DPL from raw bridge arguments.
; Returns list(t cfgDpl) or list(nil errorMessage)
procedure( boomflow_pcv_build_config(widthVal heightVal radiusVal unit alignMode offsetXVal offsetYVal voidMethod layerMode layersStr netScope allowPins allowVias allowRoutes autoUpdateShape skipExisting)
prog((cfg wNum hNum rNum oxNum oyNum u method lMode nScope align layers wUU hUU rUU oxUU oyUU)
	wNum = boomflow_pcv_num(widthVal 10.0)
	hNum = boomflow_pcv_num(heightVal 10.0)
	rNum = boomflow_pcv_num(radiusVal 2.5)
	oxNum = boomflow_pcv_num(offsetXVal 0.0)
	oyNum = boomflow_pcv_num(offsetYVal 0.0)

	when(wNum <= 0.0 || hNum <= 0.0
		return(list(nil "Void width and height must be greater than 0."))
	)
	when(rNum < 0.0
		return(list(nil "Corner radius must be >= 0."))
	)

	u = if(stringp(unit) && lowerCase(unit) == "mm" then "mm" else "mil")
	method = if(stringp(voidMethod) && lowerCase(voidMethod) == "keepout" then "keepout" else "void")
	lMode = if(stringp(layerMode) && lowerCase(layerMode) == "manual" then "manual" else "auto")
	nScope = if(stringp(netScope) && lowerCase(netScope) == "same" then "same" else "all")
	align = lowerCase(if(stringp(alignMode) then alignMode else "center"))
	unless(member(align '("center" "outer" "inner"))
		align = "center"
	)

	layers = nil
	when(lMode == "manual"
		layers = boomflow_pcv_parse_layers(layersStr method)
		unless(layers
			return(list(nil "No valid target layers selected."))
		)
	)

	wUU = boomflow_pcv_to_uu(wNum u)
	hUU = boomflow_pcv_to_uu(hNum u)
	rUU = boomflow_pcv_to_uu(min(rNum min(wNum hNum) / 2.0) u)
	oxUU = boomflow_pcv_to_uu(oxNum u)
	oyUU = boomflow_pcv_to_uu(oyNum u)

	unless(numberp(wUU) && wUU > 0.0 && numberp(hUU) && hUU > 0.0
		return(list(nil "Failed to convert void dimensions to design units."))
	)

	cfg = ncons(nil)
	cfg->widthVal = wNum
	cfg->heightVal = hNum
	cfg->radiusVal = min(rNum min(wNum hNum) / 2.0)
	cfg->unit = u
	cfg->widthUU = wUU
	cfg->heightUU = hUU
	cfg->radiusUU = max(0.0 rUU)
	cfg->alignMode = align
	cfg->offsetXUU = oxUU
	cfg->offsetYUU = oyUU
	cfg->voidMethod = method
	cfg->layerMode = lMode
	cfg->layers = layers
	cfg->netScope = nScope
	cfg->allowPins = boomflow_pcv_bool(allowPins)
	cfg->allowVias = boomflow_pcv_bool(allowVias)
	cfg->allowRoutes = boomflow_pcv_bool(allowRoutes)
	cfg->autoUpdateShape = boomflow_pcv_bool(autoUpdateShape)
	cfg->skipExisting = boomflow_pcv_bool(skipExisting)

	return(list(t cfg))
)
)

; ── Public Entry 1: Query Board Context ──────────────────────────────────────

procedure( boomflow_PadCornerVoid_GetContext()
prog((design designName designUnits unitStr etchSubs rkSubs etchJsonItems rkJsonItems selPins)
	design = axlDBGetDesign()
	unless(design
		return("{\"ok\":false,\"error\":\"No design is open in Allegro.\"}")
	)

	designName = or(design->name axlCurrentDesign() "unnamed.brd")
	designUnits = car(axlDBGetDesignUnits())
	let((uLow)
		uLow = lowerCase(if(stringp(designUnits) then designUnits else sprintf(nil "%L" designUnits)))
		unitStr = if(or(rexMatchp("millimeter" uLow) uLow == "mm") then "mm" else "mil")
	)

	etchSubs = axlSubclasses("ETCH")
	rkSubs = axlSubclasses("ROUTE KEEPOUT")

	etchJsonItems = nil
	foreach(sub etchSubs
		let((xs layerType dynCnt statCnt etchs)
			xs = car(errset(axlGetParam(strcat("paramLayerGroup:ETCH/paramLayer:" sub)) nil))
			layerType = if(xs && xs->subclassType && rexMatchp("PLANE" upperCase(sprintf(nil "%L" xs->subclassType))) then
				"PLANE"
			else
				"CONDUCTOR"
			)
			dynCnt = length(car(errset(axlDBGetShapes(strcat("BOUNDARY/" sub)) nil)))
			statCnt = 0
			etchs = car(errset(axlDBGetShapes(strcat("ETCH/" sub)) nil))
			foreach(s etchs
				when(s && s->shapeBoundary == nil && s->fill
					statCnt = statCnt + 1
				)
			)
			etchJsonItems = cons(
				sprintf(nil "{\"name\":%s,\"layerType\":%s,\"dynamicShapes\":%d,\"staticShapes\":%d}"
					boomflow_pcv_json_str(sub)
					boomflow_pcv_json_str(layerType)
					dynCnt
					statCnt
				)
				etchJsonItems
			)
		)
	)
	etchJsonItems = reverse(etchJsonItems)

	rkJsonItems = nil
	foreach(sub rkSubs
		let((isEtch layerType xs)
			isEtch = member(sub etchSubs) != nil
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
			rkJsonItems = cons(
				sprintf(nil "{\"name\":%s,\"isEtch\":%s,\"layerType\":%s}"
					boomflow_pcv_json_str(sub)
					if(isEtch then "true" else "false")
					boomflow_pcv_json_str(layerType)
				)
				rkJsonItems
			)
		)
	)
	rkJsonItems = reverse(rkJsonItems)

	selPins = boomflow_pcv_extract_pins_from_objects(car(errset(axlGetSelSet() nil)) t)

	return(sprintf(nil
		"{\"ok\":true,\"designName\":%s,\"units\":%s,\"etchLayers\":[%s],\"keepoutLayers\":[%s],\"selectedPinCount\":%d}"
		boomflow_pcv_json_str(designName)
		boomflow_pcv_json_str(unitStr)
		buildString(etchJsonItems ",")
		buildString(rkJsonItems ",")
		length(selPins)
	))
)
)

; ── Public Entry 2: Interactive Pick / Box-Select Mode ───────────────────────

procedure( boomflow_pcv_commit_all_tx()
	boomflow_pcv_ensure_no_open_shape()
	while(boomflow_pcv_state->stepTxStack
		let((stx)
			stx = car(boomflow_pcv_state->stepTxStack)
			boomflow_pcv_state->stepTxStack = cdr(boomflow_pcv_state->stepTxStack)
			when(stx
				errset(axlDBTransactionCommit(stx) nil)
			)
		)
	)
	when(boomflow_pcv_state->pickTx
		errset(axlDBTransactionCommit(boomflow_pcv_state->pickTx) nil)
		boomflow_pcv_state->pickTx = nil
	)
	t
)

procedure( boomflow_pcv_rollback_all_tx()
	boomflow_pcv_ensure_no_open_shape()
	while(boomflow_pcv_state->stepTxStack
		let((stx)
			stx = car(boomflow_pcv_state->stepTxStack)
			boomflow_pcv_state->stepTxStack = cdr(boomflow_pcv_state->stepTxStack)
			when(stx
				errset(axlDBTransactionRollback(stx) nil)
			)
		)
	)
	when(boomflow_pcv_state->pickTx
		errset(axlDBTransactionRollback(boomflow_pcv_state->pickTx) nil)
		boomflow_pcv_state->pickTx = nil
	)
	t
)

procedure( boomflow_pcv_emit_pick_state(stateName)
	when(getd('boomflow_bridge_emit_event)
		errset(boomflow_bridge_emit_event("pick.state" sprintf(nil "{\"tool\":\"pad-corner-void\",\"state\":%s}" boomflow_pcv_json_str(stateName))) t)
	)
)

procedure( boomflow_pcv_pick_done()
	boomflow_pcv_state->pickContinue = nil
	boomflow_pcv_commit_all_tx()
	boomflow_pcv_emit_pick_state("done")
	axlCancelEnterFun()
)

procedure( boomflow_pcv_pick_oops()
	boomflow_pcv_ensure_no_open_shape()
	if(boomflow_pcv_state->stepTxStack then
		let((stx)
			stx = car(boomflow_pcv_state->stepTxStack)
			boomflow_pcv_state->stepTxStack = cdr(boomflow_pcv_state->stepTxStack)
			when(stx
				errset(axlDBTransactionRollback(stx) nil)
			)
			when(boomflow_pcv_state->cfg && boomflow_pcv_state->cfg->autoUpdateShape
				errset(axlShapeDynamicUpdate(nil t) nil)
			)
			axlMsgPut("BoomFlow PadCornerVoid: Undid last step (%d step(s) remaining)." length(boomflow_pcv_state->stepTxStack))
		)
	else
		axlMsgPut("BoomFlow PadCornerVoid: Nothing left to undo.")
	)
)

procedure( boomflow_pcv_pick_cancel()
	boomflow_pcv_state->pickContinue = nil
	boomflow_pcv_rollback_all_tx()
	when(boomflow_pcv_state->cfg && boomflow_pcv_state->cfg->autoUpdateShape
		errset(axlShapeDynamicUpdate(nil t) nil)
	)
	boomflow_pcv_emit_pick_state("cancelled")
	axlCancelEnterFun()
)

procedure( boomflow_PadCornerVoid_PickCmd()
prog((cfg savedFilter myPopup prevPopup sel pins stats runRet stepTx)
	unless(axlDBGetDesign()
		axlMsgPut("BoomFlow PadCornerVoid: No design is open.")
		return(nil)
	)
	cfg = boomflow_pcv_state->cfg
	unless(cfg
		axlMsgPut("BoomFlow PadCornerVoid: Configuration not initialized.")
		return(nil)
	)

	; Ensure ROUTE KEEPOUT layers are visible in keepout mode for immediate feedback
	when(cfg->voidMethod == "keepout"
		if(cfg->layerMode == "manual" && cfg->layers then
			foreach(sub cfg->layers
				errset(axlVisibleLayer(strcat("ROUTE KEEPOUT/" sub) t) nil)
			)
		else
			errset(axlVisibleLayer("ROUTE KEEPOUT/TOP" t) nil)
			errset(axlVisibleLayer("ROUTE KEEPOUT/BOTTOM" t) nil)
		)
		errset(axlVisibleUpdate(t) nil)
	)

	; Save Find Filter and install custom RMB popup
	savedFilter = list(
		axlGetFindFilter(nil)
		axlGetFindFilter(t)
	)
	myPopup = axlUIPopupDefine(nil
		list(
			list("Done" 'boomflow_pcv_pick_done)
			list("Oops" 'boomflow_pcv_pick_oops)
			list("Cancel" 'boomflow_pcv_pick_cancel)
		)
	)
	prevPopup = axlUIPopupSet(myPopup)

	boomflow_pcv_state->stepTxStack = nil
	boomflow_pcv_state->pickTx = axlDBTransactionStart()
	axlDBTransactionMark(boomflow_pcv_state->pickTx)
	boomflow_pcv_state->pickContinue = t

	axlClearSelSet()
	axlSetFindFilter(?enabled '("NOALL" "PINS") ?onButtons '("NOALL" "PINS"))

	while(boomflow_pcv_state->pickContinue
		axlClearSelSet()
		axlDehighlightObject(nil)
		if(axlSelect(?prompt sprintf(nil "BoomFlow PadCornerVoid (%.4g x %.4g %s, R=%.4g): Click or drag-box pad(s). RMB -> Done/Oops/Cancel." cfg->widthVal cfg->heightVal cfg->unit cfg->radiusVal)) then
			sel = axlGetSelSet()
			pins = boomflow_pcv_extract_pins_from_objects(sel nil)
			if(!pins then
				axlMsgPut("BoomFlow PadCornerVoid: No component pads selected.")
			else
				; Nested per-step transaction ensures exact multi-step Oops even after axlShapeDynamicUpdate
				stepTx = axlDBTransactionStart()
				axlDBTransactionMark(stepTx)
				stats = nil
				runRet = errset(
					progn(
						stats = boomflow_pcv_process_pins(pins cfg)
						boomflow_pcv_ensure_no_open_shape()
						t
					)
					t
				)
				if(runRet && stats then
					if(stats->cornersVoided > 0 then
						when(cfg->autoUpdateShape
							if(cfg->voidMethod == "keepout" then
								boomflow_pcv_update_dynamic_shapes(nil t)
							else
								boomflow_pcv_update_dynamic_shapes(stats->touchedDynShapes nil)
							)
						)
						boomflow_pcv_state->stepTxStack = cons(stepTx boomflow_pcv_state->stepTxStack)
						if(cfg->voidMethod == "keepout" then
							axlMsgPut("BoomFlow PadCornerVoid: %d pad(s) -> created %d keepout(s), skipped %d."
								stats->pinsProcessed stats->keepoutsCreated stats->cornersSkipped)
						else
							axlMsgPut("BoomFlow PadCornerVoid: %d pad(s) -> voided %d corner(s) on %d shape(s) (skipped %d, no copper %d)."
								stats->pinsProcessed stats->cornersVoided stats->shapesModified stats->cornersSkipped stats->cornersNoCopper)
						)
					else
						; No DB changes: roll back empty stepTx so Oops never wastes a step
						errset(axlDBTransactionRollback(stepTx) nil)
						cond(
							(stats->cornersSkipped > 0
								axlMsgPut("BoomFlow PadCornerVoid: All %d matching corner(s) on %d pad(s) are already voided (skipped)."
									stats->cornersSkipped stats->pinsProcessed)
							)
							(stats->cornersNoCopper > 0
								axlMsgPut("BoomFlow PadCornerVoid: %d pad(s) selected, but no matching copper pour overlapped their corners."
									stats->pinsProcessed)
							)
							(t
								axlMsgPut("BoomFlow PadCornerVoid: Could not void corners for selected pad(s).")
							)
						)
					)
				else
					boomflow_pcv_ensure_no_open_shape()
					errset(axlDBTransactionRollback(stepTx) nil)
					axlMsgPut("BoomFlow PadCornerVoid: Error while voiding corners; reverted last step.")
				)
			)
		else
			boomflow_pcv_state->pickContinue = nil
		)
	)

	boomflow_pcv_commit_all_tx()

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

axlCmdRegister("bf_pad_corner_void_pick" 'boomflow_PadCornerVoid_PickCmd ?cmdType "interactive")

procedure( boomflow_PadCornerVoid_StartPick(widthVal heightVal radiusVal unit alignMode offsetXVal offsetYVal voidMethod layerMode layersStr netScope allowPins allowVias allowRoutes autoUpdateShape skipExisting)
prog((design built cfg)
	design = axlDBGetDesign()
	unless(design
		return("{\"ok\":false,\"error\":\"No design is open in Allegro.\"}")
	)

	built = boomflow_pcv_build_config(
		widthVal heightVal radiusVal unit alignMode offsetXVal offsetYVal
		voidMethod layerMode layersStr netScope
		allowPins allowVias allowRoutes autoUpdateShape skipExisting
	)
	unless(car(built)
		return(sprintf(nil "{\"ok\":false,\"error\":%s}" boomflow_pcv_json_str(cadr(built))))
	)
	cfg = cadr(built)
	boomflow_pcv_state->cfg = cfg

	; Queue interactive command without blocking the TCP bridge
	boomflow_pcv_emit_pick_state("started")
	axlShell("bf_pad_corner_void_pick")

	return(sprintf(nil
		"{\"ok\":true,\"mode\":\"pick\",\"voidMethod\":%s,\"layerMode\":%s,\"layers\":%s}"
		boomflow_pcv_json_str(cfg->voidMethod)
		boomflow_pcv_json_str(cfg->layerMode)
		boomflow_pcv_json_str(if(cfg->layers then buildString(cfg->layers ",") else "AUTO"))
	))
)
)

; ── Public Entry 3: Apply to Current Allegro Selection ───────────────────────

procedure( boomflow_PadCornerVoid_ApplySelected(widthVal heightVal radiusVal unit alignMode offsetXVal offsetYVal voidMethod layerMode layersStr netScope allowPins allowVias allowRoutes autoUpdateShape skipExisting)
prog((design built cfg sel pins tx stats runRet)
	design = axlDBGetDesign()
	unless(design
		return("{\"ok\":false,\"error\":\"No design is open in Allegro.\"}")
	)

	built = boomflow_pcv_build_config(
		widthVal heightVal radiusVal unit alignMode offsetXVal offsetYVal
		voidMethod layerMode layersStr netScope
		allowPins allowVias allowRoutes autoUpdateShape skipExisting
	)
	unless(car(built)
		return(sprintf(nil "{\"ok\":false,\"error\":%s}" boomflow_pcv_json_str(cadr(built))))
	)
	cfg = cadr(built)

	sel = car(errset(axlGetSelSet() nil))
	pins = boomflow_pcv_extract_pins_from_objects(sel t)
	unless(pins
		return("{\"ok\":false,\"error\":\"No pads or components are currently selected in Allegro.\"}")
	)

	tx = axlDBTransactionStart()
	axlDBTransactionMark(tx)

	stats = nil
	runRet = errset(
		axlDBCloak(
			progn(
				stats = boomflow_pcv_process_pins(pins cfg)
				boomflow_pcv_ensure_no_open_shape()
				t
			)
			'shape
		)
		t
	)

	boomflow_pcv_ensure_no_open_shape()

	if(runRet && stats then
		axlDBTransactionCommit(tx)
		when(cfg->voidMethod == "keepout" && stats->keepoutsCreated > 0
			if(cfg->layerMode == "manual" && cfg->layers then
				foreach(sub cfg->layers
					errset(axlVisibleLayer(strcat("ROUTE KEEPOUT/" sub) t) nil)
				)
			else
				errset(axlVisibleLayer("ROUTE KEEPOUT/TOP" t) nil)
				errset(axlVisibleLayer("ROUTE KEEPOUT/BOTTOM" t) nil)
			)
		)
		when(cfg->autoUpdateShape && stats->cornersVoided > 0
			if(cfg->voidMethod == "keepout" then
				boomflow_pcv_update_dynamic_shapes(nil t)
			else
				boomflow_pcv_update_dynamic_shapes(stats->touchedDynShapes nil)
			)
		)
		errset(axlVisibleUpdate(t) nil)
		return(sprintf(nil
			"{\"ok\":true,\"mode\":\"selected\",\"voidMethod\":%s,\"pinsProcessed\":%d,\"cornersTarget\":%d,\"cornersVoided\":%d,\"cornersSkipped\":%d,\"cornersNoCopper\":%d,\"cornersError\":%d,\"shapesModified\":%d,\"keepoutsCreated\":%d}"
			boomflow_pcv_json_str(cfg->voidMethod)
			stats->pinsProcessed
			stats->cornersTarget
			stats->cornersVoided
			stats->cornersSkipped
			stats->cornersNoCopper
			stats->cornersError
			stats->shapesModified
			stats->keepoutsCreated
		))
	else
		errset(axlDBTransactionRollback(tx) nil)
		return("{\"ok\":false,\"error\":\"Execution failed in Allegro; all changes were rolled back.\"}")
	)
)
)
