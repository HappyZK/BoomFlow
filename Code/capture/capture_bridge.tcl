# BoomSkill Capture Bridge (MVP)
# Usage in OrCAD Capture Command Window:
#   source ".../Code/capture/capture_bridge.tcl"
# This starts a TCP server (default 12346) and writes:
#   %TEMP%/boomskill_capture_bridge/bridge.ready

namespace eval ::BoomSkillCapture {
    variable bridgePort 12346
    variable bridgeServer ""
    variable started 0
}

proc ::BoomSkillCapture::log {message} {
    puts "BoomSkill Capture Bridge: $message"
}

proc ::BoomSkillCapture::jsonEscape {value} {
    set text [string map [list "\\" "\\\\" "\"" "\\\"" "\n" "\\n" "\r" "\\r" "\t" "\\t"] $value]
    return $text
}

proc ::BoomSkillCapture::getTempDir {} {
    if {[info exists ::env(TEMP)] && $::env(TEMP) ne ""} {
        return $::env(TEMP)
    }
    if {[info exists ::env(TMP)] && $::env(TMP) ne ""} {
        return $::env(TMP)
    }
    return "/tmp"
}

proc ::BoomSkillCapture::getBridgeDir {} {
    return [file join [::BoomSkillCapture::getTempDir] "boomskill_capture_bridge"]
}

proc ::BoomSkillCapture::getBridgeReadyPath {} {
    return [file join [::BoomSkillCapture::getBridgeDir] "bridge.ready"]
}

proc ::BoomSkillCapture::writeBridgeReady {port} {
    set dir [::BoomSkillCapture::getBridgeDir]
    file mkdir $dir
    set f [open [::BoomSkillCapture::getBridgeReadyPath] w]
    puts $f "ready tcp $port"
    close $f
}

proc ::BoomSkillCapture::removeBridgeReady {} {
    set readyPath [::BoomSkillCapture::getBridgeReadyPath]
    if {[file exists $readyPath]} {
        file delete -force $readyPath
    }
}

proc ::BoomSkillCapture::buildOkResponse {id resultJson} {
    return "{\"id\":\"[::BoomSkillCapture::jsonEscape $id]\",\"status\":\"OK\",\"result\":$resultJson}"
}

proc ::BoomSkillCapture::buildErrorResponse {id code message} {
    return "{\"id\":\"[::BoomSkillCapture::jsonEscape $id]\",\"error\":\"[::BoomSkillCapture::jsonEscape $code]\",\"message\":\"[::BoomSkillCapture::jsonEscape $message]\"}"
}

proc ::BoomSkillCapture::jsonString {value} {
    return "\"[::BoomSkillCapture::jsonEscape $value]\""
}

proc ::BoomSkillCapture::jsonArray {items} {
    return [format "\[%s\]" [join $items ","]]
}

proc ::BoomSkillCapture::jsonObject {pairs} {
    set chunks {}
    foreach {key valueJson} $pairs {
        lappend chunks "\"[::BoomSkillCapture::jsonEscape $key]\":$valueJson"
    }
    return [format "{%s}" [join $chunks ","]]
}

proc ::BoomSkillCapture::isNullLike {value} {
    set text [string trim [string tolower [string trim "$value"]]]
    if {$text eq ""} { return 1 }
    if {$text eq "null"} { return 1 }
    if {$text eq "nil"} { return 1 }
    if {$text eq "0x0"} { return 1 }
    if {$text eq "<null>"} { return 1 }
    return 0
}

proc ::BoomSkillCapture::newDboState {} {
    if {[llength [info commands DboState]] > 0} {
        if {[catch {set state [DboState]}] == 0} {
            return $state
        }
    }
    return ""
}

proc ::BoomSkillCapture::makeCString {text} {
    if {[llength [info commands DboTclHelper_sMakeCString]] > 0} {
        if {[catch {set ctext [DboTclHelper_sMakeCString $text]}] == 0} {
            return $ctext
        }
    }
    return $text
}

proc ::BoomSkillCapture::isDboHandleText {text} {
    set value [string trim "$text"]
    if {$value eq ""} {
        return 0
    }
    if {[regexp -nocase {^_?[0-9a-f]+_p_Dbo[A-Za-z0-9_]+$} $value]} {
        return 1
    }
    if {[regexp -nocase {^_?[0-9a-f]+_p_[A-Za-z0-9_]+$} $value]} {
        return 1
    }
    return 0
}

proc ::BoomSkillCapture::sanitizeTextValue {text} {
    set value [string trim "$text"]
    if {[::BoomSkillCapture::isDboHandleText $value]} {
        return ""
    }
    return $value
}

proc ::BoomSkillCapture::cstringToString {value} {
    if {[llength [info commands DboTclHelper_sGetConstCharPtr]] > 0} {
        if {[catch {set text [DboTclHelper_sGetConstCharPtr $value]}] == 0} {
            return [::BoomSkillCapture::sanitizeTextValue $text]
        }
    }
    return [::BoomSkillCapture::sanitizeTextValue $value]
}

proc ::BoomSkillCapture::invokeMethod {obj method argList} {
    if {[::BoomSkillCapture::isNullLike $obj]} {
        return [list 1 "OBJECT_NULL"]
    }
    set cmd [list $obj $method]
    foreach arg $argList {
        lappend cmd $arg
    }
    set rc [catch {uplevel #0 $cmd} value]
    return [list $rc $value]
}

proc ::BoomSkillCapture::invokeMethodWithOptionalStatus {obj method status} {
    foreach args [list [list $status] [list]] {
        lassign [::BoomSkillCapture::invokeMethod $obj $method $args] rc value
        if {$rc == 0} {
            return [list 0 $value]
        }
    }
    return [list 1 ""]
}

proc ::BoomSkillCapture::tryGetTextByMethod {obj method} {
    set status [::BoomSkillCapture::newDboState]

    set outCString [::BoomSkillCapture::makeCString ""]
    lassign [::BoomSkillCapture::invokeMethod $obj $method [list $outCString]] rc value
    if {$rc == 0} {
        set text [::BoomSkillCapture::cstringToString $outCString]
        if {$text eq ""} {
            set text [::BoomSkillCapture::cstringToString $value]
        }
        if {$text ne ""} {
            return $text
        }
    }

    set outCString [::BoomSkillCapture::makeCString ""]
    lassign [::BoomSkillCapture::invokeMethod $obj $method [list $outCString $status]] rc value
    if {$rc == 0} {
        set text [::BoomSkillCapture::cstringToString $outCString]
        if {$text eq ""} {
            set text [::BoomSkillCapture::cstringToString $value]
        }
        if {$text ne ""} {
            return $text
        }
    }

    lassign [::BoomSkillCapture::invokeMethod $obj $method [list $status]] rc value
    if {$rc == 0} {
        set text [::BoomSkillCapture::cstringToString $value]
        if {$text ne ""} {
            return $text
        }
    }

    lassign [::BoomSkillCapture::invokeMethod $obj $method [list]] rc value
    if {$rc == 0} {
        set text [::BoomSkillCapture::cstringToString $value]
        if {$text ne ""} {
            return $text
        }
    }

    return ""
}

proc ::BoomSkillCapture::tryGetObjectName {obj} {
    foreach method {GetPageName GetName GetDisplayName GetTitle GetPathName GetPath} {
        set nameText [::BoomSkillCapture::tryGetTextByMethod $obj $method]
        if {$nameText ne ""} {
            return $nameText
        }
    }
    return ""
}

proc ::BoomSkillCapture::tryGetPropertyValue {partObj propNames} {
    set status [::BoomSkillCapture::newDboState]
    foreach propName $propNames {
        set nameCString [::BoomSkillCapture::makeCString $propName]
        foreach method {GetEffectivePropStringValue GetPropStringValue GetProperty} {
            set valueCString [::BoomSkillCapture::makeCString ""]
            lassign [::BoomSkillCapture::invokeMethod $partObj $method [list $nameCString $valueCString]] rc _
            if {$rc == 0} {
                set propValue [::BoomSkillCapture::cstringToString $valueCString]
                if {$propValue ne ""} {
                    return $propValue
                }
            }

            set valueCString [::BoomSkillCapture::makeCString ""]
            lassign [::BoomSkillCapture::invokeMethod $partObj $method [list $nameCString $valueCString $status]] rc _
            if {$rc == 0} {
                set propValue [::BoomSkillCapture::cstringToString $valueCString]
                if {$propValue ne ""} {
                    return $propValue
                }
            }

            set valueCString [::BoomSkillCapture::makeCString ""]
            lassign [::BoomSkillCapture::invokeMethod $partObj $method [list $nameCString $status $valueCString]] rc _
            if {$rc == 0} {
                set propValue [::BoomSkillCapture::cstringToString $valueCString]
                if {$propValue ne ""} {
                    return $propValue
                }
            }
        }
    }
    return ""
}

proc ::BoomSkillCapture::normalizeRefdesToken {value} {
    set text [string trim "$value"]
    if {$text eq ""} {
        return ""
    }
    if {[regexp -nocase {\.normal$} $text]} {
        return ""
    }
    if {[regexp -nocase {([A-Za-z]{1,4}[0-9]{1,4}[A-Za-z]?)\b} $text _ token]} {
        return $token
    }
    return $text
}

proc ::BoomSkillCapture::looksLikeFullRefdes {value} {
    set text [string trim "$value"]
    if {$text eq ""} {
        return 0
    }
    if {[regexp -nocase {\.normal$} $text]} {
        return 0
    }
    return [expr {[regexp -nocase {^[A-Za-z]{1,4}[0-9]{1,4}[A-Za-z]?$} $text] ? 1 : 0}]
}

proc ::BoomSkillCapture::resolvePartRefdes {partObj} {
    set refdes [::BoomSkillCapture::tryGetPropertyValue $partObj {
        "Reference Designator"
        "Ref Des"
        REFDES
        RefDes
        Refdes
        "Part Reference"
        Designator
        "Instance Name"
        Name
        Reference
    }]
    set refdes [::BoomSkillCapture::normalizeRefdesToken $refdes]

    set methodRefdes ""
    foreach method {GetRefDes GetRefdes GetReferenceDesignator GetReference GetInstanceName GetName GetDisplayName} {
        set candidate [::BoomSkillCapture::normalizeRefdesToken [::BoomSkillCapture::tryGetTextByMethod $partObj $method]]
        if {$candidate eq ""} {
            continue
        }
        if {[::BoomSkillCapture::looksLikeFullRefdes $candidate]} {
            return $candidate
        }
        if {$methodRefdes eq ""} {
            set methodRefdes $candidate
        }
    }

    if {[::BoomSkillCapture::looksLikeFullRefdes $refdes]} {
        return $refdes
    }

    if {[::BoomSkillCapture::looksLikeFullRefdes $methodRefdes]} {
        return $methodRefdes
    }

    set objectName [::BoomSkillCapture::normalizeRefdesToken [::BoomSkillCapture::tryGetObjectName $partObj]]
    if {[::BoomSkillCapture::looksLikeFullRefdes $objectName]} {
        return $objectName
    }

    if {$refdes ne ""} {
        return $refdes
    }
    if {$methodRefdes ne ""} {
        return $methodRefdes
    }
    return $objectName
}

proc ::BoomSkillCapture::collectIteratorItems {parentObj status createMethodCandidates nextMethodCandidates} {
    set hasIterator 0
    foreach createMethod $createMethodCandidates {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomSkillCapture::invokeMethod $parentObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomSkillCapture::isNullLike $iterObj]} {
                continue
            }
            set hasIterator 1

            set items {}
            while {1} {
                set hasNext 0
                set nextObj ""
                foreach nextMethod $nextMethodCandidates {
                    foreach nextArgs [list [list $status] [list]] {
                        lassign [::BoomSkillCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0} {
                            set hasNext 1
                            set nextObj $candidate
                            break
                        }
                    }
                    if {$hasNext} { break }
                }

                if {!$hasNext || [::BoomSkillCapture::isNullLike $nextObj]} {
                    break
                }
                lappend items $nextObj
            }

            if {[llength $items] > 0} {
                return $items
            }
        }
    }
    if {$hasIterator} {
        return {}
    }
    return {}
}

proc ::BoomSkillCapture::getActiveDesignObject {sessionObj status} {
    foreach method {GetActiveDesign GetCurrentDesign GetDesign} {
        lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $sessionObj $method $status] rc designObj
        if {$rc == 0 && ![::BoomSkillCapture::isNullLike $designObj]} {
            return $designObj
        }
    }
    return ""
}

proc ::BoomSkillCapture::appendUniqueObject {varName obj} {
    upvar 1 $varName objList
    if {[::BoomSkillCapture::isNullLike $obj]} {
        return
    }
    set key [string trim "$obj"]
    if {$key eq ""} {
        return
    }
    if {[lsearch -exact $objList $key] < 0} {
        lappend objList $key
    }
}

proc ::BoomSkillCapture::appendPartsWithPage {listVarName pageMapVarName partObjs pageName} {
    upvar 1 $listVarName partList
    upvar 1 $pageMapVarName partPageMap
    foreach partObj $partObjs {
        if {[::BoomSkillCapture::isNullLike $partObj]} {
            continue
        }
        set key [string trim "$partObj"]
        if {$key eq ""} {
            continue
        }
        if {[lsearch -exact $partList $key] >= 0} {
            continue
        }
        lappend partList $key
        dict set partPageMap $key $pageName
    }
}

proc ::BoomSkillCapture::getPartObjectsFromContainer {containerObj status} {
    return [::BoomSkillCapture::collectIteratorItems \
        $containerObj \
        $status \
        {NewPartInstsIter NewPartInstIter NewPartInstancesIter NewPlacedInstsIter NewPlacedInstIter NewPlacedInstancesIter NewPartsIter NewObjectsIter NewObjInstsIter NewInstancesIter} \
        {NextPartInst NextPartInstance NextPlacedInst NextPart NextObject NextObjInst NextInstance Next} \
    ]
}

proc ::BoomSkillCapture::isLikelyPageName {name} {
    set text [string trim "$name"]
    if {$text eq ""} {
        return 0
    }
    if {[regexp -nocase {\.normal$} $text]} {
        return 0
    }
    if {[regexp -nocase {\.dsn$} $text]} {
        return 0
    }
    return 1
}

proc ::BoomSkillCapture::resolvePartPageName {partObj fallbackPageName} {
    set pageName [::BoomSkillCapture::tryGetPropertyValue $partObj {
        "Page Name"
        PageName
        "Schematic Page"
        "Sheet Name"
        Sheet
        Page
    }]
    if {$pageName ne ""} {
        return $pageName
    }

    set partName [::BoomSkillCapture::tryGetObjectName $partObj]
    set currentObj $partObj
    set seenObjIds {}
    for {set depth 0} {$depth < 8} {incr depth} {
        if {[::BoomSkillCapture::isNullLike $currentObj]} {
            break
        }
        set objId [string trim "$currentObj"]
        if {[lsearch -exact $seenObjIds $objId] >= 0} {
            break
        }
        lappend seenObjIds $objId

        set maybeName [::BoomSkillCapture::tryGetObjectName $currentObj]
        if {[::BoomSkillCapture::isLikelyPageName $maybeName] && $maybeName ne $partName} {
            return $maybeName
        }

        set parentObj ""
        foreach method {GetPage GetContainingPage GetOwner GetParent GetContainer GetSchematic} {
            lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomSkillCapture::newDboState]] rc candidate
            if {$rc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                set parentObj $candidate
                break
            }
        }
        if {[::BoomSkillCapture::isNullLike $parentObj]} {
            break
        }
        set currentObj $parentObj
    }

    return $fallbackPageName
}

proc ::BoomSkillCapture::buildBomItemJson {pageName partObj} {
    set refdes [::BoomSkillCapture::resolvePartRefdes $partObj]

    set value [::BoomSkillCapture::tryGetPropertyValue $partObj {Value VALUE}]
    set footprint [::BoomSkillCapture::tryGetPropertyValue $partObj {"PCB Footprint" Footprint}]
    set partName [::BoomSkillCapture::tryGetPropertyValue $partObj {"Part Name" Part Device PartNumber}]

    if {$partName eq ""} {
        set partName [::BoomSkillCapture::tryGetObjectName $partObj]
    }

    set propsJson [::BoomSkillCapture::jsonObject [list \
        "Reference" [::BoomSkillCapture::jsonString $refdes] \
        "Value" [::BoomSkillCapture::jsonString $value] \
        "Footprint" [::BoomSkillCapture::jsonString $footprint] \
        "PartName" [::BoomSkillCapture::jsonString $partName] \
    ]]

    return [::BoomSkillCapture::jsonObject [list \
        "refdes" [::BoomSkillCapture::jsonString $refdes] \
        "value" [::BoomSkillCapture::jsonString $value] \
        "footprint" [::BoomSkillCapture::jsonString $footprint] \
        "partName" [::BoomSkillCapture::jsonString $partName] \
        "quantity" 1 \
        "schematicPage" [::BoomSkillCapture::jsonString $pageName] \
        "properties" $propsJson \
    ]]
}

proc ::BoomSkillCapture::getBomDataResultJson {paramsJson} {
    set designName "Capture"
    set itemJsonList {}
    set message "MVP bridge connected. No parts found in active design."
    set errorDetail ""
    set schematicCount 0
    set pageCount 0
    set directDesignPartCount 0
    set directSchematicPartCount 0

    set rc [catch {
        if {![info exists ::DboSession_s_pDboSession]} {
            error "DboSession_s_pDboSession is unavailable."
        }

        set sessionObj $::DboSession_s_pDboSession
        if {[::BoomSkillCapture::isNullLike $sessionObj]} {
            error "Dbo session object is empty."
        }

        if {[llength [info commands DboSession]] > 0} {
            catch {DboSession -this $sessionObj}
        }
        set status [::BoomSkillCapture::newDboState]
        set designObj [::BoomSkillCapture::getActiveDesignObject $sessionObj $status]
        if {[::BoomSkillCapture::isNullLike $designObj]} {
            error "Unable to resolve active design object."
        }

        set maybeDesignName [::BoomSkillCapture::tryGetObjectName $designObj]
        if {$maybeDesignName ne ""} {
            set designName $maybeDesignName
        }

        set uniquePartObjs {}
        set partPageMap [dict create]

        set schematicObjs [::BoomSkillCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewSchematicsIter NewSchematicIter NewViewsIter} \
            {NextSchematic NextView Next} \
        ]
        set schematicCount [llength $schematicObjs]

        set designPageObjs [::BoomSkillCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewPagesIter NewPageIter} \
            {NextPage Next} \
        ]

        foreach pageObj $designPageObjs {
            incr pageCount
            set pageName [::BoomSkillCapture::tryGetObjectName $pageObj]
            if {$pageName eq ""} {
                set pageName "Unknown Page"
            }
            set pagePartObjs [::BoomSkillCapture::getPartObjectsFromContainer $pageObj $status]
            ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $pagePartObjs $pageName
        }

        foreach schematicObj $schematicObjs {
            set schematicName [::BoomSkillCapture::tryGetObjectName $schematicObj]
            if {$schematicName eq ""} {
                set schematicName "Unknown Schematic"
            }

            set schematicPartObjs [::BoomSkillCapture::getPartObjectsFromContainer $schematicObj $status]
            set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
            ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $schematicPartObjs $schematicName

            set pageObjs [::BoomSkillCapture::collectIteratorItems \
                $schematicObj \
                $status \
                {NewPagesIter NewPageIter} \
                {NextPage Next} \
            ]

            foreach pageObj $pageObjs {
                incr pageCount
                set pageName [::BoomSkillCapture::tryGetObjectName $pageObj]
                if {$pageName eq ""} {
                    set pageName "Unknown Page"
                }

                set partObjs [::BoomSkillCapture::getPartObjectsFromContainer $pageObj $status]
                ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $partObjs $pageName
            }
        }

        set designPartObjs [::BoomSkillCapture::getPartObjectsFromContainer $designObj $status]
        set directDesignPartCount [llength $designPartObjs]
        ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $designPartObjs "Unknown Page"

        foreach partObj $uniquePartObjs {
            set fallbackPageName "Unknown Page"
            if {[dict exists $partPageMap $partObj]} {
                set fallbackPageName [dict get $partPageMap $partObj]
            }
            set pageName [::BoomSkillCapture::resolvePartPageName $partObj $fallbackPageName]
            set itemJson [::BoomSkillCapture::buildBomItemJson $pageName $partObj]
            lappend itemJsonList $itemJson
        }

        if {[llength $itemJsonList] > 0} {
            set message [format "BOM extracted from active design (%d parts)." [llength $itemJsonList]]
        } else {
            set message [format "No BOM parts detected in active design. schematics=%d pages=%d directDesignParts=%d directSchematicParts=%d" $schematicCount $pageCount $directDesignPartCount $directSchematicPartCount]
        }
    } errorMessage]

    if {$rc != 0} {
        set message "BOM extraction failed. Returning empty result."
        set errorDetail "$errorMessage"
        ::BoomSkillCapture::log "getBomData failed: $errorDetail"
    }

    set resultPairs [list \
        "designName" [::BoomSkillCapture::jsonString $designName] \
        "totalParts" [llength $itemJsonList] \
        "items" [::BoomSkillCapture::jsonArray $itemJsonList] \
        "message" [::BoomSkillCapture::jsonString $message] \
    ]

    if {$errorDetail ne ""} {
        lappend resultPairs "errorDetail" [::BoomSkillCapture::jsonString $errorDetail]
    }

    return [::BoomSkillCapture::jsonObject $resultPairs]
}

proc ::BoomSkillCapture::parseRequest {line} {
    set id ""
    set command ""
    set paramsJson "{}"

    if {[regexp {"id"[ \t\r\n]*:[ \t\r\n]*"([^"]+)"} $line _ idMatch]} {
        set id $idMatch
    }
    if {[regexp {"command"[ \t\r\n]*:[ \t\r\n]*"([^"]+)"} $line _ commandMatch]} {
        set command $commandMatch
    }
    if {[regexp {"params"[ \t\r\n]*:[ \t\r\n]*(\{.*\})[ \t\r\n]*$} $line _ paramsMatch]} {
        set paramsJson $paramsMatch
    }

    return [dict create id $id command $command paramsJson $paramsJson]
}

proc ::BoomSkillCapture::dispatchCommand {id command paramsJson} {
    switch -exact -- $command {
        "ping" {
            return [::BoomSkillCapture::buildOkResponse $id "\"pong\""]
        }
        "getBomData" {
            set resultJson [::BoomSkillCapture::getBomDataResultJson $paramsJson]
            return [::BoomSkillCapture::buildOkResponse $id $resultJson]
        }
        "exportBom" {
            set resultJson "{\"exported\":false,\"message\":\"MVP placeholder. Export will be implemented next.\",\"params\":$paramsJson}"
            return [::BoomSkillCapture::buildOkResponse $id $resultJson]
        }
        default {
            return [::BoomSkillCapture::buildErrorResponse $id "UNKNOWN_COMMAND" "Unknown command: $command"]
        }
    }
}

proc ::BoomSkillCapture::handleClient {sock} {
    if {[eof $sock]} {
        catch {close $sock}
        return
    }

    set readLen [gets $sock line]
    if {$readLen < 0} {
        return
    }

    set line [string trim $line]
    if {$line eq ""} {
        return
    }

    set request [::BoomSkillCapture::parseRequest $line]
    set id [dict get $request id]
    set command [dict get $request command]
    set paramsJson [dict get $request paramsJson]

    if {$id eq ""} {
        set response [::BoomSkillCapture::buildErrorResponse "unknown" "INVALID_REQUEST" "Missing request id"]
    } elseif {$command eq ""} {
        set response [::BoomSkillCapture::buildErrorResponse $id "INVALID_REQUEST" "Missing command"]
    } else {
        set response [::BoomSkillCapture::dispatchCommand $id $command $paramsJson]
    }

    puts $sock $response
    flush $sock
}

proc ::BoomSkillCapture::acceptClient {sock addr port} {
    fconfigure $sock -buffering line -translation lf -encoding utf-8
    fileevent $sock readable [list ::BoomSkillCapture::handleClient $sock]
}

proc ::BoomSkillCapture::stopBridge {} {
    variable bridgeServer
    variable started

    if {$bridgeServer ne ""} {
        catch {close $bridgeServer}
        set bridgeServer ""
    }
    set started 0
    ::BoomSkillCapture::removeBridgeReady
    ::BoomSkillCapture::log "stopped"
}

proc ::BoomSkillCapture::startBridge {{port 12346}} {
    variable bridgePort
    variable bridgeServer
    variable started

    if {$started} {
        ::BoomSkillCapture::log "already running on port $bridgePort"
        return $bridgePort
    }

    set bridgePort $port
    set bridgeServer [socket -server ::BoomSkillCapture::acceptClient $bridgePort]
    set started 1
    ::BoomSkillCapture::writeBridgeReady $bridgePort
    ::BoomSkillCapture::log "started on port $bridgePort"
    return $bridgePort
}

# Auto-start on source for MVP workflow.
if {![info exists ::BoomSkillCapture::started] || !$::BoomSkillCapture::started} {
    set rc [catch {::BoomSkillCapture::startBridge 12346} err]
    if {$rc != 0} {
        ::BoomSkillCapture::log "start failed: $err"
    }
}
