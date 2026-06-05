/* BoomFlow Quick Grids tool.
 *
 * Quickly switch the Allegro working grid using a mil or mm value.
 *
 * Based on kevin wong's "quick_grids" grid switcher, adapted for the
 * BoomFlow TCP bridge: instead of popping an Allegro form, the entry
 * procedure takes a grid value plus its unit and returns a status string
 * ("QUICK_GRIDS_FAILED:<message>" on error, t on success) so the desktop
 * app can drive grid changes from its own UI.
 */

procedure( boomflow_QuickGrids_ApplyGrid(gridnum)
let((grid)
	grid = axlDBGridGet("TOP")
	unless(grid
		return(nil)
	)
	grid->name = 'all
	grid->xGrids = gridnum
	grid->yGrids = gridnum
	axlDBGridSet(grid)
	t
)
)


procedure( boomflow_QuickGrids_SetGrid(gridValue unit)
let((curUnit normalizedUnit setgrid ret)
	unless(axlDBGetDesign()
		return("QUICK_GRIDS_FAILED:No design is open.")
	)

	when(stringp(gridValue)
		gridValue = atof(gridValue)
	)
	unless(numberp(gridValue) && gridValue > 0.0
		return("QUICK_GRIDS_FAILED:Grid value must be greater than 0.")
	)

	when(!stringp(unit)
		unit = sprintf(nil "%L" unit)
	)
	normalizedUnit = lowerCase(unit)

	curUnit = axlGetParam("paramDesign")->units
	unless(curUnit
		return("QUICK_GRIDS_FAILED:Unable to read the current design unit.")
	)

	setgrid = gridValue
	if(normalizedUnit == "mil" then
		; Incoming value is in mils; convert to the active design unit.
		case(curUnit
			("mils"        setgrid = gridValue)
			("millimeters" setgrid = gridValue / 39.37)
			("inches"      setgrid = gridValue / 1000.0)
			("centimeters" setgrid = gridValue / 393.7)
			("microns"     setgrid = gridValue * 25.4)
			(t             setgrid = gridValue)
		)
	else
		if(normalizedUnit == "mm" then
			; Incoming value is in millimeters; convert to the active design unit.
			case(curUnit
				("mils"        setgrid = gridValue * 39.37)
				("millimeters" setgrid = gridValue)
				("inches"      setgrid = gridValue * 0.03937)
				("centimeters" setgrid = gridValue / 10.0)
				("microns"     setgrid = gridValue * 1000.0)
				(t             setgrid = gridValue)
			)
		else
			return("QUICK_GRIDS_FAILED:Unsupported unit. Use mil or mm.")
		)
	)

	unless(numberp(setgrid) && setgrid > 0.0
		return("QUICK_GRIDS_FAILED:Computed grid value is invalid.")
	)

	ret = errset(boomflow_QuickGrids_ApplyGrid(setgrid) t)
	if(ret && car(ret) then
		printf(">>QuickGrids: set grid to %L %s (%L %s).\n" gridValue normalizedUnit setgrid curUnit)
		t
	else
		"QUICK_GRIDS_FAILED:Unable to apply the grid in Allegro."
	)
)
)
