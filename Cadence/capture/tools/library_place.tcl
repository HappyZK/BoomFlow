# BoomFlow OrCAD Capture Tool Module: Library Component Placement
# Lazily loaded and auto hot-reloaded by capture_bridge.tcl.

namespace eval ::BoomFlowCapture {}

# -- Place component from library --
# Receives olbPath and partNumber via JSON params.
# Refreshes cached library handle if needed and places the part in the active schematic page.
proc ::BoomFlowCapture::placeFromLibrary {paramsJson} {
    set olbPath [::BoomFlowCapture::jsonGetString $paramsJson "olbPath" ""]
    set partNumber [::BoomFlowCapture::jsonGetString $paramsJson "partNumber" ""]

    if {$olbPath eq ""} {
        error "olbPath is required"
    }
    if {$partNumber eq ""} {
        error "partNumber is required"
    }

    # Unescape JSON backslashes and normalize separators for Tcl (preserving leading UNC //)
    set olbPath [string map [list {\\} / \\ /] $olbPath]
    if {[string match "//*" $olbPath]} {
        set rest [string range $olbPath 2 end]
        regsub -all {//+} $rest "/" rest
        set olbPath "//$rest"
    } else {
        regsub -all {//+} $olbPath "/" olbPath
    }

    # Verify the .olb file exists
    if {![file exists $olbPath]} {
        error "OLB file not found: $olbPath"
    }

    # Ensure an active schematic page is open before invoking interactive placement
    set activePageObj ""
    catch {set activePageObj [::BoomFlowCapture::getActivePageObject]}
    if {[::BoomFlowCapture::isNullLike $activePageObj]} {
        error "NO_ACTIVE_PAGE: No active schematic page is open in OrCAD Capture. Please open a schematic page first."
    }

    # If this .olb was previously cached in DboSession (e.g. before an append),
    # release the stale handle safely so newly added symbols are visible.
    catch {
        if {[info exists ::DboSession_s_pDboSession] && ![::BoomFlowCapture::isNullLike $::DboSession_s_pDboSession]} {
            set sessionObj $::DboSession_s_pDboSession
            set status [::BoomFlowCapture::newDboState]
            set cstrPath [DboTclHelper_sMakeCString $olbPath]
            set existingLib [$sessionObj GetLib $cstrPath $status]
            if {![::BoomFlowCapture::isNullLike $existingLib]} {
                $sessionObj RemoveLib $existingLib
            }
        }
    }

    ::BoomFlowCapture::debugLog "placeFromLibrary: olb=$olbPath part=$partNumber"

    set placed 0
    set resultMsg ""

    set rc [catch {
        # Use PlaceNew for interactive placement (part follows cursor).
        # PlaceNew blocks until the user clicks to place or presses Escape.
        # On OrCAD 16.6, PlaceNew may require a 3rd arg (package index 0) or be unavailable;
        # fall back cleanly to PlacePart when PlaceNew cannot be invoked.
        set usedInteractive 0
        if {[llength [info commands PlaceNew]] > 0} {
            ::BoomFlowCapture::debugLog "placeFromLibrary: PlaceNew interactive - $olbPath $partNumber"
            set pnRc [catch {PlaceNew $olbPath $partNumber} placeResult]
            if {$pnRc != 0 && [regexp -nocase {(wrong|argument|args|overload)} $placeResult]} {
                set pnRc [catch {PlaceNew $olbPath $partNumber 0} placeResult]
            }
            if {$pnRc == 0} {
                set usedInteractive 1
                if {[string is boolean -strict $placeResult] && !$placeResult} {
                    set placed 0
                    set resultMsg "Placement cancelled by user."
                } else {
                    set placed 1
                    set resultMsg "Part placed interactively."
                }
            } elseif {[llength [info commands PlacePart]] == 0} {
                error $placeResult
            } else {
                ::BoomFlowCapture::debugLog "placeFromLibrary: PlaceNew failed ($placeResult), falling back to PlacePart"
            }
        }
        if {!$usedInteractive} {
            if {[llength [info commands PlacePart]] > 0} {
                # Fallback: non-interactive placement at page center
                ::BoomFlowCapture::debugLog "placeFromLibrary: falling back to PlacePart"
                set placeX 4
                set placeY 3
                set ppRc [catch {PlacePart $placeX $placeY $olbPath $partNumber "" 0} ppErr]
                if {$ppRc != 0} {
                    set ppRc [catch {PlacePart $placeX $placeY $olbPath $partNumber "" "FALSE"} ppErr]
                }
                if {$ppRc != 0} {
                    error $ppErr
                }
                set placed 1
                set resultMsg "Part placed at ($placeX, $placeY) (non-interactive fallback)."
            } else {
                error "Neither PlaceNew nor PlacePart commands are available."
            }
        }
    } errMsg]

    if {$rc != 0} {
        error "placeFromLibrary failed: $errMsg"
    }

    set placedJson [expr {$placed ? "true" : "false"}]
    set escapedMsg [::BoomFlowCapture::jsonEscape $resultMsg]
    set escapedPart [::BoomFlowCapture::jsonEscape $partNumber]
    set escapedPath [::BoomFlowCapture::jsonEscape $olbPath]
    return "{\"placed\":$placedJson,\"partNumber\":\"$escapedPart\",\"olbPath\":\"$escapedPath\",\"message\":\"$escapedMsg\"}"
}
