# BoomFlow OrCAD Capture Tool Module: Interactive Off-Page & Wire-Net Creation
# Lazily loaded and auto hot-reloaded by capture_bridge.tcl.

namespace eval ::BoomFlowCapture {}

proc ::BoomFlowCapture::registerNetSourceWithMeta {varName obj netName sourceKind meta {sourceKey ""}} {
    upvar 1 $varName sourceMap
    ::BoomFlowCapture::registerNetSource sourceMap $obj $netName $sourceKind $sourceKey
    if {$sourceKey eq ""} {
        set sourceKey $netName
    }
    if {![dict exists $sourceMap $sourceKey]} {
        return
    }
    if {[llength $meta] == 0} {
        return
    }
    set sourceInfo [dict get $sourceMap $sourceKey]
    dict for {key value} $meta {
        dict set sourceInfo $key $value
    }
    dict set sourceMap $sourceKey $sourceInfo
}

proc ::BoomFlowCapture::snapToGrid {value {gridSize 10}} {
    return [expr {round(double($value) / $gridSize) * $gridSize}]
}

proc ::BoomFlowCapture::estimateNetAliasWidthDoc {netName} {
    set charCount [string length [string trim "$netName"]]
    set widthDoc [expr {$charCount * 6}]
    if {$widthDoc < 50} {
        set widthDoc 50
    }
    return $widthDoc
}

proc ::BoomFlowCapture::computeWireNetHorizontalLengthDoc {netNames {minLengthDoc 100}} {
    set horizontalLengthDoc 100
    if {$minLengthDoc ne "" && [string is integer -strict $minLengthDoc] && $minLengthDoc > 0} {
        set horizontalLengthDoc $minLengthDoc
    }
    foreach netName $netNames {
        set labelWidthDoc [::BoomFlowCapture::estimateNetAliasWidthDoc $netName]
        set requiredHorizontalDoc [expr {$labelWidthDoc + 25 + 10}]
        if {$horizontalLengthDoc < $requiredHorizontalDoc} {
            set horizontalLengthDoc $requiredHorizontalDoc
        }
    }
    return [::BoomFlowCapture::snapToGrid $horizontalLengthDoc 10]
}

proc ::BoomFlowCapture::computeWireNetPlacementDoc {srcXDoc srcYDoc dirX dirY netName {horizontalLengthOverrideDoc ""}} {
    set labelWidthDoc [::BoomFlowCapture::estimateNetAliasWidthDoc $netName]
    set pinClearanceDoc 20
    set aliasInsetDoc 10
    set horizontalLengthDoc 100
    if {$horizontalLengthOverrideDoc ne "" && [string is integer -strict $horizontalLengthOverrideDoc] && $horizontalLengthOverrideDoc > 0} {
        set horizontalLengthDoc $horizontalLengthOverrideDoc
    }
    set requiredHorizontalDoc [expr {$labelWidthDoc + $pinClearanceDoc + $aliasInsetDoc}]
    if {$horizontalLengthDoc < $requiredHorizontalDoc} {
        set horizontalLengthDoc $requiredHorizontalDoc
    }
    set horizontalLengthDoc [::BoomFlowCapture::snapToGrid $horizontalLengthDoc 10]
    set verticalLengthDoc $horizontalLengthDoc

    if {$dirX < 0 && $dirY == 0} {
        set endXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc - $horizontalLengthDoc}] 10]
        set endYDoc $srcYDoc
        set aliasXDoc [::BoomFlowCapture::snapToGrid [expr {$endXDoc + $aliasInsetDoc}] 10]
        set aliasYDoc $srcYDoc
    } elseif {$dirX > 0 && $dirY == 0} {
        set endXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc + $horizontalLengthDoc}] 10]
        set endYDoc $srcYDoc
        set aliasXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc + $pinClearanceDoc}] 10]
        set aliasYDoc $srcYDoc
    } elseif {$dirY != 0} {
        set endXDoc $srcXDoc
        set endYDoc [::BoomFlowCapture::snapToGrid [expr {$srcYDoc + $dirY * $verticalLengthDoc}] 10]
        set aliasXDoc $srcXDoc
        if {$dirY > 0} {
            set aliasYDoc [::BoomFlowCapture::snapToGrid [expr {$endYDoc - $pinClearanceDoc}] 10]
        } else {
            set aliasYDoc [::BoomFlowCapture::snapToGrid [expr {$srcYDoc + $dirY * $pinClearanceDoc}] 10]
        }
    } else {
        set endXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc + $horizontalLengthDoc}] 10]
        set endYDoc $srcYDoc
        set aliasXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc + $pinClearanceDoc}] 10]
        set aliasYDoc $srcYDoc
    }

    return [list $endXDoc $endYDoc $aliasXDoc $aliasYDoc $horizontalLengthDoc $labelWidthDoc]
}

proc ::BoomFlowCapture::isMetricPage {pageObj} {
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return 0
    }
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $pageObj GetIsMetric [::BoomFlowCapture::newDboState]] rc isMetric
    if {$rc == 0 && [string trim "$isMetric"] ne ""} {
        set metricText [string tolower [string trim "$isMetric"]]
        return [expr {$metricText eq "true" || $metricText eq "1"}]
    }
    set granularity [::BoomFlowCapture::getPagePhysicalGranularity $pageObj]
    return [expr {$granularity > 2.0 ? 1 : 0}]
}

proc ::BoomFlowCapture::getPinWireObject {pinObj} {
    if {[::BoomFlowCapture::isNullLike $pinObj]} {
        return ""
    }
    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethod $pinObj GetWire [list $status]] rc wireObj
    if {$rc == 0 && ![::BoomFlowCapture::isNullLike $wireObj]} {
        return $wireObj
    }
    return ""
}

proc ::BoomFlowCapture::isPinUnconnected {pinObj} {
    return [expr {[::BoomFlowCapture::getPinWireObject $pinObj] eq ""}]
}

proc ::BoomFlowCapture::getPinNetAliasName {pinObj} {
    foreach method {GetPinName GetName GetNetName GetDisplayName GetReferenceName} {
        set candidate [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $pinObj $method]]
        if {$candidate ne ""} {
            return $candidate
        }
    }
    return [::BoomFlowCapture::getObjectNetName $pinObj]
}

proc ::BoomFlowCapture::getPinNumberValue {pinObj} {
    set value [::BoomFlowCapture::tryGetTextByMethod $pinObj GetPinNumber]
    if {$value ne ""} {
        return $value
    }
    foreach propName {PinNumber PIN_NUMBER PINNUMBER {Pin Number} {PIN NUMBER}} {
        set value [::BoomFlowCapture::tryGetPropertyValue $pinObj [list $propName]]
        if {$value ne ""} {
            return $value
        }
    }
    return ""
}

proc ::BoomFlowCapture::collectPinsFromPartInstance {partObj {limit 1200}} {
    set pins {}
    if {[::BoomFlowCapture::isNullLike $partObj]} {
        return $pins
    }

    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethod $partObj NewPinsIter [list $status]] createRc iterObj
    if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
        return $pins
    }

    set iterCount 0
    while {$iterCount < $limit} {
        lassign [::BoomFlowCapture::invokeMethod $iterObj NextPin [list $status]] nextRc pinObj
        if {$nextRc != 0 || [::BoomFlowCapture::isNullLike $pinObj]} {
            break
        }
        incr iterCount
        ::BoomFlowCapture::appendUniqueObject pins $pinObj
    }

    catch {delete_DboPartInstPinsIter $iterObj}
    return $pins
}

proc ::BoomFlowCapture::getNaturalNumberFromText {text} {
    set value [string trim "$text"]
    if {[regexp {([0-9]+)$} $value _ number]} {
        return [expr {int($number)}]
    }
    if {[regexp {([0-9]+)} $value _ number]} {
        return [expr {int($number)}]
    }
    return ""
}

proc ::BoomFlowCapture::getSourcePinNumberSortValue {sourceInfo} {
    if {[dict exists $sourceInfo pinNumber] && [dict get $sourceInfo pinNumber] ne ""} {
        return [::BoomFlowCapture::getNaturalNumberFromText [dict get $sourceInfo pinNumber]]
    }
    return ""
}

proc ::BoomFlowCapture::getSourceInfoNetName {sourceKey sourceInfo} {
    if {[dict exists $sourceInfo netName] && [dict get $sourceInfo netName] ne ""} {
        return [dict get $sourceInfo netName]
    }
    return $sourceKey
}

proc ::BoomFlowCapture::compareSourceEntries {first second} {
    lassign $first firstKey firstInfo
    lassign $second secondKey secondInfo
    set firstPinNumber [::BoomFlowCapture::getSourcePinNumberSortValue $firstInfo]
    set secondPinNumber [::BoomFlowCapture::getSourcePinNumberSortValue $secondInfo]

    if {$firstPinNumber eq "" || $secondPinNumber eq ""} {
        return 0
    }
    if {$firstPinNumber < $secondPinNumber} {
        return -1
    }
    if {$firstPinNumber > $secondPinNumber} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::getSortedSourceEntries {sourceMap} {
    set entries {}
    set sortableEntries {}
    set sortablePositions {}
    set index 0
    dict for {sourceKey sourceInfo} $sourceMap {
        set entry [list $sourceKey $sourceInfo]
        lappend entries $entry
        if {[::BoomFlowCapture::getSourcePinNumberSortValue $sourceInfo] ne ""} {
            lappend sortableEntries $entry
            lappend sortablePositions $index
        }
        incr index
    }
    if {[llength $sortableEntries] < 2} {
        return $entries
    }

    set sortedEntries [lsort -command ::BoomFlowCapture::compareSourceEntries $sortableEntries]
    set result $entries
    set sortedIndex 0
    foreach position $sortablePositions {
        lset result $position [lindex $sortedEntries $sortedIndex]
        incr sortedIndex
    }
    return $result
}

proc ::BoomFlowCapture::directionVectorFromName {directionName} {
    switch -- $directionName {
        "left"  { return [list -1 0] }
        "right" { return [list 1 0] }
        "up"    { return [list 0 -1] }
        "down"  { return [list 0 1] }
        default { return [list 0 0] }
    }
}

proc ::BoomFlowCapture::captureRotationDegreesFromEnum {rotationEnum {fallback ""}} {
    set value [string trim "$rotationEnum"]
    if {$value eq ""} {
        return $fallback
    }
    foreach {constName degrees} {
        DboValue_NOROTATION 0
        DboValue_NINETY 90
        DboValue_ONEEIGHTY 180
        DboValue_TWOSEVENTY 270
    } {
        if {[info exists ::$constName] && "$value" eq "[set ::$constName]"} {
            return $degrees
        }
    }
    if {[catch {set intValue [expr {int($value)}]}] == 0} {
        switch -- $intValue {
            0 { return 0 }
            1 { return 90 }
            2 { return 180 }
            3 { return 270 }
            90 { return 90 }
            180 { return 180 }
            270 { return 270 }
            360 { return 0 }
            default { return 0 }
        }
    }
    if {[regexp -nocase {90} $value]} { return 90 }
    if {[regexp -nocase {180} $value]} { return 180 }
    if {[regexp -nocase {270} $value]} { return 270 }
    return $fallback
}

proc ::BoomFlowCapture::getObjectRotationDegrees {obj {fallback ""}} {
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $obj GetRotation [::BoomFlowCapture::newDboState]] rc rotationEnum
    if {$rc == 0} {
        set degrees [::BoomFlowCapture::captureRotationDegreesFromEnum $rotationEnum ""]
        if {$degrees ne ""} {
            return $degrees
        }
    }
    return $fallback
}

proc ::BoomFlowCapture::getDisplayPropRotationDegrees {displayPropObj {fallback ""}} {
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $displayPropObj GetRotation [::BoomFlowCapture::newDboState]] rc rotationEnum
    if {$rc == 0} {
        set degrees [::BoomFlowCapture::captureRotationDegreesFromEnum $rotationEnum ""]
        if {$degrees ne ""} {
            return $degrees
        }
    }
    return $fallback
}

proc ::BoomFlowCapture::setObjectLocationDoc {obj xDoc yDoc} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return 0
    }
    if {[catch {set location [DboTclHelper_sMakeCPoint [expr {int(round(double($xDoc)))}] [expr {int(round(double($yDoc)))}]]}]} {
        return 0
    }

    set status [::BoomFlowCapture::newDboState]
    foreach method {SetLocation SetPosition SetOrigin} {
        foreach args [list [list $status $location] [list $location $status] [list $location]] {
            lassign [::BoomFlowCapture::invokeMethod $obj $method $args] rc result
            if {$rc == 0} {
                catch {$obj MarkModified [::BoomFlowCapture::newDboState]}
                catch {$obj MarkModified}
                return 1
            }
        }
    }
    return 0
}

proc ::BoomFlowCapture::inferOffpageRotationForNameAlign {offpageObj} {
    set rotation [::BoomFlowCapture::getObjectRotationDegrees $offpageObj ""]
    if {$rotation ne ""} {
        return $rotation
    }

    set nameProp [::BoomFlowCapture::getObjectDisplayPropByName $offpageObj "Name"]
    set nameRotation [::BoomFlowCapture::getDisplayPropRotationDegrees $nameProp ""]

    set locationPoint [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetLocation 1]
    set offsetHotSpot [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetOffsetHotSpot]
    if {$locationPoint eq "" || $offsetHotSpot eq ""} {
        return $nameRotation
    }
    lassign $locationPoint originX originY
    lassign $offsetHotSpot hotSpotX hotSpotY
    set offsetX [expr {double($hotSpotX) - double($originX)}]
    set offsetY [expr {double($hotSpotY) - double($originY)}]

    if {$nameRotation eq 90} {
        if {abs($offsetY) < 0.001} {
            return 270
        }
        return 90
    }

    if {abs($offsetX) > 5.0} {
        return 180
    }
    if {abs($offsetY) < 0.001} {
        return 270
    }
    return 0
}

proc ::BoomFlowCapture::rotationToPhysicalDirection {rotation {fallback "right"}} {
    set normalized [expr {int($rotation) % 360}]
    if {$normalized < 0} {
        set normalized [expr {$normalized + 360}]
    }
    switch -- $normalized {
        0   { return "right" }
        90  { return "up" }
        180 { return "left" }
        270 { return "down" }
        default { return $fallback }
    }
}

proc ::BoomFlowCapture::getExistingOffpageOrientation {offpageObj {fallbackDir "right"}} {
    set rot [::BoomFlowCapture::inferOffpageRotationForNameAlign $offpageObj]
    if {[lsearch -exact {0 90 180 270} $rot] < 0} {
        set rot 0
    }
    set originPoint [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetLocation 1]
    set hotPoint [::BoomFlowCapture::getOffpagePlacementPointDoc $offpageObj $fallbackDir]
    if {$originPoint ne "" && $hotPoint ne ""} {
        lassign $originPoint originX originY
        lassign $hotPoint hotX hotY
        set dx [expr {double($hotX) - double($originX)}]
        set dy [expr {double($hotY) - double($originY)}]
        switch -- $rot {
            0 {
                if {$dx > 5.0} { set rot 180 }
            }
            180 {
                if {$dx < 2.0} { set rot 0 }
            }
            90 {
                if {$dy < 2.0} { set rot 270 }
            }
            270 {
                if {$dy > 5.0} { set rot 90 }
            }
        }
    }
    set physDir [::BoomFlowCapture::rotationToPhysicalDirection $rot $fallbackDir]
    return [list $physDir $rot]
}

proc ::BoomFlowCapture::pageContainsOffpage {pageObj targetObj} {
    set targetKey [string trim "$targetObj"]
    if {$targetKey eq ""} {
        return 0
    }
    foreach obj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        if {[string trim "$obj"] eq $targetKey} {
            return 1
        }
    }
    return 0
}

proc ::BoomFlowCapture::deleteOffpageConnectorSafe {pageObj offpageObj} {
    if {[::BoomFlowCapture::isNullLike $pageObj] || [::BoomFlowCapture::isNullLike $offpageObj]} {
        return 0
    }
    set status [::BoomFlowCapture::newDboState]
    set deleted 0

    # Strategy 1: Native GUI select-by-ID + Delete (keeps display cache & Undo stack synced)
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $offpageObj GetId $status] rc objId
    if {$rc == 0 && [string trim "$objId"] ne ""} {
        catch {UnSelectAll}
        if {[catch {SelectObjectById $objId}] == 0} {
            foreach delCmd [list {Delete} {Menu "Edit::Delete"}] {
                if {[catch {uplevel #0 $delCmd}] == 0} {
                    if {![::BoomFlowCapture::pageContainsOffpage $pageObj $offpageObj]} {
                        set deleted 1
                        break
                    }
                }
            }
        }
        catch {UnSelectAll}
    }

    # Strategy 2: Direct DboPage::DeleteOffPageConnector fallback
    if {!$deleted} {
        foreach args [list [list $offpageObj] [list $offpageObj $status] [list $status $offpageObj]] {
            lassign [::BoomFlowCapture::invokeMethod $pageObj DeleteOffPageConnector $args] delRc delRes
            if {$delRc == 0 && ![::BoomFlowCapture::dboStateFailed $delRes]} {
                if {![::BoomFlowCapture::pageContainsOffpage $pageObj $offpageObj]} {
                    set deleted 1
                    break
                }
            }
        }
    }

    if {$deleted} {
        catch {$pageObj MarkModified [::BoomFlowCapture::newDboState]}
        catch {$pageObj MarkModified}
        catch {DboTclHelper_sEvalPage $pageObj}
    }
    return $deleted
}

proc ::BoomFlowCapture::findExistingOffpageNearPoint {pageObj xDoc yDoc {netName ""} {tolerance 8.0}} {
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return ""
    }
    set bestMatch ""
    set bestDist 999999.0
    set bestNetMatch 0
    foreach offpageObj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        set offPt [::BoomFlowCapture::getOffpagePlacementPointDoc $offpageObj "right"]
        if {$offPt eq ""} {
            continue
        }
        lassign $offPt ox oy
        set dx [expr {double($ox) - double($xDoc)}]
        set dy [expr {double($oy) - double($yDoc)}]
        set dist [expr {sqrt($dx * $dx + $dy * $dy)}]
        if {$dist > $tolerance} {
            continue
        }
        set offNet [::BoomFlowCapture::getObjectNetName $offpageObj]
        set isNetMatch [expr {$netName ne "" && [string equal -nocase $offNet $netName]}]
        if {$bestMatch eq "" || ($isNetMatch && !$bestNetMatch) || ($isNetMatch == $bestNetMatch && $dist < $bestDist)} {
            set bestMatch $offpageObj
            set bestDist $dist
            set bestNetMatch $isNetMatch
        }
    }
    return $bestMatch
}

proc ::BoomFlowCapture::findExistingOffpageAtWire {pageObj wireObj {netName ""}} {
    if {[::BoomFlowCapture::isNullLike $pageObj] || [::BoomFlowCapture::isNullLike $wireObj]} {
        return ""
    }
    set endpoints [::BoomFlowCapture::getWireEndpointsDoc $wireObj]
    if {$endpoints eq ""} {
        return ""
    }
    lassign $endpoints startX startY endX endY
    set startHit [::BoomFlowCapture::findExistingOffpageNearPoint $pageObj $startX $startY $netName 8.0]
    set endHit [::BoomFlowCapture::findExistingOffpageNearPoint $pageObj $endX $endY $netName 8.0]

    set chosenHit ""
    set anchorX 0.0
    set anchorY 0.0
    set otherX 0.0
    set otherY 0.0
    if {$endHit ne "" && $startHit eq ""} {
        set chosenHit $endHit
        set anchorX $endX; set anchorY $endY
        set otherX $startX; set otherY $startY
    } elseif {$startHit ne "" && $endHit eq ""} {
        set chosenHit $startHit
        set anchorX $startX; set anchorY $startY
        set otherX $endX; set otherY $endY
    } elseif {$endHit ne "" && $startHit ne ""} {
        set endNet [::BoomFlowCapture::getObjectNetName $endHit]
        if {$netName ne "" && [string equal -nocase $endNet $netName]} {
            set chosenHit $endHit
            set anchorX $endX; set anchorY $endY
            set otherX $startX; set otherY $startY
        } else {
            set chosenHit $startHit
            set anchorX $startX; set anchorY $startY
            set otherX $endX; set otherY $endY
        }
    } else {
        return ""
    }

    set dirName [::BoomFlowCapture::directionNameFromVectorDoc \
        [expr {double($anchorX) - double($otherX)}] \
        [expr {double($anchorY) - double($otherY)}] \
        "" \
    ]
    return [dict create \
        offpageObj $chosenHit \
        point [list $anchorX $anchorY] \
        connectedPoint [list $otherX $otherY] \
        directionName $dirName \
    ]
}

proc ::BoomFlowCapture::realignSelectedOffpageNamesJson {paramsJson} {
    set scope [string tolower [::BoomFlowCapture::jsonGetString $paramsJson scope "selection"]]
    set fallbackToPage [::BoomFlowCapture::jsonGetBoolean $paramsJson fallbackToPage 1]
    set activePageObj [::BoomFlowCapture::getActivePageObject]

    set targetOffpages {}
    set effectiveScope "selection"
    if {$scope ne "page"} {
        foreach selectedObj [::BoomFlowCapture::getSelectedObjectsList] {
            set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
            if {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
                ::BoomFlowCapture::appendUniqueObject targetOffpages $baseObj
            } elseif {[::BoomFlowCapture::isWireLikeObject $baseObj] && ![::BoomFlowCapture::isNullLike $activePageObj]} {
                set wireNet [::BoomFlowCapture::getObjectNetName $baseObj]
                set hitInfo [::BoomFlowCapture::findExistingOffpageAtWire $activePageObj $baseObj $wireNet]
                if {$hitInfo ne ""} {
                    ::BoomFlowCapture::appendUniqueObject targetOffpages [dict get $hitInfo offpageObj]
                }
            }
        }
    }
    if {[llength $targetOffpages] == 0 && ($scope eq "page" || $fallbackToPage) && ![::BoomFlowCapture::isNullLike $activePageObj]} {
        set targetOffpages [::BoomFlowCapture::collectPageOffpages $activePageObj]
        set effectiveScope "page"
    }

    set alignedCount 0
    set skippedCount 0
    set explicitSymbol [::BoomFlowCapture::jsonGetString $paramsJson symbolName ""]
    foreach offpageObj $targetOffpages {
        lassign [::BoomFlowCapture::getExistingOffpageOrientation $offpageObj "right"] _ rotation
        if {[lsearch -exact {0 90 180 270} $rotation] < 0} {
            incr skippedCount
            continue
        }
        set symbolName $explicitSymbol
        if {$symbolName eq ""} {
            set symbolName [::BoomFlowCapture::getOffpageSymbolName $offpageObj]
        }
        if {[::BoomFlowCapture::alignOffpageNameDisplayProp $offpageObj $symbolName $rotation]} {
            incr alignedCount
        } else {
            incr skippedCount
        }
    }

    if {$alignedCount > 0 && ![::BoomFlowCapture::isNullLike $activePageObj]} {
        catch {$activePageObj MarkModified [::BoomFlowCapture::newDboState]}
        catch {DboTclHelper_sEvalPage $activePageObj}
        catch {Menu "View::Zoom::Redraw"}
    }

    set message [format "Aligned %d off-page label(s) (%s)." $alignedCount $effectiveScope]
    return [::BoomFlowCapture::jsonObject [list \
        "alignedCount" $alignedCount \
        "skippedCount" $skippedCount \
        "scope" [::BoomFlowCapture::jsonString $effectiveScope] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}

proc ::BoomFlowCapture::selectObjectForEditCommand {obj} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return 0
    }

    catch {UnSelectAll}

    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $obj GetId $status] rc objId
    if {$rc == 0 && [string trim "$objId"] ne ""} {
        foreach selectCmd [list \
            [list SelectObjectById $objId] \
            [list SelectObjectById $objId 1] \
            [list SelectObjectById $objId true] \
        ] {
            if {[catch {uplevel #0 $selectCmd}] == 0} {
                return 1
            }
        }
    }

    set bounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $obj]]
    if {$bounds eq ""} {
        set bounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getObjectBoundsDoc $obj]]
    }
    if {$bounds eq ""} {
        return 0
    }

    lassign $bounds minX minY maxX maxY
    set padDoc 4.0
    set left [expr {(double($minX) - $padDoc) / 100.0}]
    set top [expr {(double($maxY) + $padDoc) / 100.0}]
    set right [expr {(double($maxX) + $padDoc) / 100.0}]
    set bottom [expr {(double($minY) - $padDoc) / 100.0}]
    foreach selectCmd [list \
        [list SelectBlock $left $top $right $bottom 0] \
        [list SelectBlock $left $top $right $bottom] \
    ] {
        if {[catch {uplevel #0 $selectCmd}] == 0} {
            return 1
        }
    }

    return 0
}

proc ::BoomFlowCapture::rotateObjectByCommand {obj degrees {debugLabel "object"}} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return 0
    }

    set normalized [expr {int($degrees) % 360}]
    if {$normalized < 0} {
        set normalized [expr {$normalized + 360}]
    }
    if {$normalized == 0} {
        return 1
    }
    if {[lsearch -exact {90 180 270} $normalized] < 0} {
        ::BoomFlowCapture::log "rotate-command: invalid degrees=$degrees for $debugLabel"
        return 0
    }

    if {![::BoomFlowCapture::selectObjectForEditCommand $obj]} {
        ::BoomFlowCapture::log "rotate-command: failed to select $debugLabel"
        return 0
    }

    set originalRotateProps ""
    set hasRotateProps 0
    if {[llength [info commands GetOptionBool]] > 0 && [llength [info commands SetOptionBool]] > 0} {
        if {[catch {set originalRotateProps [GetOptionBool RotateInstPropInContext]}] == 0} {
            set hasRotateProps 1
            catch {SetOptionBool RotateInstPropInContext ON}
        }
    }

    set numRotations [expr {$normalized / 90}]
    set succeeded 1
    for {set r 0} {$r < $numRotations} {incr r} {
        set rotated 0
        if {[llength [info commands Rotate]] > 0 && [catch {Rotate} rotateErr] == 0} {
            set rotated 1
        } elseif {[catch {Menu "Edit::Rotate::Rotate90"} menuErr] == 0} {
            set rotated 1
        }
        if {!$rotated} {
            set succeeded 0
            ::BoomFlowCapture::log "rotate-command: failed at [expr {$r + 1}]/$numRotations for $debugLabel"
            break
        }
    }

    if {$hasRotateProps} {
        catch {SetOptionBool RotateInstPropInContext $originalRotateProps}
    }
    catch {UnSelectAll}
    return $succeeded
}

proc ::BoomFlowCapture::setAliasRotation {aliasObj degrees} {
    if {[::BoomFlowCapture::isNullLike $aliasObj]} {
        return 0
    }

    set normalized [expr {int($degrees) % 360}]
    if {$normalized < 0} {
        set normalized [expr {$normalized + 360}]
    }
    set currentRotation [::BoomFlowCapture::getObjectRotationDegrees $aliasObj ""]
    if {$currentRotation ne "" && $currentRotation == $normalized} {
        return 1
    }

    set rotationEnum [::BoomFlowCapture::captureRotationEnumFromDegrees $normalized]
    set status [::BoomFlowCapture::newDboState]
    foreach value [list $rotationEnum $normalized] {
        foreach args [list [list $status $value] [list $value $status] [list $value]] {
            lassign [::BoomFlowCapture::invokeMethod $aliasObj SetRotation $args] rc result
            if {$rc == 0} {
                catch {$aliasObj MarkModified [::BoomFlowCapture::newDboState]}
                catch {$aliasObj MarkModified}
                set verifiedRotation [::BoomFlowCapture::getObjectRotationDegrees $aliasObj ""]
                ::BoomFlowCapture::log "alias rotation: SetRotation value=$value target=$normalized verify=$verifiedRotation"
                if {$verifiedRotation eq "" || $verifiedRotation == $normalized} {
                    return 1
                }
            }
        }
    }

    set assumedCurrent 0
    if {[lsearch -exact {0 90 180 270} $currentRotation] >= 0} {
        set assumedCurrent $currentRotation
    }
    set delta [expr {($normalized - $assumedCurrent) % 360}]
    if {$delta < 0} {
        set delta [expr {$delta + 360}]
    }
    if {$delta != 0 && [::BoomFlowCapture::rotateObjectByCommand $aliasObj $delta "alias"]} {
        set verifiedRotation [::BoomFlowCapture::getObjectRotationDegrees $aliasObj ""]
        if {$verifiedRotation eq "" || $verifiedRotation == $normalized} {
            return 1
        }
        ::BoomFlowCapture::log "alias rotation: command rotated but GetRotation=$verifiedRotation expected=$normalized"
    }

    return 0
}

proc ::BoomFlowCapture::collectPageAliases {pageObj} {
    set aliasObjs {}
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return $aliasObjs
    }
    foreach wireObj [::BoomFlowCapture::collectPageWires $pageObj] {
        foreach aliasObj [::BoomFlowCapture::collectWireAliases $wireObj] {
            ::BoomFlowCapture::appendUniqueObject aliasObjs $aliasObj
        }
    }
    return $aliasObjs
}

proc ::BoomFlowCapture::findPlacedWire {pageObj previousWireMap startXDoc startYDoc endXDoc endYDoc} {
    set fallbackObj ""
    foreach wireObj [::BoomFlowCapture::collectPageWires $pageObj] {
        set wireKey [string trim "$wireObj"]
        if {$wireKey eq ""} {
            continue
        }
        set endpoints [::BoomFlowCapture::getWireEndpointsDoc $wireObj]
        if {![::BoomFlowCapture::wireEndpointsSameDoc $endpoints [list $startXDoc $startYDoc $endXDoc $endYDoc] 3.0]} {
            continue
        }
        if {![dict exists $previousWireMap $wireKey]} {
            return $wireObj
        }
        if {$fallbackObj eq ""} {
            set fallbackObj $wireObj
        }
    }
    return $fallbackObj
}

proc ::BoomFlowCapture::distanceToAliasDoc {aliasObj xDoc yDoc} {
    set bounds [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]
    if {$bounds ne ""} {
        return [::BoomFlowCapture::distanceToBoundsDoc $xDoc $yDoc $bounds]
    }

    set point [::BoomFlowCapture::tryGetPointDocByMethod $aliasObj GetLocation 1]
    if {$point eq ""} {
        return 0
    }
    lassign $point pointX pointY
    set dx [expr {double($pointX) - double($xDoc)}]
    set dy [expr {double($pointY) - double($yDoc)}]
    return [expr {sqrt($dx * $dx + $dy * $dy)}]
}

proc ::BoomFlowCapture::findWireAliasByNameNear {wireObj netName xDoc yDoc} {
    set normalizedNet [::BoomFlowCapture::normalizeNetName $netName]
    set bestAlias ""
    set bestDistance ""
    foreach aliasObj [::BoomFlowCapture::collectWireAliases $wireObj] {
        set aliasName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $aliasObj GetName]]
        if {$normalizedNet ne "" && ![string equal -nocase $aliasName $normalizedNet]} {
            continue
        }

        set distance [::BoomFlowCapture::distanceToAliasDoc $aliasObj $xDoc $yDoc]
        if {$bestDistance eq "" || $distance < $bestDistance} {
            set bestAlias $aliasObj
            set bestDistance $distance
        }
    }
    return $bestAlias
}

proc ::BoomFlowCapture::findPlacedAliasByNameNear {pageObj previousAliasMap netName xDoc yDoc} {
    set normalizedNet [::BoomFlowCapture::normalizeNetName $netName]
    set bestNewAlias ""
    set bestNewDistance ""
    set bestFallbackAlias ""
    set bestFallbackDistance ""

    foreach aliasObj [::BoomFlowCapture::collectPageAliases $pageObj] {
        set aliasName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $aliasObj GetName]]
        if {$normalizedNet ne "" && ![string equal -nocase $aliasName $normalizedNet]} {
            continue
        }

        set distance [::BoomFlowCapture::distanceToAliasDoc $aliasObj $xDoc $yDoc]
        set aliasKey [string trim "$aliasObj"]
        if {$aliasKey ne "" && ![dict exists $previousAliasMap $aliasKey]} {
            if {$bestNewDistance eq "" || $distance < $bestNewDistance} {
                set bestNewAlias $aliasObj
                set bestNewDistance $distance
            }
        } elseif {$bestFallbackDistance eq "" || $distance < $bestFallbackDistance} {
            set bestFallbackAlias $aliasObj
            set bestFallbackDistance $distance
        }
    }

    if {![::BoomFlowCapture::isNullLike $bestNewAlias]} {
        return $bestNewAlias
    }
    return $bestFallbackAlias
}

proc ::BoomFlowCapture::getWireNetAliasRotationForDirection {dirX dirY} {
    if {$dirY != 0} {
        # Match vertical pin names: text bottom faces right for both top/bottom pins.
        return 90
    }
    return 0
}

proc ::BoomFlowCapture::alignWireNetAlias {aliasObj srcXDoc srcYDoc endXDoc endYDoc dirX dirY aliasXDoc aliasYDoc netName} {
    if {[::BoomFlowCapture::isNullLike $aliasObj]} {
        return 0
    }

    set rotation [::BoomFlowCapture::getWireNetAliasRotationForDirection $dirX $dirY]
    ::BoomFlowCapture::setAliasRotation $aliasObj $rotation

    set targetX $aliasXDoc
    set targetY $aliasYDoc
    set clearanceDoc 1.0
    set pinClearanceDoc 20.0
    set estimatedWidthDoc [::BoomFlowCapture::estimateNetAliasWidthDoc $netName]
    set estimatedHeightDoc [expr {[string length [string trim "$netName"]] * 5.0}]
    if {$estimatedHeightDoc < 25.0} {
        set estimatedHeightDoc 25.0
    }

    if {$dirY != 0} {
        set targetX $srcXDoc
        if {$dirY > 0} {
            set targetY [expr {double($endYDoc) - $pinClearanceDoc}]
        } else {
            set targetY [expr {double($srcYDoc) + double($dirY) * $pinClearanceDoc}]
        }
    } elseif {$dirX < 0} {
        set targetX [expr {double($endXDoc) + 10.0}]
        set targetY $srcYDoc
    } else {
        set targetX [expr {double($srcXDoc) + $pinClearanceDoc}]
        set targetY $srcYDoc
    }

    if {![::BoomFlowCapture::setObjectLocationDoc $aliasObj $targetX $targetY]} {
        ::BoomFlowCapture::log "wire-net alias align: unable to set location for $netName"
        return 0
    }

    set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]]
    if {$finalBounds ne ""} {
        lassign $finalBounds finalMinX finalMinY finalMaxX finalMaxY
        if {$dirY < 0} {
            set deltaY [expr {(double($srcYDoc) - $pinClearanceDoc) - double($finalMaxY)}]
            if {abs($deltaY) >= 0.5} {
                set targetY [expr {double($targetY) + $deltaY}]
                ::BoomFlowCapture::setObjectLocationDoc $aliasObj $targetX $targetY
                set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]]
            }
        } elseif {$dirY > 0} {
            set deltaY [expr {(double($endYDoc) - $pinClearanceDoc) - double($finalMaxY)}]
            if {abs($deltaY) >= 0.5} {
                set targetY [expr {double($targetY) + $deltaY}]
                ::BoomFlowCapture::setObjectLocationDoc $aliasObj $targetX $targetY
                set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]]
            }
        } elseif {$dirX < 0} {
            set deltaX [expr {(double($endXDoc) + 10.0) - double($finalMinX)}]
            if {abs($deltaX) >= 0.5} {
                set targetX [expr {double($targetX) + $deltaX}]
                ::BoomFlowCapture::setObjectLocationDoc $aliasObj $targetX $targetY
                set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]]
            }
        } else {
            set deltaX [expr {(double($srcXDoc) + $pinClearanceDoc) - double($finalMinX)}]
            if {abs($deltaX) >= 0.5} {
                set targetX [expr {double($targetX) + $deltaX}]
                ::BoomFlowCapture::setObjectLocationDoc $aliasObj $targetX $targetY
                set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]]
            }
        }
    }

    ::BoomFlowCapture::log "wire-net alias align: $netName rot=$rotation loc=($aliasXDoc,$aliasYDoc)->($targetX,$targetY) bbox=$finalBounds estimate=($estimatedWidthDoc,$estimatedHeightDoc)"
    catch {$aliasObj MarkModified [::BoomFlowCapture::newDboState]}
    catch {$aliasObj MarkModified}
    return 1
}

proc ::BoomFlowCapture::findPageOffpageByNetName {pageObj netName} {
    set normalizedNet [::BoomFlowCapture::normalizeNetName $netName]
    if {$normalizedNet eq ""} {
        return ""
    }
    foreach offpageObj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        if {[string equal -nocase [::BoomFlowCapture::getObjectNetName $offpageObj] $normalizedNet]} {
            return $offpageObj
        }
    }
    return ""
}

proc ::BoomFlowCapture::isLikelyOffpageSymbolLocalWire {wireObj} {
    set endpoints [::BoomFlowCapture::getWireEndpointsDoc $wireObj]
    if {$endpoints eq ""} {
        return 0
    }

    lassign $endpoints startX startY endX endY
    set maxAbsCoord 0
    foreach value [list $startX $startY $endX $endY] {
        set absValue [expr {abs(double($value))}]
        if {$absValue > $maxAbsCoord} {
            set maxAbsCoord $absValue
        }
    }

    return [expr {$maxAbsCoord <= 200}]
}

proc ::BoomFlowCapture::registerPinNetSource {varName pinObj {extraMeta ""} {requireUnconnected 1} {logSkipped 1}} {
    upvar 1 $varName sourceMap
    if {$requireUnconnected && ![::BoomFlowCapture::isPinUnconnected $pinObj]} {
        if {$logSkipped} {
            ::BoomFlowCapture::log "pin source: skipped connected pin [::BoomFlowCapture::tryGetObjectName $pinObj]"
        }
        return [dict create \
            addedCount 0 \
            skippedConnectedCount 1 \
            skippedUnnamedCount 0 \
        ]
    }

    set netName [::BoomFlowCapture::getPinNetAliasName $pinObj]
    if {$netName eq ""} {
        if {$logSkipped} {
            ::BoomFlowCapture::log "pin source: skipped unnamed pin [::BoomFlowCapture::tryGetObjectName $pinObj]"
        }
        return [dict create \
            addedCount 0 \
            skippedConnectedCount 0 \
            skippedUnnamedCount 1 \
        ]
    }

    set meta [dict create pinNumber [::BoomFlowCapture::getPinNumberValue $pinObj]]
    if {[llength $extraMeta] > 0} {
        dict for {key value} $extraMeta {
            dict set meta $key $value
        }
    }

    set sourceKey "pin:[string trim "$pinObj"]"
    ::BoomFlowCapture::registerNetSourceWithMeta sourceMap $pinObj $netName "pin" $meta $sourceKey
    return [dict create \
        addedCount 1 \
        skippedConnectedCount 0 \
        skippedUnnamedCount 0 \
    ]
}

proc ::BoomFlowCapture::collectUnconnectedPinNetSourcesFromPart {varName partObj} {
    upvar 1 $varName sourceMap
    set addedCount 0
    set skippedConnectedCount 0
    set skippedUnnamedCount 0
    set pinCount 0

    foreach pinObj [::BoomFlowCapture::collectPinsFromPartInstance $partObj] {
        incr pinCount
        set pinStats [::BoomFlowCapture::registerPinNetSource sourceMap $pinObj [dict create \
            expandedFromPart 1 \
            partObject $partObj \
        ] 1 0]
        incr addedCount [dict get $pinStats addedCount]
        incr skippedConnectedCount [dict get $pinStats skippedConnectedCount]
        incr skippedUnnamedCount [dict get $pinStats skippedUnnamedCount]
    }

    ::BoomFlowCapture::log "wire-net: expanded part pins added=$addedCount connected=$skippedConnectedCount unnamed=$skippedUnnamedCount"
    return [dict create \
        addedCount $addedCount \
        pinCount $pinCount \
        skippedConnectedCount $skippedConnectedCount \
        skippedUnnamedCount $skippedUnnamedCount \
    ]
}

proc ::BoomFlowCapture::buildPlacementFailureJson {netName errorText} {
    return [::BoomFlowCapture::jsonObject [list \
        "netName" [::BoomFlowCapture::jsonString $netName] \
        "error" [::BoomFlowCapture::jsonString $errorText] \
    ]]
}

proc ::BoomFlowCapture::collectNetNamesFromSourceEntries {sourceEntries} {
    set netNames {}
    foreach sourceEntry $sourceEntries {
        lassign $sourceEntry sourceKey sourceInfo
        lappend netNames [::BoomFlowCapture::getSourceInfoNetName $sourceKey $sourceInfo]
    }
    return $netNames
}

proc ::BoomFlowCapture::placeWireNetSourceEntry {activePageObj sourceEntry connectorSide batchWireLengthDoc} {
    lassign $sourceEntry sourceKey sourceInfo
    set netName [::BoomFlowCapture::getSourceInfoNetName $sourceKey $sourceInfo]
    set sourceObject [dict get $sourceInfo object]

    set placementPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide $activePageObj]
    if {$placementPointDoc eq ""} {
        return [dict create \
            placedCount 0 \
            failedCount 1 \
            failureJson [::BoomFlowCapture::buildPlacementFailureJson $netName "Unable to determine placement coordinates."] \
        ]
    }

    lassign $placementPointDoc srcXDocRaw srcYDocRaw
    set srcXDoc [::BoomFlowCapture::snapToGrid $srcXDocRaw 10]
    set srcYDoc [::BoomFlowCapture::snapToGrid $srcYDocRaw 10]
    set srcX [expr {$srcXDoc / 100.0}]
    set srcY [expr {$srcYDoc / 100.0}]

    set physicalDirection [::BoomFlowCapture::getSourcePlacementDirectionDoc $activePageObj $sourceObject $connectorSide]
    lassign [::BoomFlowCapture::directionVectorFromName $physicalDirection] dirX dirY
    if {$dirX == 0 && $dirY == 0} {
        if {$connectorSide eq "left"} { set dirX -1 } else { set dirX 1 }
    }
    ::BoomFlowCapture::log "wire-net: physical direction=$physicalDirection vector=($dirX,$dirY)"

    lassign [::BoomFlowCapture::computeWireNetPlacementDoc \
        $srcXDoc $srcYDoc $dirX $dirY $netName $batchWireLengthDoc] \
        endXDoc endYDoc aliasXDoc aliasYDoc wireLengthDoc labelWidthDoc

    set endX [expr {$endXDoc / 100.0}]
    set endY [expr {$endYDoc / 100.0}]

    ::BoomFlowCapture::log "wire-net: $netName inch=($srcX,$srcY)->($endX,$endY) wireLen=$wireLengthDoc labelWidth=$labelWidthDoc"

    set previousWireMap [::BoomFlowCapture::buildObjectMap [::BoomFlowCapture::collectPageWires $activePageObj]]
    if {[catch {PlaceWire $srcX $srcY $endX $endY} wireResult] != 0} {
        ::BoomFlowCapture::log "wire-net: PlaceWire FAILED $netName - $wireResult"
        return [dict create \
            placedCount 0 \
            failedCount 1 \
            failureJson [::BoomFlowCapture::buildPlacementFailureJson $netName "PlaceWire failed: $wireResult"] \
        ]
    }
    set placedWireObj [::BoomFlowCapture::findPlacedWire $activePageObj $previousWireMap $srcXDoc $srcYDoc $endXDoc $endYDoc]

    set aliasX [expr {$aliasXDoc / 100.0}]
    set aliasY [expr {$aliasYDoc / 100.0}]
    set previousAliasMap [::BoomFlowCapture::buildObjectMap [::BoomFlowCapture::collectPageAliases $activePageObj]]
    if {[catch {PlaceNetAlias $aliasX $aliasY $netName} aliasResult] != 0} {
        ::BoomFlowCapture::log "wire-net: PlaceNetAlias FAILED $netName - $aliasResult"
        return [dict create \
            placedCount 0 \
            failedCount 1 \
            failureJson [::BoomFlowCapture::buildPlacementFailureJson $netName "PlaceNetAlias failed: $aliasResult"] \
        ]
    }

    set aliasObj ""
    if {[::BoomFlowCapture::isAliasObject $aliasResult]} {
        set aliasObj $aliasResult
    }
    if {[::BoomFlowCapture::isNullLike $aliasObj]} {
        set aliasObj [::BoomFlowCapture::findPlacedAliasByNameNear $activePageObj $previousAliasMap $netName $aliasXDoc $aliasYDoc]
    }
    if {[::BoomFlowCapture::isNullLike $aliasObj] && ![::BoomFlowCapture::isNullLike $placedWireObj]} {
        set aliasObj [::BoomFlowCapture::findWireAliasByNameNear $placedWireObj $netName $aliasXDoc $aliasYDoc]
    }
    if {![::BoomFlowCapture::isNullLike $aliasObj]} {
        ::BoomFlowCapture::alignWireNetAlias \
            $aliasObj \
            $srcXDoc $srcYDoc \
            $endXDoc $endYDoc \
            $dirX $dirY \
            $aliasXDoc $aliasYDoc \
            $netName
    } else {
        ::BoomFlowCapture::log "wire-net: alias object not found for $netName after PlaceNetAlias"
    }

    ::BoomFlowCapture::log "wire-net: SUCCESS $netName"
    return [dict create placedCount 1 failedCount 0 failureJson ""]
}

proc ::BoomFlowCapture::inspectOffpageSelectionJson {paramsJson} {
    set activePageObj [::BoomFlowCapture::getActivePageObject]
    set activePageName ""
    if {![::BoomFlowCapture::isNullLike $activePageObj]} {
        set activePageName [::BoomFlowCapture::tryGetObjectName $activePageObj]
    }
    set selectedObjs [::BoomFlowCapture::getSelectedObjectsList]

    set countOffpage 0
    set countWire 0
    set countPin 0
    set countPort 0
    set countPart 0
    set itemJsonList {}

    foreach selectedObj $selectedObjs {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {[::BoomFlowCapture::isNullLike $baseObj]} {
            continue
        }
        set kind ""
        set netName ""
        set logicalDir ""
        set hasExisting 0
        set pinCount 0

        if {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            set kind "offpage"
            incr countOffpage
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
            set logicalDir [::BoomFlowCapture::inferOffpageLogicalDirection $baseObj]
            set hasExisting 1
        } elseif {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
            set kind "wire"
            incr countWire
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetNetName]]
            }
            if {![::BoomFlowCapture::isNullLike $activePageObj]} {
                set hitInfo [::BoomFlowCapture::findExistingOffpageAtWire $activePageObj $baseObj $netName]
                if {$hitInfo ne ""} {
                    set hasExisting 1
                    set logicalDir [::BoomFlowCapture::inferOffpageLogicalDirection [dict get $hitInfo offpageObj]]
                }
            }
        } elseif {[::BoomFlowCapture::isPinLikeObject $baseObj]} {
            set kind "pin"
            incr countPin
            set netName [::BoomFlowCapture::getPinNetAliasName $baseObj]
            if {![::BoomFlowCapture::isNullLike $activePageObj]} {
                set pt [::BoomFlowCapture::getPinPlacementPointDoc $baseObj "right"]
                if {$pt ne ""} {
                    lassign $pt px py
                    set hitObj [::BoomFlowCapture::findExistingOffpageNearPoint $activePageObj $px $py $netName 8.0]
                    if {$hitObj ne ""} {
                        set hasExisting 1
                        set logicalDir [::BoomFlowCapture::inferOffpageLogicalDirection $hitObj]
                    }
                }
            }
        } elseif {[::BoomFlowCapture::isPortLikeObject $baseObj]} {
            set kind "port"
            incr countPort
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
        } elseif {[::BoomFlowCapture::isPartInstanceLikeObject $baseObj]} {
            set kind "part"
            incr countPart
            set netName [::BoomFlowCapture::resolvePartRefdes $baseObj]
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::tryGetObjectName $baseObj]
            }
            set tmpMap [dict create]
            set expandStats [::BoomFlowCapture::collectUnconnectedPinNetSourcesFromPart tmpMap $baseObj]
            set pinCount [dict get $expandStats addedCount]
        } else {
            continue
        }

        lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
            "netName" [::BoomFlowCapture::jsonString $netName] \
            "kind" [::BoomFlowCapture::jsonString $kind] \
            "direction" [::BoomFlowCapture::jsonString $logicalDir] \
            "hasExistingOffpage" [expr {$hasExisting ? "true" : "false"}] \
            "pinCount" $pinCount \
        ]]
    }

    set summaryJson [::BoomFlowCapture::jsonObject [list \
        "offpage" $countOffpage \
        "wire" $countWire \
        "pin" $countPin \
        "port" $countPort \
        "part" $countPart \
    ]]

    return [::BoomFlowCapture::jsonObject [list \
        "activePageName" [::BoomFlowCapture::jsonString $activePageName] \
        "selectedCount" [llength $itemJsonList] \
        "summary" $summaryJson \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
    ]]
}

proc ::BoomFlowCapture::flipOffpageDirectionJson {paramsJson} {
    set activePageObj [::BoomFlowCapture::getActivePageObject]
    if {[::BoomFlowCapture::isNullLike $activePageObj]} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "createdCount" 0 \
            "replacedCount" 0 \
            "skippedCount" 0 \
            "failedCount" 0 \
            "items" "\[\]" \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No active page found."] \
        ]]
    }

    variable offpageLibPath
    if {$offpageLibPath eq ""} {
        ::BoomFlowCapture::resolveOffpageLibrary
    }
    set libraryPath $offpageLibPath

    set targetOffpages {}
    foreach selectedObj [::BoomFlowCapture::getSelectedObjectsList] {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {[::BoomFlowCapture::isNullLike $baseObj]} {
            continue
        }
        if {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            ::BoomFlowCapture::appendUniqueObject targetOffpages $baseObj
        } elseif {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
            set wireNet [::BoomFlowCapture::getObjectNetName $baseObj]
            set hitInfo [::BoomFlowCapture::findExistingOffpageAtWire $activePageObj $baseObj $wireNet]
            if {$hitInfo ne ""} {
                ::BoomFlowCapture::appendUniqueObject targetOffpages [dict get $hitInfo offpageObj]
            }
        }
    }

    if {[llength $targetOffpages] == 0} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "createdCount" 0 \
            "replacedCount" 0 \
            "skippedCount" 0 \
            "failedCount" 0 \
            "items" "\[\]" \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No off-page connectors selected to flip."] \
        ]]
    }

    # Snapshot all targets BEFORE modifying the page
    set planList {}
    set skippedCount 0
    foreach offObj $targetOffpages {
        set netName [::BoomFlowCapture::getObjectNetName $offObj]
        set curDir [::BoomFlowCapture::inferOffpageLogicalDirection $offObj]
        if {$curDir eq "input"} {
            set nextDir "output"
        } elseif {$curDir eq "output"} {
            set nextDir "input"
        } else {
            incr skippedCount
            continue
        }
        set targetPt [::BoomFlowCapture::getOffpagePlacementPointDoc $offObj "right"]
        if {$targetPt eq "" || $netName eq ""} {
            incr skippedCount
            continue
        }
        lassign [::BoomFlowCapture::getExistingOffpageOrientation $offObj "right"] physDir rotation
        lappend planList [dict create \
            oldObj $offObj \
            netName $netName \
            nextDir $nextDir \
            physDir $physDir \
            rotation $rotation \
            targetPt $targetPt \
        ]
    }

    set replacedCount 0
    set failedCount 0
    set itemJsonList {}
    set failureJsonList {}
    set newlyPlacedOffpages {}

    foreach plan $planList {
        set oldObj [dict get $plan oldObj]
        set netName [dict get $plan netName]
        set nextDir [dict get $plan nextDir]
        set physDir [dict get $plan physDir]
        set rotation [dict get $plan rotation]
        lassign [dict get $plan targetPt] targetXDoc targetYDoc
        set targetX [format "%.4f" [::BoomFlowCapture::docToUser $activePageObj $targetXDoc]]
        set targetY [format "%.4f" [::BoomFlowCapture::docToUser $activePageObj $targetYDoc]]
        set physicalSide [::BoomFlowCapture::connectorSideFromDirectionName $physDir "right"]
        set symbolName [::BoomFlowCapture::chooseOffpageSymbolName $physicalSide $nextDir]

        if {![::BoomFlowCapture::deleteOffpageConnectorSafe $activePageObj $oldObj]} {
            incr failedCount
            set errMsg "Failed to remove existing off-page connector."
            lappend failureJsonList [::BoomFlowCapture::buildPlacementFailureJson $netName $errMsg]
            lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                "netName" [::BoomFlowCapture::jsonString $netName] \
                "action" "\"failed\"" \
                "direction" [::BoomFlowCapture::jsonString $nextDir] \
                "symbolName" [::BoomFlowCapture::jsonString $symbolName] \
                "error" [::BoomFlowCapture::jsonString $errMsg] \
            ]]
            continue
        }

        if {[catch {
            ::BoomFlowCapture::placeOffpageConnector \
                $activePageObj \
                $targetX $targetY \
                $libraryPath $symbolName \
                $netName $physicalSide \
                1 $targetXDoc $targetYDoc \
                $rotation $physDir $nextDir
        } placeResult] == 0} {
            incr replacedCount
            variable lastPlacedOffpageObj
            if {![::BoomFlowCapture::isNullLike $lastPlacedOffpageObj]} {
                lappend newlyPlacedOffpages $lastPlacedOffpageObj
            }
            lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                "netName" [::BoomFlowCapture::jsonString $netName] \
                "action" "\"replaced\"" \
                "direction" [::BoomFlowCapture::jsonString $nextDir] \
                "symbolName" [::BoomFlowCapture::jsonString $placeResult] \
                "error" "\"\"" \
            ]]
        } else {
            incr failedCount
            lappend failureJsonList [::BoomFlowCapture::buildPlacementFailureJson $netName $placeResult]
            lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                "netName" [::BoomFlowCapture::jsonString $netName] \
                "action" "\"failed\"" \
                "direction" [::BoomFlowCapture::jsonString $nextDir] \
                "symbolName" [::BoomFlowCapture::jsonString $symbolName] \
                "error" [::BoomFlowCapture::jsonString $placeResult] \
            ]]
        }
    }

    catch {DboTclHelper_sEvalPage $activePageObj}
    catch {Menu "View::Zoom::Redraw"}
    if {[llength $newlyPlacedOffpages] > 0} {
        ::BoomFlowCapture::selectObjectsByIds $newlyPlacedOffpages
    }

    set message [format "Flipped %d off-page connector(s) (skipped %d, failed %d)." $replacedCount $skippedCount $failedCount]
    return [::BoomFlowCapture::jsonObject [list \
        "placedCount" $replacedCount \
        "createdCount" 0 \
        "replacedCount" $replacedCount \
        "skippedCount" $skippedCount \
        "failedCount" $failedCount \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}

proc ::BoomFlowCapture::createOffpageConnectors {paramsJson} {
    set direction [::BoomFlowCapture::jsonGetString $paramsJson direction "input"]
    set mode [::BoomFlowCapture::jsonGetString $paramsJson mode "offpage"]
    set expandPartPins [::BoomFlowCapture::jsonGetBoolean $paramsJson expandPartPins [expr {$mode eq "wire-net"}]]
    set wireLengthDoc [::BoomFlowCapture::jsonGetInt $paramsJson wireLengthDoc 0]

    set activePageObj [::BoomFlowCapture::getActivePageObject]
    if {[::BoomFlowCapture::isNullLike $activePageObj]} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "createdCount" 0 \
            "replacedCount" 0 \
            "failedCount" 0 \
            "items" "\[\]" \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No active page found."] \
        ]]
    }

    set selectedObjs [::BoomFlowCapture::getSelectedObjectsList]
    if {[llength $selectedObjs] == 0} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "createdCount" 0 \
            "replacedCount" 0 \
            "failedCount" 0 \
            "items" "\[\]" \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No objects selected. Select pins, wires, ports, off-page connectors, or parts first."] \
        ]]
    }

    # Collect unique sources from selected objects
    set netSourceMap [dict create]
    set expandedPartPinCount 0
    set expandedPartCount 0
    set skippedConnectedPinCount 0
    set skippedUnnamedPinCount 0
    foreach selectedObj $selectedObjs {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {[::BoomFlowCapture::isNullLike $baseObj]} {
            continue
        }

        set sourceKind "object"
        set netName ""
        if {$expandPartPins && [::BoomFlowCapture::isPartInstanceLikeObject $baseObj]} {
            set expandStats [::BoomFlowCapture::collectUnconnectedPinNetSourcesFromPart netSourceMap $baseObj]
            incr expandedPartCount
            incr expandedPartPinCount [dict get $expandStats addedCount]
            incr skippedConnectedPinCount [dict get $expandStats skippedConnectedCount]
            incr skippedUnnamedPinCount [dict get $expandStats skippedUnnamedCount]
            continue
        } elseif {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            set sourceKind "offpage"
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
            if {$netName ne ""} {
                set offKey "offpage:[string trim "$baseObj"]"
                ::BoomFlowCapture::registerNetSourceWithMeta netSourceMap $baseObj $netName "offpage" [dict create existingOffpage $baseObj] $offKey
            }
            continue
        } elseif {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
            set sourceKind "wire"
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetNetName]]
            }
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetName]]
            }
            if {$mode eq "wire-net" && [::BoomFlowCapture::isLikelyOffpageSymbolLocalWire $baseObj]} {
                set matchingOffpage [::BoomFlowCapture::findPageOffpageByNetName $activePageObj $netName]
                if {![::BoomFlowCapture::isNullLike $matchingOffpage]} {
                    set baseObj $matchingOffpage
                    set sourceKind "offpage"
                    ::BoomFlowCapture::log "wire-net: selected wire matched off-page source for net=$netName"
                }
            }
        } elseif {[::BoomFlowCapture::isPinLikeObject $baseObj]} {
            set pinStats [::BoomFlowCapture::registerPinNetSource netSourceMap $baseObj [dict create selectedPin 1] [expr {$mode eq "wire-net"}]]
            incr skippedConnectedPinCount [dict get $pinStats skippedConnectedCount]
            incr skippedUnnamedPinCount [dict get $pinStats skippedUnnamedCount]
            continue
        } elseif {[::BoomFlowCapture::isPortLikeObject $baseObj]} {
            set sourceKind "port"
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
        }

        if {$netName eq ""} {
            set dbgClass [::BoomFlowCapture::getDboClassName $baseObj]
            ::BoomFlowCapture::log "createOffpage: skipped object with empty net name (kind=$sourceKind, class=$dbgClass)"
            continue
        }
        ::BoomFlowCapture::registerNetSource netSourceMap $baseObj $netName $sourceKind
    }

    if {[dict size $netSourceMap] == 0} {
        if {$mode eq "wire-net" && ($expandedPartCount > 0 || $skippedConnectedPinCount > 0)} {
            return [::BoomFlowCapture::jsonObject [list \
                "placedCount" 0 \
                "createdCount" 0 \
                "replacedCount" 0 \
                "failedCount" 0 \
                "items" "\[\]" \
                "failures" "\[\]" \
                "message" [::BoomFlowCapture::jsonString "No unconnected named pins were found. Connected pins are skipped in Wire + Net Alias mode."] \
            ]]
        }
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "createdCount" 0 \
            "replacedCount" 0 \
            "failedCount" 0 \
            "items" "\[\]" \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No named nets found in selection."] \
        ]]
    }

    # Map direction to connector side
    switch -- $direction {
        "output" { set connectorSide "right" }
        "bidirectional" { set connectorSide "right" }
        default { set connectorSide "left" }
    }

    set createdCount 0
    set replacedCount 0
    set failedCount 0
    set itemJsonList {}
    set failureJsonList {}
    set sortedSourceEntries [::BoomFlowCapture::getSortedSourceEntries $netSourceMap]

    if {$mode eq "wire-net"} {
        if {[::BoomFlowCapture::isMetricPage $activePageObj]} {
            return [::BoomFlowCapture::jsonObject [list \
                "placedCount" 0 \
                "createdCount" 0 \
                "replacedCount" 0 \
                "failedCount" 0 \
                "items" "\[\]" \
                "failures" "\[\]" \
                "message" [::BoomFlowCapture::jsonString "Wire + Net Alias mode is disabled on metric pages because PlaceWire/PlaceNetAlias use inch coordinates."] \
            ]]
        }

        set batchNetNames [::BoomFlowCapture::collectNetNamesFromSourceEntries $sortedSourceEntries]
        set batchWireLengthDoc [::BoomFlowCapture::computeWireNetHorizontalLengthDoc $batchNetNames $wireLengthDoc]
        ::BoomFlowCapture::log "wire-net: batch horizontal length=$batchWireLengthDoc (override=$wireLengthDoc) nets=[llength $batchNetNames]"
        foreach sourceEntry $sortedSourceEntries {
            lassign $sourceEntry sourceKey sourceInfo
            set entryNet [::BoomFlowCapture::getSourceInfoNetName $sourceKey $sourceInfo]
            set placeStats [::BoomFlowCapture::placeWireNetSourceEntry $activePageObj $sourceEntry $connectorSide $batchWireLengthDoc]
            set okCount [dict get $placeStats placedCount]
            set errCount [dict get $placeStats failedCount]
            incr createdCount $okCount
            incr failedCount $errCount
            if {$okCount > 0} {
                lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $entryNet] \
                    "action" "\"placed\"" \
                    "direction" "\"\"" \
                    "symbolName" "\"WIRE+NET\"" \
                    "error" "\"\"" \
                ]]
            }
            if {[dict get $placeStats failureJson] ne ""} {
                lappend failureJsonList [dict get $placeStats failureJson]
                lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $entryNet] \
                    "action" "\"failed\"" \
                    "direction" "\"\"" \
                    "symbolName" "\"WIRE+NET\"" \
                    "error" [::BoomFlowCapture::jsonString "PlaceWire/PlaceNetAlias failed"] \
                ]]
            }
        }
    } else {
        # Offpage connector mode (with seamless in-place replacement!)
        variable offpageLibPath
        if {$offpageLibPath eq ""} {
            ::BoomFlowCapture::resolveOffpageLibrary
        }
        set libraryPath $offpageLibPath
        ::BoomFlowCapture::log "createOffpage: using library = $libraryPath"

        # Pre-resolve all placement plans BEFORE mutating the page so deletions never invalidate coords
        set placementPlans {}
        set handledExistingMap [dict create]
        foreach sourceEntry $sortedSourceEntries {
            lassign $sourceEntry sourceKey sourceInfo
            set netName [::BoomFlowCapture::getSourceInfoNetName $sourceKey $sourceInfo]
            set sourceObject [dict get $sourceInfo object]
            set sourceKind [dict get $sourceInfo sourceKind]

            set existingOffpage ""
            set targetPointDoc ""
            set pinDirection ""
            set forcedRotation ""

            if {$sourceKind eq "offpage"} {
                set existingOffpage $sourceObject
                set targetPointDoc [::BoomFlowCapture::getOffpagePlacementPointDoc $sourceObject $connectorSide]
                lassign [::BoomFlowCapture::getExistingOffpageOrientation $sourceObject $connectorSide] pinDirection forcedRotation
            } elseif {$sourceKind eq "wire"} {
                set wireHit [::BoomFlowCapture::findExistingOffpageAtWire $activePageObj $sourceObject $netName]
                if {$wireHit ne ""} {
                    set existingOffpage [dict get $wireHit offpageObj]
                    set targetPointDoc [dict get $wireHit point]
                    set pinDirection [dict get $wireHit directionName]
                    if {$pinDirection eq ""} {
                        lassign [::BoomFlowCapture::getExistingOffpageOrientation $existingOffpage $connectorSide] pinDirection forcedRotation
                    }
                } else {
                    set pinDirection [::BoomFlowCapture::getSourcePlacementDirectionDoc $activePageObj $sourceObject $connectorSide]
                    set targetPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide $activePageObj]
                }
            } else {
                set pinDirection [::BoomFlowCapture::getSourcePlacementDirectionDoc $activePageObj $sourceObject $connectorSide]
                set targetPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide $activePageObj]
                if {$targetPointDoc ne ""} {
                    lassign $targetPointDoc tx ty
                    set existingOffpage [::BoomFlowCapture::findExistingOffpageNearPoint $activePageObj $tx $ty $netName 8.0]
                }
            }

            if {![::BoomFlowCapture::isNullLike $existingOffpage]} {
                set existingKey [string trim "$existingOffpage"]
                if {[dict exists $handledExistingMap $existingKey]} {
                    # Already queued for replacement (e.g., user box-selected wire + its existing off-page together)
                    continue
                }
                dict set handledExistingMap $existingKey 1
            }

            set physicalSide [::BoomFlowCapture::connectorSideFromDirectionName $pinDirection $connectorSide]
            if {$forcedRotation ne ""} {
                set rotation $forcedRotation
                set symbolName [::BoomFlowCapture::chooseOffpageSymbolName $physicalSide $direction]
            } else {
                lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation $physicalSide $pinDirection $direction] symbolName rotation
            }

            if {$targetPointDoc ne ""} {
                lassign $targetPointDoc targetXDoc targetYDoc
                set targetX [format "%.4f" [::BoomFlowCapture::docToUser $activePageObj $targetXDoc]]
                set targetY [format "%.4f" [::BoomFlowCapture::docToUser $activePageObj $targetYDoc]]
                set hasTargetDoc 1
            } else {
                set placement [::BoomFlowCapture::computeOffpagePlacement $activePageObj $sourceObject $connectorSide]
                lassign $placement targetX targetY
                set targetXDoc 0.0
                set targetYDoc 0.0
                set hasTargetDoc 0
            }

            lappend placementPlans [dict create \
                netName $netName \
                existingOffpage $existingOffpage \
                targetX $targetX \
                targetY $targetY \
                hasTargetDoc $hasTargetDoc \
                targetXDoc $targetXDoc \
                targetYDoc $targetYDoc \
                symbolName $symbolName \
                rotation $rotation \
                pinDirection $pinDirection \
                physicalSide $physicalSide \
            ]
        }

        set newlyPlacedOffpages {}
        foreach plan $placementPlans {
            set netName [dict get $plan netName]
            set existingOffpage [dict get $plan existingOffpage]
            set targetX [dict get $plan targetX]
            set targetY [dict get $plan targetY]
            set hasTargetDoc [dict get $plan hasTargetDoc]
            set targetXDoc [dict get $plan targetXDoc]
            set targetYDoc [dict get $plan targetYDoc]
            set symbolName [dict get $plan symbolName]
            set rotation [dict get $plan rotation]
            set pinDirection [dict get $plan pinDirection]
            set physicalSide [dict get $plan physicalSide]

            set isReplacement 0
            if {![::BoomFlowCapture::isNullLike $existingOffpage]} {
                if {[::BoomFlowCapture::deleteOffpageConnectorSafe $activePageObj $existingOffpage]} {
                    set isReplacement 1
                } else {
                    ::BoomFlowCapture::log "createOffpage: failed to remove existing off-page for $netName"
                    incr failedCount
                    set errMsg "Failed to replace existing off-page connector."
                    lappend failureJsonList [::BoomFlowCapture::buildPlacementFailureJson $netName $errMsg]
                    lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                        "netName" [::BoomFlowCapture::jsonString $netName] \
                        "action" "\"failed\"" \
                        "direction" [::BoomFlowCapture::jsonString $direction] \
                        "symbolName" [::BoomFlowCapture::jsonString $symbolName] \
                        "error" [::BoomFlowCapture::jsonString $errMsg] \
                    ]]
                    continue
                }
            }

            ::BoomFlowCapture::log "createOffpage: [expr {$isReplacement ? "replacing" : "placing"}] $netName lib=$libraryPath sym=$symbolName physicalDir=$pinDirection rot=$rotation logicalSide=$connectorSide physicalSide=$physicalSide at ($targetX,$targetY)"

            if {[catch {
                ::BoomFlowCapture::placeOffpageConnector \
                    $activePageObj \
                    $targetX $targetY \
                    $libraryPath $symbolName \
                    $netName $physicalSide \
                    $hasTargetDoc $targetXDoc $targetYDoc \
                    $rotation $pinDirection $direction
            } placeResult] == 0} {
                ::BoomFlowCapture::log "createOffpage: SUCCESS $netName ([expr {$isReplacement ? "replaced" : "placed"}])"
                if {$isReplacement} {
                    incr replacedCount
                } else {
                    incr createdCount
                }
                variable lastPlacedOffpageObj
                if {![::BoomFlowCapture::isNullLike $lastPlacedOffpageObj]} {
                    lappend newlyPlacedOffpages $lastPlacedOffpageObj
                }
                lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $netName] \
                    "action" [::BoomFlowCapture::jsonString [expr {$isReplacement ? "replaced" : "placed"}]] \
                    "direction" [::BoomFlowCapture::jsonString $direction] \
                    "symbolName" [::BoomFlowCapture::jsonString $placeResult] \
                    "error" "\"\"" \
                ]]
            } else {
                ::BoomFlowCapture::log "createOffpage: FAILED $netName - $placeResult"
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::buildPlacementFailureJson $netName $placeResult]
                lappend itemJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $netName] \
                    "action" "\"failed\"" \
                    "direction" [::BoomFlowCapture::jsonString $direction] \
                    "symbolName" [::BoomFlowCapture::jsonString $symbolName] \
                    "error" [::BoomFlowCapture::jsonString $placeResult] \
                ]]
            }
        }

        # Re-select newly placed/replaced off-pages so user can immediately switch direction again!
        catch {DboTclHelper_sEvalPage $activePageObj}
        catch {Menu "View::Zoom::Redraw"}
        if {[llength $newlyPlacedOffpages] > 0} {
            ::BoomFlowCapture::selectObjectsByIds $newlyPlacedOffpages
        }
    }

    if {$mode eq "wire-net"} {
        catch {DboTclHelper_sEvalPage $activePageObj}
        catch {Menu "View::Zoom::Redraw"}
    }

    set placedCount [expr {$createdCount + $replacedCount}]
    set modeLabel [expr {$mode eq "wire-net" ? "wire+net" : "offpage"}]
    if {$mode ne "wire-net" && $replacedCount > 0} {
        set message [format "Off-page complete (%s): %d created, %d replaced." $direction $createdCount $replacedCount]
    } else {
        set message [format "Created %d %s connector(s) for direction '%s'." $placedCount $modeLabel $direction]
    }
    if {$expandedPartPinCount > 0} {
        set message [format "%s Expanded %d unconnected pin(s)." $message $expandedPartPinCount]
    }
    if {$mode eq "wire-net" && $skippedConnectedPinCount > 0} {
        set message [format "%s Skipped %d connected pin(s)." $message $skippedConnectedPinCount]
    }
    if {$mode eq "wire-net" && $skippedUnnamedPinCount > 0} {
        set message [format "%s Skipped %d unnamed pin(s)." $message $skippedUnnamedPinCount]
    }
    if {$failedCount > 0} {
        set message [format "%s %d failed." $message $failedCount]
    }

    return [::BoomFlowCapture::jsonObject [list \
        "placedCount" $placedCount \
        "createdCount" $createdCount \
        "replacedCount" $replacedCount \
        "failedCount" $failedCount \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}
