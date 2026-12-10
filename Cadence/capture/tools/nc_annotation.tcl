# BoomFlow OrCAD Capture Tool Module: NC Value Prefix & Color Annotation
# Lazily loaded and auto hot-reloaded by capture_bridge.tcl.

namespace eval ::BoomFlowCapture {}

proc ::BoomFlowCapture::getDefaultObjectColor {} {
    if {[info exists ::DboValue_DEFAULT_OBJECT_COLOR]} {
        return $::DboValue_DEFAULT_OBJECT_COLOR
    }
    return 48
}

proc ::BoomFlowCapture::getGreyObjectColor {} {
    if {[info exists ::DboValue_COLOR45]} {
        return $::DboValue_COLOR45
    }
    return 45
}

proc ::BoomFlowCapture::getObjectColorSafe {obj {fallback -1}} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return $fallback
    }
    set status [::BoomFlowCapture::getSharedDboState]
    foreach args [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $obj GetColor $args] rc value
        if {$rc == 0 && [string is integer -strict $value]} {
            return [expr {int($value)}]
        }
    }
    return $fallback
}

proc ::BoomFlowCapture::setObjectColorSafe {obj color} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return 0
    }
    set status [::BoomFlowCapture::newDboState]
    foreach args [list [list $color] [list $status $color] [list $color $status]] {
        lassign [::BoomFlowCapture::invokeMethod $obj SetColor $args] rc result
        if {$rc == 0 && ![::BoomFlowCapture::dboStateFailed $result]} {
            catch {$obj MarkModified [::BoomFlowCapture::newDboState]}
            catch {$obj MarkModified}
            return 1
        }
    }
    return 0
}

proc ::BoomFlowCapture::setDisplayPropColorSafe {displayPropObj color {ownerObj ""}} {
    if {[::BoomFlowCapture::isNullLike $displayPropObj]} {
        return 0
    }
    set changed 0
    set status [::BoomFlowCapture::newDboState]
    foreach args [list [list $color] [list $status $color] [list $color $status]] {
        lassign [::BoomFlowCapture::invokeMethod $displayPropObj SetColor $args] rc result
        if {$rc == 0 && ![::BoomFlowCapture::dboStateFailed $result]} {
            set changed 1
            catch {$displayPropObj MarkModified [::BoomFlowCapture::newDboState]}
            catch {$displayPropObj MarkModified}
            if {![::BoomFlowCapture::isNullLike $ownerObj]} {
                catch {$ownerObj MarkModified [::BoomFlowCapture::newDboState]}
                catch {$ownerObj MarkModified}
            }
            break
        }
    }
    return $changed
}

proc ::BoomFlowCapture::setDisplayPropTypeSafe {displayPropObj displayType} {
    if {[::BoomFlowCapture::isNullLike $displayPropObj]} {
        return 0
    }
    set status [::BoomFlowCapture::newDboState]
    foreach args [list [list $displayType] [list $status $displayType] [list $displayType $status]] {
        lassign [::BoomFlowCapture::invokeMethod $displayPropObj SetDisplayType $args] rc result
        if {$rc == 0 && ![::BoomFlowCapture::dboStateFailed $result]} {
            catch {$displayPropObj MarkModified [::BoomFlowCapture::newDboState]}
            catch {$displayPropObj MarkModified}
            return 1
        }
    }
    return 0
}

proc ::BoomFlowCapture::getPartAnnotationDisplayProps {partObj} {
    set props {}
    set valueProp [::BoomFlowCapture::getObjectDisplayPropByName $partObj "Value"]
    if {![::BoomFlowCapture::isNullLike $valueProp]} {
        ::BoomFlowCapture::appendUniqueObject props $valueProp
    }
    set refProp [::BoomFlowCapture::getObjectDisplayPropByName $partObj "Part Reference"]
    if {[::BoomFlowCapture::isNullLike $refProp]} {
        set refProp [::BoomFlowCapture::getObjectDisplayPropByName $partObj "Reference"]
    }
    if {![::BoomFlowCapture::isNullLike $refProp]} {
        ::BoomFlowCapture::appendUniqueObject props $refProp
    }
    return $props
}

proc ::BoomFlowCapture::applyPartAnnotationColor {partObj targetColor} {
    set changed 0
    if {[::BoomFlowCapture::setObjectColorSafe $partObj $targetColor]} {
        incr changed
    }
    foreach dp [::BoomFlowCapture::getPartAnnotationDisplayProps $partObj] {
        if {[::BoomFlowCapture::setDisplayPropColorSafe $dp $targetColor $partObj]} {
            incr changed
        }
    }
    return $changed
}

proc ::BoomFlowCapture::restorePartAnnotationColor {partObj normalColor greyColor {force 1}} {
    set changed 0
    set partColor [::BoomFlowCapture::getObjectColorSafe $partObj -1]
    if {$force || $partColor == $greyColor || $partColor == 0} {
        if {[::BoomFlowCapture::setObjectColorSafe $partObj $normalColor]} {
            incr changed
        }
    }
    foreach dp [::BoomFlowCapture::getPartAnnotationDisplayProps $partObj] {
        set dpColor [::BoomFlowCapture::getObjectColorSafe $dp -1]
        if {$force || $dpColor == $greyColor || $dpColor == 0} {
            if {[::BoomFlowCapture::setDisplayPropColorSafe $dp $normalColor $partObj]} {
                incr changed
            }
        }
    }
    return $changed
}

proc ::BoomFlowCapture::hidePartDisplayProp {partObj propName {normalColor ""}} {
    if {$normalColor eq ""} {
        set normalColor [::BoomFlowCapture::getDefaultObjectColor]
    }
    set displayPropObj [::BoomFlowCapture::getObjectDisplayPropByName $partObj $propName]
    if {[::BoomFlowCapture::isNullLike $displayPropObj]} {
        return 0
    }
    set hidden [::BoomFlowCapture::setDisplayPropTypeSafe $displayPropObj 0]
    ::BoomFlowCapture::setDisplayPropColorSafe $displayPropObj $normalColor $partObj
    catch {$partObj MarkModified [::BoomFlowCapture::newDboState]}
    catch {$partObj MarkModified}
    return $hidden
}

proc ::BoomFlowCapture::tryDeleteProperty {partObj propName} {
    if {[::BoomFlowCapture::isNullLike $partObj] || $propName eq ""} {
        return 0
    }
    set existing [::BoomFlowCapture::tryGetPropertyValue $partObj [list $propName [string toupper $propName] [string tolower $propName]]]
    set status [::BoomFlowCapture::newDboState]
    set nameCString [::BoomFlowCapture::makeCString $propName]

    foreach method {DeleteEffectiveProp DeleteUserProp} {
        foreach args [list [list $nameCString] [list $nameCString $status] [list $status $nameCString]] {
            lassign [::BoomFlowCapture::invokeMethod $partObj $method $args] rc result
            if {$rc == 0 && ![::BoomFlowCapture::dboStateFailed $result]} {
                set remaining [::BoomFlowCapture::tryGetPropertyValue $partObj [list $propName [string toupper $propName] [string tolower $propName]]]
                if {$remaining eq ""} {
                    catch {$partObj MarkModified [::BoomFlowCapture::newDboState]}
                    catch {$partObj MarkModified}
                    return 1
                }
            }
        }
    }

    if {$existing ne ""} {
        if {[::BoomFlowCapture::trySetPropertyValue $partObj $propName ""]} {
            catch {$partObj MarkModified [::BoomFlowCapture::newDboState]}
            catch {$partObj MarkModified}
            return 1
        }
        return 0
    }
    return 1
}

proc ::BoomFlowCapture::collectSelectedPartInstances {} {
    set partObjs {}
    foreach selectedObj [::BoomFlowCapture::getSelectedObjectsList] {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {[::BoomFlowCapture::isNullLike $baseObj]} {
            continue
        }
        if {[::BoomFlowCapture::isPartInstanceLikeObject $baseObj]} {
            ::BoomFlowCapture::appendUniqueObject partObjs $baseObj
            continue
        }
        set ownerObj [::BoomFlowCapture::getOwnerObject $baseObj]
        if {![::BoomFlowCapture::isNullLike $ownerObj] && [::BoomFlowCapture::isPartInstanceLikeObject $ownerObj]} {
            ::BoomFlowCapture::appendUniqueObject partObjs $ownerObj
        }
    }
    return $partObjs
}

proc ::BoomFlowCapture::valueHasPrefix {value prefix} {
    if {$prefix eq ""} {
        return 0
    }
    set prefixLen [string length $prefix]
    if {[string length $value] < $prefixLen} {
        return 0
    }
    set head [string range $value 0 [expr {$prefixLen - 1}]]
    return [string equal -nocase $head $prefix]
}

proc ::BoomFlowCapture::valueWithPrefix {value prefix} {
    if {$prefix eq ""} {
        return $value
    }
    if {[::BoomFlowCapture::valueHasPrefix $value $prefix]} {
        set rest [string range $value [string length $prefix] end]
        return "${prefix}${rest}"
    }
    return "${prefix}${value}"
}

proc ::BoomFlowCapture::valueWithoutPrefix {value prefix} {
    if {$prefix eq ""} {
        return $value
    }
    set result $value
    set prefixLen [string length $prefix]
    set guard 0
    while {$guard < 8 && [::BoomFlowCapture::valueHasPrefix $result $prefix]} {
        set result [string range $result $prefixLen end]
        incr guard
    }
    return $result
}

proc ::BoomFlowCapture::annotatePartNc {partObj ncConfig action} {
    set valuePrefix [dict get $ncConfig valuePrefix]
    set greyColor [dict get $ncConfig greyColor]
    set normalColor [dict get $ncConfig normalColor]
    set greyPart [dict get $ncConfig greyPart]

    set refdes [::BoomFlowCapture::resolvePartRefdes $partObj]
    if {$refdes eq ""} {
        set refdes [::BoomFlowCapture::tryGetObjectName $partObj]
    }
    if {$refdes eq ""} {
        set refdes [string trim "$partObj"]
    }

    set oldValue [::BoomFlowCapture::tryGetPropertyValue $partObj {Value VALUE}]

    set effectiveAction $action
    if {$effectiveAction eq "toggle"} {
        if {[::BoomFlowCapture::valueHasPrefix $oldValue $valuePrefix]} {
            set effectiveAction "clear"
        } else {
            set effectiveAction "mark"
        }
    }

    set changed 0
    set finalValue $oldValue

    if {$effectiveAction eq "clear"} {
        # Clean up legacy NCC=NC property if left over from an older bridge version
        set legacyNcc [::BoomFlowCapture::tryGetPropertyValue $partObj {NCC}]
        if {[string equal -nocase $legacyNcc "NC"]} {
            ::BoomFlowCapture::hidePartDisplayProp $partObj "NCC" $normalColor
            ::BoomFlowCapture::tryDeleteProperty $partObj "NCC"
        }

        set newValue [::BoomFlowCapture::valueWithoutPrefix $oldValue $valuePrefix]
        if {$newValue ne $oldValue} {
            if {[::BoomFlowCapture::trySetPropertyValue $partObj "Value" $newValue]} {
                set finalValue $newValue
                incr changed
            } else {
                return [dict create \
                    ok 0 \
                    refdes $refdes \
                    action $effectiveAction \
                    oldValue $oldValue \
                    newValue $oldValue \
                    error "Failed to restore Value." \
                ]
            }
        }

        ::BoomFlowCapture::restorePartAnnotationColor $partObj $normalColor $greyColor $greyPart
        catch {$partObj MarkModified [::BoomFlowCapture::newDboState]}
        catch {$partObj MarkModified}
        return [dict create \
            ok 1 \
            refdes $refdes \
            action $effectiveAction \
            oldValue $oldValue \
            newValue $finalValue \
            changedCount $changed \
        ]
    }

    # Mark action: prepend NC/*** directly before Value without adding any property
    set newValue [::BoomFlowCapture::valueWithPrefix $oldValue $valuePrefix]
    if {$newValue ne $oldValue} {
        if {[::BoomFlowCapture::trySetPropertyValue $partObj "Value" $newValue]} {
            set finalValue $newValue
            incr changed
        } else {
            return [dict create \
                ok 0 \
                refdes $refdes \
                action $effectiveAction \
                oldValue $oldValue \
                newValue $oldValue \
                error "Failed to update Value." \
            ]
        }
    }

    if {$greyPart} {
        ::BoomFlowCapture::applyPartAnnotationColor $partObj $greyColor
    }

    catch {$partObj MarkModified [::BoomFlowCapture::newDboState]}
    catch {$partObj MarkModified}
    return [dict create \
        ok 1 \
        refdes $refdes \
        action $effectiveAction \
        oldValue $oldValue \
        newValue $finalValue \
        changedCount $changed \
    ]
}

proc ::BoomFlowCapture::inspectSelectedPartsJson {paramsJson} {
    set ncPrefix [::BoomFlowCapture::jsonGetRawString $paramsJson ncPrefix "NC/"]
    if {$ncPrefix eq ""} {
        set ncPrefix "NC/"
    }

    set partObjs [::BoomFlowCapture::collectSelectedPartInstances]
    set itemJsonList {}
    foreach partObj $partObjs {
        set refdes [::BoomFlowCapture::resolvePartRefdes $partObj]
        if {$refdes eq ""} {
            set refdes [::BoomFlowCapture::tryGetObjectName $partObj]
        }
        if {$refdes eq ""} {
            set refdes [string trim "$partObj"]
        }
        set currentValue [::BoomFlowCapture::tryGetPropertyValue $partObj {Value VALUE}]
        set isNc [::BoomFlowCapture::valueHasPrefix $currentValue $ncPrefix]

        set partColor [::BoomFlowCapture::getObjectColorSafe $partObj -1]
        set valueProp [::BoomFlowCapture::getObjectDisplayPropByName $partObj "Value"]
        set valueColor [::BoomFlowCapture::getObjectColorSafe $valueProp -1]

        lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
            "refdes" [::BoomFlowCapture::jsonString $refdes] \
            "value" [::BoomFlowCapture::jsonString $currentValue] \
            "isNc" [expr {$isNc ? "true" : "false"}] \
            "partColor" $partColor \
            "valueColor" $valueColor \
        ]]
    }

    set count [llength $itemJsonList]
    set message [format "%d selected part(s) inspected." $count]
    return [::BoomFlowCapture::jsonObject [list \
        "selectedCount" $count \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}

proc ::BoomFlowCapture::annotateSelectedPartsJson {paramsJson} {
    set action [string tolower [::BoomFlowCapture::jsonGetString $paramsJson action "toggle"]]
    if {[lsearch -exact {mark clear toggle} $action] < 0} {
        set action "toggle"
    }

    set defaultGreyColor [::BoomFlowCapture::getGreyObjectColor]
    set defaultNormalColor [::BoomFlowCapture::getDefaultObjectColor]
    set greyColor [::BoomFlowCapture::jsonGetInt $paramsJson greyColor $defaultGreyColor]
    set normalColor [::BoomFlowCapture::jsonGetInt $paramsJson normalColor $defaultNormalColor]
    # Guard against legacy normalColor=0 (COLOR0 is Pink in OrCAD Capture's 48-color palette)
    if {$normalColor <= 0} {
        set normalColor $defaultNormalColor
    }

    set valuePrefix [::BoomFlowCapture::jsonGetRawString $paramsJson valuePrefix "NC/"]
    if {$valuePrefix eq ""} {
        set valuePrefix "NC/"
    }

    set ncConfig [dict create \
        valuePrefix $valuePrefix \
        greyColor $greyColor \
        normalColor $normalColor \
        greyPart [::BoomFlowCapture::jsonGetBoolean $paramsJson greyPart 1] \
    ]

    set partObjs [::BoomFlowCapture::collectSelectedPartInstances]
    if {[llength $partObjs] == 0} {
        return [::BoomFlowCapture::jsonObject [list \
            "processedCount" 0 \
            "successCount" 0 \
            "failedCount" 0 \
            "markedCount" 0 \
            "clearedCount" 0 \
            "items" "\[\]" \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No selected part instances found."] \
        ]]
    }

    set successCount 0
    set failedCount 0
    set markedCount 0
    set clearedCount 0
    set itemJsonList {}
    set failureJsonList {}
    foreach partObj $partObjs {
        if {[catch {set result [::BoomFlowCapture::annotatePartNc $partObj $ncConfig $action]} err]} {
            set fallbackRef [::BoomFlowCapture::tryGetObjectName $partObj]
            incr failedCount
            lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                "refdes" [::BoomFlowCapture::jsonString $fallbackRef] \
                "error" [::BoomFlowCapture::jsonString $err] \
            ]]
            lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                "refdes" [::BoomFlowCapture::jsonString $fallbackRef] \
                "action" [::BoomFlowCapture::jsonString $action] \
                "oldValue" "\"\"" \
                "newValue" "\"\"" \
                "ok" "false" \
                "error" [::BoomFlowCapture::jsonString $err] \
            ]]
            continue
        }
        set itemOk [dict get $result ok]
        set itemRef [dict get $result refdes]
        set itemAction [dict get $result action]
        set itemOldVal [dict get $result oldValue]
        set itemNewVal [dict get $result newValue]
        set itemError ""
        if {[dict exists $result error]} {
            set itemError [dict get $result error]
        }

        lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
            "refdes" [::BoomFlowCapture::jsonString $itemRef] \
            "action" [::BoomFlowCapture::jsonString $itemAction] \
            "oldValue" [::BoomFlowCapture::jsonString $itemOldVal] \
            "newValue" [::BoomFlowCapture::jsonString $itemNewVal] \
            "ok" [expr {$itemOk ? "true" : "false"}] \
            "error" [::BoomFlowCapture::jsonString $itemError] \
        ]]

        if {$itemOk} {
            incr successCount
            if {$itemAction eq "clear"} {
                incr clearedCount
            } else {
                incr markedCount
            }
        } else {
            incr failedCount
            lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                "refdes" [::BoomFlowCapture::jsonString $itemRef] \
                "error" [::BoomFlowCapture::jsonString $itemError] \
            ]]
        }
    }

    set activePage [::BoomFlowCapture::getActivePageObject]
    if {![::BoomFlowCapture::isNullLike $activePage]} {
        catch {$activePage MarkModified [::BoomFlowCapture::newDboState]}
        catch {$activePage MarkModified}
        catch {DboTclHelper_sEvalPage $activePage}
    }
    catch {Menu "View::Zoom::Redraw"}

    set message [format "NC annotation complete: %d marked, %d cleared, %d failed." $markedCount $clearedCount $failedCount]
    return [::BoomFlowCapture::jsonObject [list \
        "processedCount" [llength $partObjs] \
        "successCount" $successCount \
        "failedCount" $failedCount \
        "markedCount" $markedCount \
        "clearedCount" $clearedCount \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}
