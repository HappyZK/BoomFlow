# BoomFlow OrCAD Capture Tool Module: Schematic RefDes Reannotation
# Lazily loaded and auto hot-reloaded by capture_bridge.tcl.

namespace eval ::BoomFlowCapture {}

proc ::BoomFlowCapture::stripRefdesUnitSuffix {refdes} {
    set text [string trim "$refdes"]
    if {[regexp -nocase {^([A-Za-z_]+[0-9]+)[A-Za-z]$} $text _ base]} {
        return $base
    }
    return $text
}

proc ::BoomFlowCapture::refdesPrefix {refdes} {
    set text [string trim "$refdes"]
    if {[regexp -nocase {^([A-Za-z_]+)} $text _ prefix]} {
        return [string toupper $prefix]
    }
    return ""
}

proc ::BoomFlowCapture::isRefdesRenameCompatible {oldRefdes newRefdes} {
    set oldPrefix [::BoomFlowCapture::refdesPrefix [::BoomFlowCapture::stripRefdesUnitSuffix $oldRefdes]]
    set newPrefix [::BoomFlowCapture::refdesPrefix $newRefdes]
    return [expr {$oldPrefix ne "" && $newPrefix ne "" && $oldPrefix eq $newPrefix}]
}

proc ::BoomFlowCapture::reannotateRefdes {paramsJson} {
    # Parse items array from JSON - extract refdes/newRefdes pairs
    set changeMap [dict create]
    set changePageMap [dict create]
    set requestedPageMap [dict create]
    set changeObjectMap [dict create]

    # Parse each item object independently. Do not search for fields across a
    # character window in the full JSON string: batches often contain both
    # CON0->CON300 and R1->R300, and cross-object matching can pair CON0 with R300.
    foreach itemJson [regexp -all -inline {\{[^{}]*\}} $paramsJson] {
        set oldRef [::BoomFlowCapture::jsonGetString $itemJson refdes ""]
        set newRef [::BoomFlowCapture::jsonGetString $itemJson newRefdes ""]
        if {$oldRef eq "" || $newRef eq ""} {
            continue
        }
        if {![::BoomFlowCapture::isRefdesRenameCompatible $oldRef $newRef]} {
            ::BoomFlowCapture::log "reannotate: rejected incompatible request $oldRef -> $newRef"
            continue
        }

        set objectKey [::BoomFlowCapture::jsonGetString $itemJson objectKey ""]

        dict set changeMap $oldRef $newRef
        set oldBase [::BoomFlowCapture::stripRefdesUnitSuffix $oldRef]
        if {$oldBase ne $oldRef && ![dict exists $changeMap $oldBase]} {
            dict set changeMap $oldBase $newRef
        }

        set pageName [::BoomFlowCapture::jsonGetString $itemJson schematicPage ""]
        if {$pageName ne ""} {
            dict set changePageMap $oldRef $pageName
            if {$oldBase ne $oldRef && ![dict exists $changePageMap $oldBase]} {
                dict set changePageMap $oldBase $pageName
            }
            dict set requestedPageMap $pageName 1
        }
        if {$objectKey ne ""} {
            dict set changeObjectMap $objectKey [list $oldRef $newRef $pageName]
        }
    }

    set totalItems [dict size $changeMap]
    if {$totalItems == 0} {
        return [::BoomFlowCapture::jsonObject [list \
            "successCount" 0 \
            "failedCount" 0 \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No items to reannotate."] \
        ]]
    }

    ::BoomFlowCapture::log "reannotate: $totalItems items to process"

    set successCount 0
    set failedCount 0
    set failureJsonList {}

    set rc [catch {
        if {![info exists ::DboSession_s_pDboSession]} {
            error "DboSession_s_pDboSession is unavailable."
        }

        set sessionObj $::DboSession_s_pDboSession
        if {[::BoomFlowCapture::isNullLike $sessionObj]} {
            error "Dbo session object is empty."
        }

        if {[llength [info commands DboSession]] > 0} {
            catch {DboSession -this $sessionObj}
        }
        set status [::BoomFlowCapture::newDboState]
        set objectAware [expr {[dict size $changeObjectMap] > 0}]

        if {$objectAware} {
            ::BoomFlowCapture::log "reannotate: objectAware apply [dict size $changeObjectMap] objects"
            dict for {objectKey changeInfo} $changeObjectMap {
                lassign $changeInfo oldRef newRef pageName
                set partObj [string trim "$objectKey"]
                if {[::BoomFlowCapture::isNullLike $partObj]} {
                    incr failedCount
                    lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                        "refdes" [::BoomFlowCapture::jsonString $oldRef] \
                        "error" [::BoomFlowCapture::jsonString "Object key is empty."] \
                    ]]
                    continue
                }

                set currentRefdes [::BoomFlowCapture::resolvePartRefdesLightweight $partObj]
                set currentBase [::BoomFlowCapture::stripRefdesUnitSuffix $currentRefdes]
                set expectedBase [::BoomFlowCapture::stripRefdesUnitSuffix $oldRef]
                if {$currentRefdes eq "" || ![string equal -nocase $currentBase $expectedBase]} {
                    incr failedCount
                    lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                        "refdes" [::BoomFlowCapture::jsonString $oldRef] \
                        "error" [::BoomFlowCapture::jsonString "Object refdes mismatch: expected $oldRef, got $currentRefdes"] \
                    ]]
                    ::BoomFlowCapture::log "reannotate: object mismatch key=$objectKey expected=$oldRef got=$currentRefdes"
                    continue
                }

                if {![::BoomFlowCapture::isRefdesRenameCompatible $expectedBase $newRef]} {
                    incr failedCount
                    lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                        "refdes" [::BoomFlowCapture::jsonString $oldRef] \
                        "error" [::BoomFlowCapture::jsonString "Rejected incompatible refdes prefix change: $expectedBase -> $newRef"] \
                    ]]
                    ::BoomFlowCapture::log "reannotate: REJECT object key=$objectKey current=$currentRefdes new=$newRef"
                    continue
                }

                set setOk 0
                foreach propName {"Part Reference" "Reference Designator" "Ref Des" "REFDES" "RefDes"} {
                    set setOk [::BoomFlowCapture::trySetPropertyValue $partObj $propName $newRef]
                    if {$setOk} {
                        break
                    }
                }

                if {$setOk} {
                    incr successCount
                    ::BoomFlowCapture::log "reannotate: APPLY object current=$currentRefdes expected=$oldRef new=$newRef page=$pageName"
                } else {
                    incr failedCount
                    lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                        "refdes" [::BoomFlowCapture::jsonString $oldRef] \
                        "error" [::BoomFlowCapture::jsonString "Failed to set property on object key."] \
                    ]]
                    ::BoomFlowCapture::log "reannotate: FAILED object current=$currentRefdes expected=$oldRef new=$newRef page=$pageName"
                }
            }
        } else {
        set designObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
        if {[::BoomFlowCapture::isNullLike $designObj]} {
            error "Unable to resolve active design object."
        }

        # Collect candidate parts. When the frontend includes schematicPage (new
        # Reannotate path), only scan requested pages and use lightweight refdes
        # matching. This avoids the old full-design part collection + full BFS
        # resolver that could crash Capture on large designs.
        set allPartObjs {}
        set partPageMap [dict create]
        set pageAware [expr {[dict size $requestedPageMap] > 0}]

        set schematicObjs [::BoomFlowCapture::collectDesignSchematicObjects $designObj $status "reannotate-schematics"]
        set schematicObjs [::BoomFlowCapture::filterSchematicsToRoot $designObj $schematicObjs $status "reannotate"]

        # Design-level pages are a fallback only; root/main schematic is authoritative.
        if {[llength $schematicObjs] == 0} {
            set designPageObjs [::BoomFlowCapture::collectIteratorItemsAll \
                $designObj \
                $status \
                {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter} \
                {NextPage NextSheet NextView Next} \
                "reannotate-design-pages" \
            ]
            foreach pageObj $designPageObjs {
                set pagePartObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "reannotate-design-page-parts" 0 0]
                foreach p $pagePartObjs {
                    ::BoomFlowCapture::appendUniqueObject allPartObjs $p
                    dict set partPageMap [string trim "$p"] "Unknown Page"
                }
            }
        }

        # Schematic pages
        if {[llength $schematicObjs] == 0} {
            foreach method {GetRootSchematic GetSchematic} {
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $designObj $method $status] rc candidate
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend schematicObjs $candidate
                    break
                }
            }
        }

        foreach schematicObj $schematicObjs {
            set schematicName ""
            foreach nameMethod {GetPageName GetName GetDisplayName GetTitle} {
                set candidate [::BoomFlowCapture::tryGetTextByMethod $schematicObj $nameMethod]
                if {$candidate ne "" && ![regexp -nocase {\.dsn$} $candidate]} {
                    set schematicName $candidate
                    break
                }
            }
            if {$schematicName eq ""} {
                set schematicName "Schematic"
            }

            if {!$pageAware} {
                set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "reannotate-schematic-parts" 0]
                foreach p $schematicPartObjs {
                    ::BoomFlowCapture::appendUniqueObject allPartObjs $p
                    dict set partPageMap [string trim "$p"] $schematicName
                }
            }

            set pageObjs [::BoomFlowCapture::collectSchematicPageObjects $schematicObj $status "reannotate-schematic-pages" 0]

            foreach pageObj $pageObjs {
                set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
                if {$pageName eq ""} {
                    set pageName $schematicName
                }
                set pageName [::BoomFlowCapture::composeSchematicPageName $schematicName $pageName]
                if {$pageAware && ![dict exists $requestedPageMap $pageName]} {
                    continue
                }
                set partObjs [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status "reannotate-schematic-page-parts"]
                foreach p $partObjs {
                    ::BoomFlowCapture::appendUniqueObject allPartObjs $p
                    dict set partPageMap [string trim "$p"] $pageName
                }
            }
        }

        # Design-level fallback
        if {[llength $allPartObjs] == 0 && [llength $schematicObjs] == 0} {
            set designPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $designObj $status "reannotate-design-parts"]
            set expandedPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $designPartObjs $status "reannotate-expand"]
            foreach p $expandedPartObjs {
                ::BoomFlowCapture::appendUniqueObject allPartObjs $p
                dict set partPageMap [string trim "$p"] "Unknown Page"
            }
        }

        ::BoomFlowCapture::log "reannotate: found [llength $allPartObjs] part objects, matching against $totalItems change items pageAware=$pageAware"

        # Apply changes
        foreach partObj $allPartObjs {
            if {$pageAware} {
                set currentRefdes [::BoomFlowCapture::resolvePartRefdesLightweight $partObj]
            } else {
                set currentRefdes [::BoomFlowCapture::resolvePartRefdes $partObj]
            }
            if {$currentRefdes eq ""} {
                continue
            }

            set matchRefdes $currentRefdes
            if {![dict exists $changeMap $matchRefdes]} {
                set baseRefdes [::BoomFlowCapture::stripRefdesUnitSuffix $currentRefdes]
                if {[dict exists $changeMap $baseRefdes]} {
                    set matchRefdes $baseRefdes
                }
            }

            if {![dict exists $changeMap $matchRefdes]} {
                continue
            }

            if {$pageAware && [dict exists $changePageMap $matchRefdes]} {
                set expectedPage [dict get $changePageMap $matchRefdes]
                set actualPage ""
                set partKey [string trim "$partObj"]
                if {[dict exists $partPageMap $partKey]} {
                    set actualPage [dict get $partPageMap $partKey]
                }
                if {$actualPage ne "" && $actualPage ne $expectedPage} {
                    continue
                }
            }

            set newRefdes [dict get $changeMap $matchRefdes]
            if {![::BoomFlowCapture::isRefdesRenameCompatible $matchRefdes $newRefdes]} {
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                    "refdes" [::BoomFlowCapture::jsonString $currentRefdes] \
                    "error" [::BoomFlowCapture::jsonString "Rejected incompatible refdes prefix change: $matchRefdes -> $newRefdes"] \
                ]]
                ::BoomFlowCapture::log "reannotate: REJECT $currentRefdes match=$matchRefdes new=$newRefdes"
                continue
            }
            ::BoomFlowCapture::log "reannotate: APPLY $currentRefdes match=$matchRefdes new=$newRefdes"

            # Try to set using "Part Reference" first, then "Reference Designator"
            set setOk 0
            foreach propName {"Part Reference" "Reference Designator" "Ref Des" "REFDES" "RefDes"} {
                set setOk [::BoomFlowCapture::trySetPropertyValue $partObj $propName $newRefdes]
                if {$setOk} {
                    break
                }
            }

            if {$setOk} {
                incr successCount
                ::BoomFlowCapture::debugLog "reannotate: $currentRefdes -> $newRefdes OK"
            } else {
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                    "refdes" [::BoomFlowCapture::jsonString $currentRefdes] \
                    "error" [::BoomFlowCapture::jsonString "Failed to set property on part object."] \
                ]]
                ::BoomFlowCapture::log "reannotate: FAILED $currentRefdes -> $newRefdes"
            }

            if {$successCount >= $totalItems} {
                break
            }
        }
        }
    } errorMessage]

    if {$rc != 0} {
        ::BoomFlowCapture::log "reannotate: error during traversal: $errorMessage"
        lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
            "refdes" [::BoomFlowCapture::jsonString "TRAVERSAL_ERROR"] \
            "error" [::BoomFlowCapture::jsonString $errorMessage] \
        ]]
    }

    set message [format "Reannotation complete: %d succeeded, %d failed out of %d requested." $successCount $failedCount $totalItems]
    ::BoomFlowCapture::log "reannotate: $message"

    return [::BoomFlowCapture::jsonObject [list \
        "successCount" $successCount \
        "failedCount" $failedCount \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}
