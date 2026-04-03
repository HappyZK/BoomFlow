; ============================================================================
; BoomFlow - Footprint (Package Symbol) Generation
; ============================================================================
;
; Main entry point: boomflow_CreateFootprint
;   Creates an SMD padstack and computes pad positions for a PCB footprint.
;   Returns the output file path on success, nil on failure.
;
; Pin arrangement types:
;   "dual"  - Two columns (left/right), e.g. SOIC, SSOP, QFN dual-row
;   "quad"  - Four sides, counter-clockwise, e.g. QFP, LQFP
;   "grid"  - NxN BGA-style grid, e.g. BGA, LGA
; ============================================================================


procedure( boomflow_CreateFootprint(
    packageType pinArrangement partName outputDir
    bodyLengthMm bodyWidthMm padLengthMm padWidthMm
    pitchMm padSpacingMm pinCount soldermaskExpansionMm
    hasExposedPad exposedPadLengthMm exposedPadWidthMm
    pinsJson)
let((mmToMil bodyLength bodyWidth padLength padWidth pitch padSpacing
     soldermaskExp epLength epWidth padName padList figure
     positions nPins i x y col row nPerSide nCols nRows
     halfPitch startY startX logPort logFile outputPath)

    ; --- Parameter coercion (strings from bridge to numbers) ---------------
    when(stringp(bodyLengthMm)  bodyLengthMm  = atof(bodyLengthMm))
    when(stringp(bodyWidthMm)   bodyWidthMm   = atof(bodyWidthMm))
    when(stringp(padLengthMm)   padLengthMm   = atof(padLengthMm))
    when(stringp(padWidthMm)    padWidthMm    = atof(padWidthMm))
    when(stringp(pitchMm)       pitchMm       = atof(pitchMm))
    when(stringp(padSpacingMm)  padSpacingMm  = atof(padSpacingMm))
    when(stringp(pinCount)      pinCount      = atoi(pinCount))
    when(stringp(soldermaskExpansionMm) soldermaskExpansionMm = atof(soldermaskExpansionMm))
    when(stringp(hasExposedPad) hasExposedPad = atoi(hasExposedPad))
    when(stringp(exposedPadLengthMm) exposedPadLengthMm = atof(exposedPadLengthMm))
    when(stringp(exposedPadWidthMm)  exposedPadWidthMm  = atof(exposedPadWidthMm))

    ; --- Validate required inputs ------------------------------------------
    unless(partName && partName != ""
        printf(">>CreateFootprint failed: partName is empty.\n")
        return(nil)
    )
    unless(outputDir && outputDir != "" && isDir(outputDir)
        printf(">>CreateFootprint failed: outputDir invalid: %L\n" outputDir)
        return(nil)
    )
    unless(pinCount && pinCount > 0
        printf(">>CreateFootprint failed: pinCount must be > 0.\n")
        return(nil)
    )

    ; --- Unit conversion: mm -> mils (Allegro internal unit) ---------------
    mmToMil = 39.3701

    bodyLength   = bodyLengthMm   * mmToMil
    bodyWidth    = bodyWidthMm    * mmToMil
    padLength    = padLengthMm    * mmToMil
    padWidth     = padWidthMm     * mmToMil
    pitch        = pitchMm        * mmToMil
    padSpacing   = padSpacingMm   * mmToMil
    soldermaskExp = soldermaskExpansionMm * mmToMil
    epLength     = exposedPadLengthMm * mmToMil
    epWidth      = exposedPadWidthMm  * mmToMil

    nPins = pinCount

    ; --- Default pin arrangement -------------------------------------------
    unless(pinArrangement && pinArrangement != ""
        pinArrangement = "dual"
    )

    ; --- Create SMD padstack -----------------------------------------------
    padName = sprintf(nil "smd_%s" lowerCase(partName))

    ; Build pad list following the pattern from create_pad.il
    figure = 'RECTANGLE
    when(padWidth == padLength
        figure = 'SQUARE
    )

    padList = cons(make_axlPadStackPad(
        ?layer "TOP" ?type 'REGULAR
        ?figure figure ?figureSize (padLength:padWidth)) nil)
    padList = cons(make_axlPadStackPad(
        ?layer "SOLDERMASK_TOP" ?type 'REGULAR
        ?figure figure ?figureSize ((padLength + soldermaskExp):(padWidth + soldermaskExp))) padList)
    padList = cons(make_axlPadStackPad(
        ?layer "PASTEMASK_TOP" ?type 'REGULAR
        ?figure figure ?figureSize (padLength:padWidth)) padList)

    axlDBCreatePadStack(padName nil padList t)

    printf(">>CreateFootprint: padstack '%s' created (%s).\n" padName packageType)

    ; --- Calculate pad positions -------------------------------------------
    positions = nil

    cond(
        ; ---- DUAL: left/right columns ------------------------------------
        (pinArrangement == "dual"
            nPerSide = nPins / 2
            startY = (nPerSide - 1) * pitch / 2.0
            for(i 1 nPerSide
                y = startY - (i - 1) * pitch
                x = 0 - padSpacing / 2.0
                positions = cons(list(i x y) positions)
            )
            for(i 1 nPerSide
                y = 0 - startY + (i - 1) * pitch
                x = padSpacing / 2.0
                positions = cons(list(nPerSide + i x y) positions)
            )
        )

        ; ---- QUAD: four sides, counter-clockwise --------------------------
        (pinArrangement == "quad"
            nPerSide = nPins / 4
            startY = (nPerSide - 1) * pitch / 2.0
            startX = (nPerSide - 1) * pitch / 2.0
            ; Left side (top to bottom)
            for(i 1 nPerSide
                y = startY - (i - 1) * pitch
                x = 0 - padSpacing / 2.0
                positions = cons(list(i x y) positions)
            )
            ; Bottom side (left to right)
            for(i 1 nPerSide
                x = 0 - startX + (i - 1) * pitch
                y = 0 - padSpacing / 2.0
                positions = cons(list(nPerSide + i x y) positions)
            )
            ; Right side (bottom to top)
            for(i 1 nPerSide
                y = 0 - startY + (i - 1) * pitch
                x = padSpacing / 2.0
                positions = cons(list(2 * nPerSide + i x y) positions)
            )
            ; Top side (right to left)
            for(i 1 nPerSide
                x = startX - (i - 1) * pitch
                y = padSpacing / 2.0
                positions = cons(list(3 * nPerSide + i x y) positions)
            )
        )

        ; ---- GRID: NxN centered on origin --------------------------------
        (pinArrangement == "grid"
            nCols = round(sqrt(float(nPins)))
            nRows = nCols
            when(nCols * nRows < nPins
                nCols = nCols + 1
            )
            when(nCols * nRows < nPins
                nRows = nRows + 1
            )
            startX = (nCols - 1) * pitch / 2.0
            startY = (nRows - 1) * pitch / 2.0
            i = 0
            for(row 0 nRows - 1
                for(col 0 nCols - 1
                    i = i + 1
                    when(i <= nPins
                        x = 0 - startX + col * pitch
                        y = startY - row * pitch
                        positions = cons(list(i x y) positions)
                    )
                )
            )
        )
    )

    positions = reverse(positions)

    ; --- Exposed pad (thermal pad) -----------------------------------------
    when(hasExposedPad && hasExposedPad != 0 && epLength > 0 && epWidth > 0
        printf(">>CreateFootprint: exposed pad %.1f x %.1f mils at origin.\n" epLength epWidth)
    )

    ; --- Write generation log to output directory --------------------------
    logFile = sprintf(nil "%s/%s_footprint.log" outputDir partName)
    logPort = outfile(logFile)
    when(logPort
        fprintf(logPort "BoomFlow Footprint Generation Log\n")
        fprintf(logPort "=================================\n")
        fprintf(logPort "Part Name     : %s\n" partName)
        fprintf(logPort "Package Type  : %s\n" packageType)
        fprintf(logPort "Arrangement   : %s\n" pinArrangement)
        fprintf(logPort "Pin Count     : %d\n" nPins)
        fprintf(logPort "Body (mils)   : %.2f x %.2f\n" bodyLength bodyWidth)
        fprintf(logPort "Pad (mils)    : %.2f x %.2f\n" padLength padWidth)
        fprintf(logPort "Pitch (mils)  : %.2f\n" pitch)
        fprintf(logPort "Pad Spacing   : %.2f\n" padSpacing)
        fprintf(logPort "Solder Exp    : %.2f\n" soldermaskExp)
        fprintf(logPort "Padstack Name : %s\n" padName)
        when(hasExposedPad && hasExposedPad != 0
            fprintf(logPort "Exposed Pad   : %.2f x %.2f\n" epLength epWidth)
        )
        fprintf(logPort "\nPad Positions (pin# x y) in mils:\n")
        foreach(pos positions
            fprintf(logPort "  Pin %3d : (%8.2f, %8.2f)\n" car(pos) cadr(pos) caddr(pos))
        )
        fprintf(logPort "\nPins JSON: %s\n" pinsJson)
        close(logPort)
    )

    ; --- Build output path -------------------------------------------------
    outputPath = sprintf(nil "%s/%s.pad" outputDir padName)
    when(axlPadstackToDisk(padName)
        ; Move the generated .pad file to the output directory
        when(isFile(strcat(padName ".pad"))
            axlOSFileMove(strcat(padName ".pad") outputPath)
        )
    )

    printf(">>CreateFootprint: completed for '%s'. Output: %s\n" partName outputPath)
    outputPath
)
)
