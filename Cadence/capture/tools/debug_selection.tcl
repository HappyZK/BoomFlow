# BoomFlow OrCAD Capture Tool Module: Selection Diagnostics
# Lazily loaded and auto hot-reloaded by capture_bridge.tcl.

namespace eval ::BoomFlowCapture {}

proc ::BoomFlowCapture::debugWireEndpointHitsDoc {pageObj wireObj pointX pointY} {
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return ""
    }

    set hits {}
    set status [::BoomFlowCapture::newDboState]
    set idx 0
    foreach partObj [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status] {
        set bounds [::BoomFlowCapture::getObjectBoundsDoc $partObj]
        if {[::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 20.0]} {
            lappend hits "part#$idx:[::BoomFlowCapture::getDboClassName $partObj]:bounds=$bounds:name=[::BoomFlowCapture::tryGetObjectName $partObj]"
        }
        incr idx
    }

    set idx 0
    foreach portObj [::BoomFlowCapture::collectPagePorts $pageObj] {
        set bounds [::BoomFlowCapture::getObjectBoundsDoc $portObj]
        if {[::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 20.0]} {
            lappend hits "port#$idx:[::BoomFlowCapture::getDboClassName $portObj]:bounds=$bounds:name=[::BoomFlowCapture::getObjectNetName $portObj]"
        }
        incr idx
    }

    set idx 0
    foreach offpageObj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        set bounds [::BoomFlowCapture::getObjectBoundsDoc $offpageObj]
        if {[::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 20.0]} {
            lappend hits "offpage#$idx:[::BoomFlowCapture::getDboClassName $offpageObj]:bounds=$bounds:name=[::BoomFlowCapture::getObjectNetName $offpageObj]"
        }
        incr idx
    }

    set wireKey [string trim "$wireObj"]
    set selectedEndpoints [::BoomFlowCapture::getWireEndpointsDoc $wireObj]
    set idx 0
    foreach otherWire [::BoomFlowCapture::collectPageWires $pageObj] {
        if {[string trim "$otherWire"] eq $wireKey} {
            incr idx
            continue
        }

        set endpoints [::BoomFlowCapture::getWireEndpointsDoc $otherWire]
        if {$endpoints eq ""} {
            incr idx
            continue
        }
        if {[::BoomFlowCapture::wireEndpointsSameDoc $selectedEndpoints $endpoints 3.0]} {
            incr idx
            continue
        }

        lassign $endpoints otherStartX otherStartY otherEndX otherEndY
        if {[::BoomFlowCapture::pointOnWireSegmentDoc $pointX $pointY $otherStartX $otherStartY $otherEndX $otherEndY 20.0]} {
            lappend hits "wire#$idx:[::BoomFlowCapture::getDboClassName $otherWire]:endpoints=$endpoints:name=[::BoomFlowCapture::getObjectNetName $otherWire]"
        }
        incr idx
    }

    return [join $hits "; "]
}

proc ::BoomFlowCapture::describeDisplayPropsForDebug {obj} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return ""
    }

    set chunks {}
    set status [::BoomFlowCapture::newDboState]
    foreach createMethod {NewDisplayPropsIter NewPropsIter} {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $obj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
                continue
            }

            set iterCount 0
            while {$iterCount < 30} {
                incr iterCount
                set displayPropObj ""
                set hasNext 0
                foreach nextMethod {NextProp NextDisplayProp Next} {
                    foreach nextArgs [list [list $status] [list]] {
                        lassign [::BoomFlowCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0} {
                            set displayPropObj $candidate
                            set hasNext 1
                            break
                        }
                    }
                    if {$hasNext} { break }
                }

                if {!$hasNext || [::BoomFlowCapture::isNullLike $displayPropObj]} {
                    break
                }

                set propName ""
                foreach nameMethod {GetName GetDisplayName GetId} {
                    set candidateName [::BoomFlowCapture::tryGetTextByMethod $displayPropObj $nameMethod]
                    if {$candidateName ne ""} {
                        set propName $candidateName
                        break
                    }
                }
                set propValue ""
                foreach valueMethod {GetStringValue GetEffectiveStringValue GetValue GetDisplayValue} {
                    set candidateValue [::BoomFlowCapture::tryGetTextByMethod $displayPropObj $valueMethod]
                    if {$candidateValue ne ""} {
                        set propValue $candidateValue
                        break
                    }
                }

                set points {}
                foreach pointMethod {GetLocation GetOffset GetOrigin GetPosition} {
                    set point [::BoomFlowCapture::tryGetPointDocByMethod $displayPropObj $pointMethod]
                    if {$point ne ""} {
                        lappend points "$pointMethod=$point"
                    }
                }

                set rotation ""
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $displayPropObj GetRotation $status] rotRc rotValue
                if {$rotRc == 0 && [string trim "$rotValue"] ne ""} {
                    set rotation "rot=$rotValue"
                }

                set propBounds [::BoomFlowCapture::getRawObjectBoundsDoc $displayPropObj]
                set boundsText ""
                if {$propBounds ne ""} {
                    set boundsText "bbox=$propBounds"
                }

                lappend chunks "prop#$iterCount name=$propName value=$propValue [join $points {, }] $rotation $boundsText"
            }

            catch {delete_DboDisplayPropsIter $iterObj}
            catch {delete_DboPropsIter $iterObj}
            catch {$iterObj -delete}
            if {[llength $chunks] > 0} {
                return [join $chunks "; "]
            }
        }
    }
    return ""
}

proc ::BoomFlowCapture::describeWireAliasesForDebug {wireObj} {
    if {[::BoomFlowCapture::isNullLike $wireObj]} {
        return ""
    }

    set chunks {}
    set index 0
    set status [::BoomFlowCapture::newDboState]
    foreach aliasObj [::BoomFlowCapture::collectWireAliases $wireObj] {
        incr index
        set aliasName [::BoomFlowCapture::tryGetTextByMethod $aliasObj GetName]
        set aliasClass [::BoomFlowCapture::getDboClassName $aliasObj]
        set aliasId ""
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $aliasObj GetId $status] idRc idValue
        if {$idRc == 0} {
            set aliasId $idValue
        }

        set points {}
        foreach pointMethod {GetLocation GetOrigin GetPosition GetHotSpot GetOffset GetOffsetHotSpot} {
            set point [::BoomFlowCapture::tryGetPointDocByMethod $aliasObj $pointMethod 1]
            if {$point ne ""} {
                lappend points "$pointMethod=$point"
            }
        }

        set rotation ""
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $aliasObj GetRotation $status] rotRc rotValue
        if {$rotRc == 0 && [string trim "$rotValue"] ne ""} {
            set rotation "rot=$rotValue"
        }

        set boundsText ""
        set bounds [::BoomFlowCapture::getRawObjectBoundsDoc $aliasObj]
        if {$bounds ne ""} {
            set boundsText "bbox=$bounds"
        }

        lappend chunks "alias#$index class=$aliasClass id=$aliasId name=$aliasName [join $points {, }] $rotation $boundsText"
    }
    return [join $chunks "; "]
}

proc ::BoomFlowCapture::debugSelectionJson {} {
    set selectedObjs [::BoomFlowCapture::getSelectedObjectsList]
    set items {}
    foreach selectedObj $selectedObjs {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        set className [::BoomFlowCapture::getDboClassName $baseObj]
        set rawClass [::BoomFlowCapture::getDboClassName $selectedObj]
        set kind [::BoomFlowCapture::getSourceKindForObject $baseObj]
        set isPin [::BoomFlowCapture::isPinLikeObject $baseObj]
        set isWire [::BoomFlowCapture::isWireLikeObject $baseObj]
        set isPort [::BoomFlowCapture::isPortLikeObject $baseObj]
        set netName [::BoomFlowCapture::getObjectNetName $baseObj]
        set activePageObj [::BoomFlowCapture::getActivePageObject]

        # Try all possible name methods
        set names {}
        foreach method {GetName GetNetName GetDisplayName GetReferenceName GetPinName
                        GetPartName GetLabel GetText GetProperty GetNumber} {
            set val [::BoomFlowCapture::tryGetTextByMethod $baseObj $method]
            if {$val ne ""} {
                lappend names "$method=$val"
            }
        }

        # Try coordinate methods
        set coordMethods {}
        set status2 [::BoomFlowCapture::newDboState]
        foreach cmethod {GetLocation GetOrigin GetPosition GetStartPoint GetEndPoint GetHotSpot GetOffset GetOffsetHotSpot GetOffsetStartPoint} {
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj $cmethod $status2] rc loc
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $loc]} {
                if {[catch {
                    set cx [DboTclHelper_sGetCPointX $loc]
                    set cy [DboTclHelper_sGetCPointY $loc]
                }] == 0} {
                    lappend coordMethods "$cmethod=($cx,$cy)"
                } else {
                    lappend coordMethods "$cmethod=ok(no-xy)"
                }
            }
        }

        # Try to get parent component coordinates (for pin-like objects)
        set parentCoords ""
        if {$isPin} {
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetOwner [::BoomFlowCapture::newDboState]] rcP ownerObj
            if {$rcP == 0 && ![::BoomFlowCapture::isNullLike $ownerObj]} {
                set parentClass [::BoomFlowCapture::getDboClassName $ownerObj]
                lappend names "parent.class=$parentClass"
                set parentBounds [::BoomFlowCapture::getObjectBoundsDoc $ownerObj]
                if {$parentBounds ne ""} {
                    lappend parentCoords "parent.bounds=$parentBounds"
                }
                foreach pmethod {GetOrigin GetLocation GetPosition GetHotSpot GetBoundingBox} {
                    set statusP [::BoomFlowCapture::newDboState]
                    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $ownerObj $pmethod $statusP] rcP2 pLoc
                    if {$rcP2 == 0 && ![::BoomFlowCapture::isNullLike $pLoc]} {
                        if {[catch {
                            set px [DboTclHelper_sGetCPointX $pLoc]
                            set py [DboTclHelper_sGetCPointY $pLoc]
                        }] == 0} {
                            lappend parentCoords "parent.$pmethod=($px,$py)"
                        }
                    }
                }
            }
        }

        # Try to get net via GetNet
        set status [::BoomFlowCapture::newDboState]
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetNet $status] rc netObj
        set netInfo ""
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $netObj]} {
            set netInfo "found"
            foreach method {GetName GetNetName GetDisplayName} {
                set val [::BoomFlowCapture::tryGetTextByMethod $netObj $method]
                if {$val ne ""} {
                    lappend names "net.$method=$val"
                }
            }
        }

        set wireDebug ""
        if {$isWire} {
            set endpoints [::BoomFlowCapture::getWireEndpointsDoc $baseObj]
            if {$endpoints ne ""} {
                lassign $endpoints startX startY endX endY
                set startScore [::BoomFlowCapture::wireEndpointConnectionScoreDoc $activePageObj $baseObj $startX $startY]
                set endScore [::BoomFlowCapture::wireEndpointConnectionScoreDoc $activePageObj $baseObj $endX $endY]
                set startHits [::BoomFlowCapture::debugWireEndpointHitsDoc $activePageObj $baseObj $startX $startY]
                set endHits [::BoomFlowCapture::debugWireEndpointHitsDoc $activePageObj $baseObj $endX $endY]
                set chosenLeft [::BoomFlowCapture::getWirePlacementPointDoc $baseObj "left" $activePageObj]
                set chosenRight [::BoomFlowCapture::getWirePlacementPointDoc $baseObj "right" $activePageObj]
                set aliasDebug [::BoomFlowCapture::describeWireAliasesForDebug $baseObj]
                set wireDebug "endpoints=$endpoints; startScore=$startScore; endScore=$endScore; leftChoice=$chosenLeft; rightChoice=$chosenRight; startHits={$startHits}; endHits={$endHits}; aliases={$aliasDebug}"
            }
        }

        set placementDebug ""
        if {$isPin || $isWire || [::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            set placementPoint [::BoomFlowCapture::getObjectPlacementPointDoc $baseObj "right" $activePageObj]
            set placementDirection [::BoomFlowCapture::getSourcePlacementDirectionDoc $activePageObj $baseObj "right"]
            lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation \
                [::BoomFlowCapture::connectorSideFromDirectionName $placementDirection "right"] \
                $placementDirection \
                "output" \
            ] debugSymbol debugRotation
            set placementDebug "point=$placementPoint; direction=$placementDirection; outputSymbol=$debugSymbol; outputRotation=$debugRotation"
        }

        set displayPropDebug ""
        if {$isPin || [::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            set displayPropDebug [::BoomFlowCapture::describeDisplayPropsForDebug $baseObj]
        }

        lappend items [::BoomFlowCapture::jsonObject [list \
            "rawClass" [::BoomFlowCapture::jsonString $rawClass] \
            "normalizedClass" [::BoomFlowCapture::jsonString $className] \
            "kind" [::BoomFlowCapture::jsonString $kind] \
            "isPin" [expr {$isPin ? "true" : "false"}] \
            "isWire" [expr {$isWire ? "true" : "false"}] \
            "isPort" [expr {$isPort ? "true" : "false"}] \
            "netName" [::BoomFlowCapture::jsonString $netName] \
            "netFound" [::BoomFlowCapture::jsonString $netInfo] \
            "names" [::BoomFlowCapture::jsonString [join $names ", "]] \
            "coords" [::BoomFlowCapture::jsonString [join $coordMethods ", "]] \
            "parentCoords" [::BoomFlowCapture::jsonString [join $parentCoords ", "]] \
            "wireDebug" [::BoomFlowCapture::jsonString $wireDebug] \
            "placementDebug" [::BoomFlowCapture::jsonString $placementDebug] \
            "displayPropDebug" [::BoomFlowCapture::jsonString $displayPropDebug] \
        ]]
    }
    return [::BoomFlowCapture::jsonObject [list \
        "count" [llength $selectedObjs] \
        "items" [::BoomFlowCapture::jsonArray $items] \
    ]]
}
