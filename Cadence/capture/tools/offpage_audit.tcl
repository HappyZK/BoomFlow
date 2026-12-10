# BoomFlow OrCAD Capture Tool Module: Off-Page Cross-Page Audit, Preview & Batch Apply
# Lazily loaded and auto hot-reloaded by capture_bridge.tcl.

namespace eval ::BoomFlowCapture {}

proc ::BoomFlowCapture::createOffpageSelectionKey {netName pageName} {
    return "[string trim "$pageName"]::[string trim "$netName"]"
}

proc ::BoomFlowCapture::parseSelectedOffpageItems {paramsJson} {
    set selectedKeyMap [dict create]

    set remaining $paramsJson
    while {[regexp {"netName"[ \t]*:[ \t]*"([^"]+)"} $remaining matchStr netName]} {
        set matchPos [string first $matchStr $remaining]
        set afterMatch [string range $remaining [expr {$matchPos + [string length $matchStr]}] end]
        set chunk [string range $afterMatch 0 300]
        if {[regexp {"pageName"[ \t]*:[ \t]*"([^"]+)"} $chunk _ pageName]} {
            dict set selectedKeyMap [::BoomFlowCapture::createOffpageSelectionKey $netName $pageName] 1
        }
        set remaining [string range $remaining [expr {$matchPos + 1}] end]
    }

    set remaining $paramsJson
    while {[regexp {"pageName"[ \t]*:[ \t]*"([^"]+)"} $remaining matchStr pageName]} {
        set matchPos [string first $matchStr $remaining]
        set afterMatch [string range $remaining [expr {$matchPos + [string length $matchStr]}] end]
        set chunk [string range $afterMatch 0 300]
        if {[regexp {"netName"[ \t]*:[ \t]*"([^"]+)"} $chunk _ netName]} {
            dict set selectedKeyMap [::BoomFlowCapture::createOffpageSelectionKey $netName $pageName] 1
        }
        set remaining [string range $remaining [expr {$matchPos + 1}] end]
    }

    return $selectedKeyMap
}

proc ::BoomFlowCapture::appendUniqueValue {varName value} {
    upvar 1 $varName values
    set normalized [string trim "$value"]
    if {$normalized eq ""} {
        return
    }
    if {[lsearch -exact $values $normalized] < 0} {
        lappend values $normalized
    }
}

proc ::BoomFlowCapture::collectPageNetSources {pageObj} {
    set sourceMap [dict create]
    foreach wireObj [::BoomFlowCapture::collectPageWires $pageObj] {
        set netName [::BoomFlowCapture::getObjectNetName $wireObj]
        if {$netName eq ""} {
            continue
        }
        ::BoomFlowCapture::registerNetSource sourceMap $wireObj $netName "wire"
    }
    foreach portObj [::BoomFlowCapture::collectPagePorts $pageObj] {
        set netName [::BoomFlowCapture::getObjectNetName $portObj]
        if {$netName eq ""} {
            continue
        }
        ::BoomFlowCapture::registerNetSource sourceMap $portObj $netName "port"
    }
    return $sourceMap
}

proc ::BoomFlowCapture::collectSelectedNetSources {} {
    set sourceMap [dict create]
    foreach selectedObj [::BoomFlowCapture::getSelectedObjectsList] {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        set sourceKind [::BoomFlowCapture::getSourceKindForObject $baseObj]
        if {[lsearch -exact {wire port} $sourceKind] < 0} {
            continue
        }
        set netName [::BoomFlowCapture::getObjectNetName $baseObj]
        if {$netName eq ""} {
            continue
        }
        ::BoomFlowCapture::registerNetSource sourceMap $baseObj $netName $sourceKind
    }
    return $sourceMap
}

proc ::BoomFlowCapture::collectPageExistingOffpageCounts {pageObj} {
    set offpageCountMap [dict create]
    foreach offpageObj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        set netName [::BoomFlowCapture::getObjectNetName $offpageObj]
        if {$netName eq ""} {
            continue
        }
        if {[dict exists $offpageCountMap $netName]} {
            dict set offpageCountMap $netName [expr {[dict get $offpageCountMap $netName] + 1}]
        } else {
            dict set offpageCountMap $netName 1
        }
    }
    return $offpageCountMap
}

proc ::BoomFlowCapture::collectPageReferenceNetNames {pageObj} {
    set netNames {}
    set sourceMap [::BoomFlowCapture::collectPageNetSources $pageObj]
    dict for {netName sourceInfo} $sourceMap {
        ::BoomFlowCapture::appendUniqueValue netNames $netName
    }
    foreach offpageObj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        set netName [::BoomFlowCapture::getObjectNetName $offpageObj]
        if {$netName eq ""} {
            continue
        }
        ::BoomFlowCapture::appendUniqueValue netNames $netName
    }
    return $netNames
}

proc ::BoomFlowCapture::registerPageInfo {varName pageObj pageName} {
    upvar 1 $varName pageInfoMap
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return
    }
    set pageKey [string trim "$pageObj"]
    if {$pageKey eq "" || [dict exists $pageInfoMap $pageKey]} {
        return
    }
    dict set pageInfoMap $pageKey [dict create \
        object $pageObj \
        pageName [string trim "$pageName"] \
    ]
}

proc ::BoomFlowCapture::collectDesignPageInfoMap {designObj status} {
    set pageInfoMap [dict create]

    set designPageObjs [::BoomFlowCapture::collectIteratorItemsAll \
        $designObj \
        $status \
        {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter} \
        {NextPage NextSheet NextView Next} \
        "offpage-design-pages" \
    ]
    foreach pageObj $designPageObjs {
        set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
        if {$pageName eq ""} {
            set pageName "Unknown Page"
        }
        ::BoomFlowCapture::registerPageInfo pageInfoMap $pageObj $pageName
    }

    set schematicObjs [::BoomFlowCapture::collectDesignSchematicObjects $designObj $status "offpage-schematics"]
    set schematicObjs [::BoomFlowCapture::filterSchematicsToRoot $designObj $schematicObjs $status "offpage"]
    if {[llength $schematicObjs] == 0} {
        foreach method {GetRootSchematic GetSchematic} {
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $designObj $method $status] rc schematicObj
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $schematicObj]} {
                lappend schematicObjs $schematicObj
                break
            }
        }
    }

    foreach schematicObj $schematicObjs {
        set schematicName [::BoomFlowCapture::tryGetObjectName $schematicObj]
        if {$schematicName eq ""} {
            set schematicName "Schematic"
        }

        set childPageObjs [::BoomFlowCapture::collectSchematicPageObjects $schematicObj $status "offpage-schematic-pages"]
        if {[llength $childPageObjs] == 0} {
            ::BoomFlowCapture::registerPageInfo pageInfoMap $schematicObj $schematicName
            continue
        }

        foreach pageObj $childPageObjs {
            set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
            if {$pageName eq ""} {
                set pageName $schematicName
            }
            ::BoomFlowCapture::registerPageInfo pageInfoMap $pageObj [::BoomFlowCapture::composeSchematicPageName $schematicName $pageName]
        }
    }

    return $pageInfoMap
}

proc ::BoomFlowCapture::getPageNameFromInfoMap {pageInfoMap pageObj {defaultName ""}} {
    set pageKey [string trim "$pageObj"]
    if {$pageKey ne "" && [dict exists $pageInfoMap $pageKey]} {
        return [dict get $pageInfoMap $pageKey pageName]
    }
    set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
    if {$pageName ne ""} {
        return $pageName
    }
    return $defaultName
}

proc ::BoomFlowCapture::buildDesignNetPageMap {pageInfoMap} {
    set netPageMap [dict create]
    dict for {pageKey pageInfo} $pageInfoMap {
        set pageObj [dict get $pageInfo object]
        set pageName [dict get $pageInfo pageName]
        foreach netName [::BoomFlowCapture::collectPageReferenceNetNames $pageObj] {
            if {![dict exists $netPageMap $netName]} {
                dict set netPageMap $netName {}
            }
            set pageNames [dict get $netPageMap $netName]
            if {[lsearch -exact $pageNames $pageName] < 0} {
                lappend pageNames $pageName
                dict set netPageMap $netName $pageNames
            }
        }
    }
    return $netPageMap
}

proc ::BoomFlowCapture::filterReferencePages {pageNames activePageName} {
    set filteredPages {}
    foreach pageName $pageNames {
        if {[string equal -nocase $pageName $activePageName]} {
            continue
        }
        ::BoomFlowCapture::appendUniqueValue filteredPages $pageName
    }
    return $filteredPages
}

proc ::BoomFlowCapture::prepareOffpagePreviewData {paramsJson} {
    set mode [string tolower [::BoomFlowCapture::jsonGetString $paramsJson mode "batch"]]
    set scope [string tolower [::BoomFlowCapture::jsonGetString $paramsJson scope "selection"]]
    set connectorSide [string tolower [::BoomFlowCapture::jsonGetString $paramsJson connectorSide "right"]]
    set direction [string tolower [::BoomFlowCapture::jsonGetString $paramsJson direction ""]]

    if {$mode ne "smart"} {
        set mode "batch"
    }
    if {$mode eq "batch"} {
        set scope "selection"
    } elseif {$scope ne "page"} {
        set scope "selection"
    }
    if {$connectorSide ne "left"} {
        set connectorSide "right"
    }

    if {![info exists ::DboSession_s_pDboSession] || [::BoomFlowCapture::isNullLike $::DboSession_s_pDboSession]} {
        error "DboSession_s_pDboSession is unavailable."
    }

    set sessionObj $::DboSession_s_pDboSession
    if {[llength [info commands DboSession]] > 0} {
        catch {DboSession -this $sessionObj}
    }

    set status [::BoomFlowCapture::newDboState]
    set designObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
    if {[::BoomFlowCapture::isNullLike $designObj]} {
        error "Unable to resolve active design object."
    }

    set activePageObj [::BoomFlowCapture::getActivePageObject]
    if {[::BoomFlowCapture::isNullLike $activePageObj]} {
        error "Unable to resolve the active schematic page."
    }

    set designName [::BoomFlowCapture::tryGetObjectName $designObj]
    if {$designName eq ""} {
        set designName "Capture"
    }

    set pageInfoMap [::BoomFlowCapture::collectDesignPageInfoMap $designObj $status]
    set activePageName [::BoomFlowCapture::getPageNameFromInfoMap $pageInfoMap $activePageObj "Active Page"]
    set netPageMap [::BoomFlowCapture::buildDesignNetPageMap $pageInfoMap]
    set currentOffpageCounts [::BoomFlowCapture::collectPageExistingOffpageCounts $activePageObj]
    set libraryPath [::BoomFlowCapture::resolveOffpageLibrary]

    if {$mode eq "smart" && $scope eq "page"} {
        set sourceMap [::BoomFlowCapture::collectPageNetSources $activePageObj]
    } else {
        set sourceMap [::BoomFlowCapture::collectSelectedNetSources]
    }

    set totalCandidates [dict size $sourceMap]
    set skippedCount 0
    set candidateItems {}

    set requiresReferenceMatch [expr {$mode eq "smart"}]
    dict for {netName sourceInfo} $sourceMap {
        set existingOffpageCount 0
        if {[dict exists $currentOffpageCounts $netName]} {
            set existingOffpageCount [dict get $currentOffpageCounts $netName]
        }

        set referencePages {}
        if {[dict exists $netPageMap $netName]} {
            set referencePages [::BoomFlowCapture::filterReferencePages [dict get $netPageMap $netName] $activePageName]
        }

        if {$existingOffpageCount > 0} {
            incr skippedCount
            continue
        }

        if {$requiresReferenceMatch && [llength $referencePages] == 0} {
            incr skippedCount
            continue
        }

        set sourceObject [dict get $sourceInfo object]
        set targetPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide $activePageObj]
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
        set physicalDirection [::BoomFlowCapture::getSourcePlacementDirectionDoc $activePageObj $sourceObject $connectorSide]
        set physicalSide [::BoomFlowCapture::connectorSideFromDirectionName $physicalDirection $connectorSide]
        lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation $physicalSide $physicalDirection $direction] symbolName rotation
        lappend candidateItems [dict create \
            pageObj $activePageObj \
            netName $netName \
            pageName $activePageName \
            sourceObject $sourceObject \
            sourceKind [dict get $sourceInfo sourceKind] \
            objectCount [dict get $sourceInfo objectCount] \
            existingOffpageCount $existingOffpageCount \
            matchingPageCount [llength $referencePages] \
            referencePages $referencePages \
            targetX $targetX \
            targetY $targetY \
            hasTargetDoc $hasTargetDoc \
            targetXDoc $targetXDoc \
            targetYDoc $targetYDoc \
            connectorSide $connectorSide \
            physicalSide $physicalSide \
            physicalDirection $physicalDirection \
            rotation $rotation \
            symbolName $symbolName \
        ]
    }

    if {$totalCandidates == 0} {
        if {$mode eq "batch"} {
            set message "No supported objects selected. Select named wires or ports first."
        } elseif {$scope eq "page"} {
            set message "No named wires or ports were found on the active page."
        } else {
            set message "No supported objects selected. Select named wires or ports first."
        }
    } elseif {[llength $candidateItems] > 0} {
        set message [format "Preview ready: %d off-page connector(s) can be placed on %s." [llength $candidateItems] $activePageName]
    } else {
        set message "No off-page connectors need to be created for the current scope."
    }

    return [dict create \
        designName $designName \
        activePageName $activePageName \
        mode $mode \
        scope $scope \
        totalCandidates $totalCandidates \
        totalPlacements [llength $candidateItems] \
        skippedCount $skippedCount \
        items $candidateItems \
        message $message \
        libraryPath $libraryPath \
    ]
}

proc ::BoomFlowCapture::buildOffpageItemJson {itemData} {
    set referencePageJsonList {}
    foreach pageName [dict get $itemData referencePages] {
        lappend referencePageJsonList [::BoomFlowCapture::jsonString $pageName]
    }

    return [::BoomFlowCapture::jsonObject [list \
        "netName" [::BoomFlowCapture::jsonString [dict get $itemData netName]] \
        "pageName" [::BoomFlowCapture::jsonString [dict get $itemData pageName]] \
        "sourceKind" [::BoomFlowCapture::jsonString [dict get $itemData sourceKind]] \
        "objectCount" [dict get $itemData objectCount] \
        "existingOffpageCount" [dict get $itemData existingOffpageCount] \
        "matchingPageCount" [dict get $itemData matchingPageCount] \
        "referencePages" [::BoomFlowCapture::jsonArray $referencePageJsonList] \
        "targetX" [dict get $itemData targetX] \
        "targetY" [dict get $itemData targetY] \
        "connectorSide" [::BoomFlowCapture::jsonString [dict get $itemData connectorSide]] \
        "symbolName" [::BoomFlowCapture::jsonString [dict get $itemData symbolName]] \
    ]]
}

proc ::BoomFlowCapture::buildOffpagePreviewJson {previewData} {
    set itemJsonList {}
    foreach itemData [dict get $previewData items] {
        lappend itemJsonList [::BoomFlowCapture::buildOffpageItemJson $itemData]
    }

    return [::BoomFlowCapture::jsonObject [list \
        "designName" [::BoomFlowCapture::jsonString [dict get $previewData designName]] \
        "activePageName" [::BoomFlowCapture::jsonString [dict get $previewData activePageName]] \
        "mode" [::BoomFlowCapture::jsonString [dict get $previewData mode]] \
        "scope" [::BoomFlowCapture::jsonString [dict get $previewData scope]] \
        "totalCandidates" [dict get $previewData totalCandidates] \
        "totalPlacements" [dict get $previewData totalPlacements] \
        "skippedCount" [dict get $previewData skippedCount] \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "message" [::BoomFlowCapture::jsonString [dict get $previewData message]] \
        "libraryPath" [::BoomFlowCapture::jsonString [dict get $previewData libraryPath]] \
    ]]
}

proc ::BoomFlowCapture::previewOffpageConnectors {paramsJson} {
    return [::BoomFlowCapture::buildOffpagePreviewJson [::BoomFlowCapture::prepareOffpagePreviewData $paramsJson]]
}

proc ::BoomFlowCapture::applyOffpageConnectors {paramsJson} {
    variable offpageLibPath
    if {$offpageLibPath eq ""} {
        ::BoomFlowCapture::resolveOffpageLibrary
    }
    set direction [::BoomFlowCapture::jsonGetString $paramsJson direction [::BoomFlowCapture::jsonGetString $paramsJson connectorSide "right"]]
    set previewData [::BoomFlowCapture::prepareOffpagePreviewData $paramsJson]
    set candidateItems [dict get $previewData items]
    set selectionProvided [::BoomFlowCapture::jsonHasKey $paramsJson selectedItems]
    set selectedKeyMap [::BoomFlowCapture::parseSelectedOffpageItems $paramsJson]
    if {$selectionProvided} {
        set filteredItems {}
        foreach itemData $candidateItems {
            set itemKey [::BoomFlowCapture::createOffpageSelectionKey [dict get $itemData netName] [dict get $itemData pageName]]
            if {[dict exists $selectedKeyMap $itemKey]} {
                lappend filteredItems $itemData
            }
        }
        set candidateItems $filteredItems
    }
    set placedCount 0
    set failedCount 0
    set failureJsonList {}

    if {[llength $candidateItems] == 0} {
        set message "No selected off-page items are ready to apply."
        if {!$selectionProvided} {
            set message [dict get $previewData message]
        }
        return [::BoomFlowCapture::jsonObject [list \
            "designName" [::BoomFlowCapture::jsonString [dict get $previewData designName]] \
            "activePageName" [::BoomFlowCapture::jsonString [dict get $previewData activePageName]] \
            "mode" [::BoomFlowCapture::jsonString [dict get $previewData mode]] \
            "scope" [::BoomFlowCapture::jsonString [dict get $previewData scope]] \
            "placedCount" 0 \
            "skippedCount" [dict get $previewData skippedCount] \
            "failedCount" 0 \
            "failures" "\[\]" \
            "items" "\[\]" \
            "message" [::BoomFlowCapture::jsonString $message] \
            "libraryPath" [::BoomFlowCapture::jsonString [dict get $previewData libraryPath]] \
        ]]
    }

    foreach itemData $candidateItems {
        set pageObj [dict get $itemData pageObj]
        set netName [dict get $itemData netName]
        set pageName [dict get $itemData pageName]
        set targetX [dict get $itemData targetX]
        set targetY [dict get $itemData targetY]
        set hasTargetDoc [dict get $itemData hasTargetDoc]
        set targetXDoc [dict get $itemData targetXDoc]
        set targetYDoc [dict get $itemData targetYDoc]
        set connectorSide [dict get $itemData connectorSide]
        set physicalSide $connectorSide
        if {[dict exists $itemData physicalSide]} {
            set physicalSide [dict get $itemData physicalSide]
        }
        set pinDirection $physicalSide
        if {[dict exists $itemData physicalDirection]} {
            set pinDirection [dict get $itemData physicalDirection]
        }
        set symbolName [dict get $itemData symbolName]
        set rotation 0
        if {[dict exists $itemData rotation]} {
            set rotation [dict get $itemData rotation]
        } else {
            lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation $physicalSide $pinDirection $direction] symbolName rotation
        }

        if {[catch {
            ::BoomFlowCapture::placeOffpageConnector \
                $pageObj \
                $targetX \
                $targetY \
                $offpageLibPath \
                $symbolName \
                $netName \
                $physicalSide \
                $hasTargetDoc \
                $targetXDoc \
                $targetYDoc \
                $rotation \
                $pinDirection \
                $direction
        } errorMessage] == 0} {
            incr placedCount
        } else {
            incr failedCount
            lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                "netName" [::BoomFlowCapture::jsonString $netName] \
                "pageName" [::BoomFlowCapture::jsonString $pageName] \
                "error" [::BoomFlowCapture::jsonString $errorMessage] \
            ]]
            ::BoomFlowCapture::log "applyOffpage: FAILED $netName on $pageName"
        }
    }

    if {$placedCount > 0 && [llength $candidateItems] > 0} {
        set activePageObj [dict get [lindex $candidateItems 0] pageObj]
        catch {DboTclHelper_sEvalPage $activePageObj}
        catch {Menu "View::Zoom::Redraw"}
    }

    if {$placedCount > 0} {
        set message [format "Placed %d off-page connector(s)%s." \
            $placedCount \
            [expr {$failedCount > 0 ? [format ", %d failed" $failedCount] : ""}] \
        ]
    } else {
        set message [dict get $previewData message]
        if {$failedCount > 0} {
            set message [format "No off-page connectors were placed. %d placement(s) failed." $failedCount]
        }
    }

    set itemJsonList {}
    foreach itemData $candidateItems {
        lappend itemJsonList [::BoomFlowCapture::buildOffpageItemJson $itemData]
    }

    return [::BoomFlowCapture::jsonObject [list \
        "designName" [::BoomFlowCapture::jsonString [dict get $previewData designName]] \
        "activePageName" [::BoomFlowCapture::jsonString [dict get $previewData activePageName]] \
        "mode" [::BoomFlowCapture::jsonString [dict get $previewData mode]] \
        "scope" [::BoomFlowCapture::jsonString [dict get $previewData scope]] \
        "placedCount" $placedCount \
        "skippedCount" [dict get $previewData skippedCount] \
        "failedCount" $failedCount \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
        "libraryPath" [::BoomFlowCapture::jsonString [dict get $previewData libraryPath]] \
    ]]
}
