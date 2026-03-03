# BoomSkill Capture Bridge (MVP)
# Usage in OrCAD Capture Command Window:
#   source ".../Code/capture/capture_bridge.tcl"
# This starts a TCP server (default 12346) and writes:
#   %TEMP%/boomskill_capture_bridge/bridge.ready

namespace eval ::BoomSkillCapture {
    variable bridgePort 12346
    variable bridgeServer ""
    variable started 0
    variable verbose 0
    variable partPropsCache [dict create]
}

proc ::BoomSkillCapture::log {message} {
    puts "BoomSkill Capture Bridge: $message"
}

proc ::BoomSkillCapture::debugLog {message} {
    variable verbose
    if {!$verbose} {
        return
    }
    ::BoomSkillCapture::log $message
}

proc ::BoomSkillCapture::jsonEscape {value} {
    set text [string map [list "\\" "\\\\" "\"" "\\\"" "\n" "\\n" "\r" "\\r" "\t" "\\t"] $value]
    # Remove any remaining control characters (U+0000 - U+001F) that could break JSON
    regsub -all {[\x00-\x08\x0b\x0c\x0e-\x1f]} $text "" text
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
    # Match SWIG-style handles: hex_p_DboClassName or _hex_p_ClassName
    if {[regexp -nocase {^_?[0-9a-f]{6,}_p_Dbo[A-Za-z0-9_]+$} $value]} {
        return 1
    }
    if {[regexp -nocase {^_?[0-9a-f]{8,}_p_[A-Za-z][A-Za-z0-9_]+$} $value]} {
        return 1
    }
    return 0
}

proc ::BoomSkillCapture::getDboClassName {obj} {
    set value [string trim "$obj"]
    if {$value eq ""} {
        return ""
    }
    if {[regexp -nocase {^_?[0-9a-f]{6,}_p_(Dbo[A-Za-z0-9_]+)$} $value _ className]} {
        return $className
    }
    return ""
}

proc ::BoomSkillCapture::isDefinitionObjectClass {className} {
    if {$className in {DboPart DboLibPart DboPackage DboDevice DboSymbol DboCachePart}} {
        return 1
    }
    return 0
}

proc ::BoomSkillCapture::isLibraryContainerClass {className} {
    if {$className in {DboLib DboCache DboPackage DboDevice DboSymbol}} {
        return 1
    }
    return 0
}

proc ::BoomSkillCapture::isLikelyBomObjectClass {className} {
    if {$className eq ""} {
        return 1
    }
    if {[regexp -nocase {^Dbo(Net|Wire|Port|Pin|TitleBlock|OffPage|Graphic|Arc|Bezier|Box|CommentText|Ellipse|Fill|Line|Polygon|Polyline|BitMap|OleEmbed|Bus)} $className]} {
        return 0
    }
    if {[regexp -nocase {^Dbo(Design|Schematic|Page|View|Sheet|Lib)$} $className]} {
        return 0
    }
    return 1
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

proc ::BoomSkillCapture::getOccurrencesFromObject {obj status} {
    set occObjs {}
    set occCount 0

    foreach countMethod {GetOccurrencesCount} {
        lassign [::BoomSkillCapture::invokeMethod $obj $countMethod [list]] rc countVal
        if {$rc == 0} {
            if {[catch {set maybeCount [expr {int($countVal)}]}] == 0 && $maybeCount > 0} {
                set occCount $maybeCount
                break
            }
        }

        lassign [::BoomSkillCapture::invokeMethod $obj $countMethod [list $status]] rc countVal
        if {$rc == 0} {
            if {[catch {set maybeCount [expr {int($countVal)}]}] == 0 && $maybeCount > 0} {
                set occCount $maybeCount
                break
            }
        }
    }

    if {$occCount <= 0} {
        return $occObjs
    }

    for {set i 0} {$i < $occCount} {incr i} {
        set occObj ""
        foreach args [list [list $i $status] [list $i]] {
            lassign [::BoomSkillCapture::invokeMethod $obj GetOccurrencesAtPos $args] rc candidate
            if {$rc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                set occObj $candidate
                break
            }
        }
        if {![::BoomSkillCapture::isNullLike $occObj]} {
            ::BoomSkillCapture::appendUniqueObject occObjs $occObj
        }
    }
    return $occObjs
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

        # Phase 1: Try string-value methods (return string directly)
        foreach method {GetEffectivePropStringValue GetPropStringValue} {
            # (name, outValue)
            set valueCString [::BoomSkillCapture::makeCString ""]
            lassign [::BoomSkillCapture::invokeMethod $partObj $method [list $nameCString $valueCString]] rc retVal
            if {$rc == 0} {
                set propValue [::BoomSkillCapture::cstringToString $valueCString]
                if {$propValue eq ""} {
                    set propValue [::BoomSkillCapture::cstringToString $retVal]
                }
                if {$propValue ne ""} {
                    return $propValue
                }
            }

            # (name, outValue, status)
            set valueCString [::BoomSkillCapture::makeCString ""]
            lassign [::BoomSkillCapture::invokeMethod $partObj $method [list $nameCString $valueCString $status]] rc retVal
            if {$rc == 0} {
                set propValue [::BoomSkillCapture::cstringToString $valueCString]
                if {$propValue eq ""} {
                    set propValue [::BoomSkillCapture::cstringToString $retVal]
                }
                if {$propValue ne ""} {
                    return $propValue
                }
            }

            # (name, status, outValue)
            set valueCString [::BoomSkillCapture::makeCString ""]
            lassign [::BoomSkillCapture::invokeMethod $partObj $method [list $nameCString $status $valueCString]] rc retVal
            if {$rc == 0} {
                set propValue [::BoomSkillCapture::cstringToString $valueCString]
                if {$propValue eq ""} {
                    set propValue [::BoomSkillCapture::cstringToString $retVal]
                }
                if {$propValue ne ""} {
                    return $propValue
                }
            }
        }

        # Phase 2: Try GetProperty which returns a property OBJECT, then read value from it
        foreach getMethod {GetProperty FindProperty} {
            foreach getArgs [list [list $nameCString $status] [list $nameCString]] {
                lassign [::BoomSkillCapture::invokeMethod $partObj $getMethod $getArgs] rc propObj
                if {$rc == 0 && ![::BoomSkillCapture::isNullLike $propObj]} {
                    # propObj is a DboProperty/DboEffectiveProp — extract its string value
                    foreach valueMethod {GetStringValue GetEffectiveStringValue GetValue GetDisplayValue} {
                        set propValue [::BoomSkillCapture::tryGetTextByMethod $propObj $valueMethod]
                        if {$propValue ne ""} {
                            return $propValue
                        }
                    }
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
    # Keep unannotated prefixes like U?, IC?, R?, VR? — show them as-is
    if {[regexp -nocase {^[A-Za-z_]+\?$} $text]} {
        return $text
    }
    if {[regexp -nocase {([A-Za-z_]{1,10}[0-9]{1,6}[A-Za-z]?)\b} $text _ token]} {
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
    # Unannotated prefixes (U?, IC?) are valid but not "full"
    if {[regexp -nocase {^[A-Za-z_]+\?$} $text]} {
        return 0
    }
    return [expr {[regexp -nocase {^[A-Za-z_]{1,10}[0-9]{1,6}[A-Za-z]?$} $text] ? 1 : 0}]
}

proc ::BoomSkillCapture::isClearlyInvalidRefdes {value} {
    set text [string trim "$value"]
    if {$text eq ""} {
        return 1
    }
    if {[regexp -nocase {\.normal$} $text]} {
        return 1
    }
    # File paths (dsn/opj/olb/lib) are never valid refdes.
    if {[regexp {[/\\]} $text]} {
        return 1
    }
    if {[regexp -nocase {\.(dsn|opj|olb|lib)$} $text]} {
        return 1
    }
    if {[string length $text] > 32} {
        return 1
    }
    if {[regexp {\s} $text]} {
        return 1
    }
    return 0
}

proc ::BoomSkillCapture::isWeakRefdes {value} {
    set text [string trim "$value"]
    if {$text eq ""} {
        return 1
    }
    if {[::BoomSkillCapture::isClearlyInvalidRefdes $text]} {
        return 1
    }
    if {[regexp -nocase {^[A-Za-z_]+\?$} $text]} {
        return 1
    }
    return 0
}

proc ::BoomSkillCapture::resolveRefdesOnObject {obj} {
    set refdes [::BoomSkillCapture::tryGetPropertyValue $obj {
        "Part Reference"
        "Reference Designator"
        "Ref Des"
        REFDES
        RefDes
        Refdes
        "Instance Reference"
        "Occurrence Reference"
        "Placed Reference"
        "Component Reference"
        Designator
        "Instance Name"
        Name
        Reference
    }]
    set refdes [::BoomSkillCapture::normalizeRefdesToken $refdes]
    if {[::BoomSkillCapture::isClearlyInvalidRefdes $refdes]} {
        set refdes ""
    }

    set methodRefdes ""
    foreach method {GetRefDes GetRefdes GetReferenceDesignator GetReference GetInstanceName GetName GetDisplayName} {
        set candidate [::BoomSkillCapture::normalizeRefdesToken [::BoomSkillCapture::tryGetTextByMethod $obj $method]]
        if {$candidate eq ""} {
            continue
        }
        if {[::BoomSkillCapture::isClearlyInvalidRefdes $candidate]} {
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

    set objectName [::BoomSkillCapture::normalizeRefdesToken [::BoomSkillCapture::tryGetObjectName $obj]]
    if {[::BoomSkillCapture::isClearlyInvalidRefdes $objectName]} {
        set objectName ""
    }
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

proc ::BoomSkillCapture::resolvePartRefdes {partObj} {
    set bestRefdes [::BoomSkillCapture::resolveRefdesOnObject $partObj]
    if {[::BoomSkillCapture::looksLikeFullRefdes $bestRefdes]} {
        return $bestRefdes
    }

    set frontier [list $partObj]
    set seenObjIds [dict create]
    for {set depth 0} {$depth < 8 && [llength $frontier] > 0} {incr depth} {
        set nextFrontier {}
        foreach currentObj $frontier {
            if {[::BoomSkillCapture::isNullLike $currentObj]} {
                continue
            }
            set objId [string trim "$currentObj"]
            if {$objId eq "" || [dict exists $seenObjIds $objId]} {
                continue
            }
            dict set seenObjIds $objId 1

            set candidateRefdes [::BoomSkillCapture::resolveRefdesOnObject $currentObj]
            if {[::BoomSkillCapture::looksLikeFullRefdes $candidateRefdes]} {
                return $candidateRefdes
            }
            if {$bestRefdes eq "" && $candidateRefdes ne ""} {
                set bestRefdes $candidateRefdes
            } elseif {[::BoomSkillCapture::isWeakRefdes $bestRefdes] && ![::BoomSkillCapture::isWeakRefdes $candidateRefdes]} {
                set bestRefdes $candidateRefdes
            }

            foreach method {
                GetOccurrence
                GetOwnerOccurrence
                GetRootOccurrence
                GetInstOccurrence
                GetPartInst
                GetCompInst
                GetPlacedInst
                GetInst
                GetInstance
                GetPart
                GetOwner
                GetParent
                GetContainer
                GetObject
            } {
                lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomSkillCapture::newDboState]] rc candidate
                if {$rc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }

            set occObjs [::BoomSkillCapture::getOccurrencesFromObject $currentObj [::BoomSkillCapture::newDboState]]
            foreach occObj $occObjs {
                lappend nextFrontier $occObj
            }
        }
        set frontier $nextFrontier
    }

    return $bestRefdes
}

proc ::BoomSkillCapture::collectIteratorItems {parentObj status createMethodCandidates nextMethodCandidates {debugLabel ""}} {
    set hasIterator 0
    foreach createMethod $createMethodCandidates {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomSkillCapture::invokeMethod $parentObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomSkillCapture::isNullLike $iterObj]} {
                continue
            }
            set hasIterator 1

            set items {}
            set usedNextMethod ""
            while {1} {
                set hasNext 0
                set nextObj ""
                foreach nextMethod $nextMethodCandidates {
                    foreach nextArgs [list [list $status] [list]] {
                        lassign [::BoomSkillCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                            set hasNext 1
                            set nextObj $candidate
                            set usedNextMethod $nextMethod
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

            if {$debugLabel ne ""} {
                ::BoomSkillCapture::debugLog "collectIterator($debugLabel): $createMethod -> [llength $items] items (next=$usedNextMethod)"
            }

            if {[llength $items] > 0} {
                return $items
            }
        }
    }
    if {$debugLabel ne "" && !$hasIterator} {
        ::BoomSkillCapture::debugLog "collectIterator($debugLabel): no working iterator found"
    }
    return {}
}

proc ::BoomSkillCapture::collectIteratorItemsAll {parentObj status createMethodCandidates nextMethodCandidates {debugLabel ""}} {
    set hasIterator 0
    set allItems {}
    foreach createMethod $createMethodCandidates {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomSkillCapture::invokeMethod $parentObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomSkillCapture::isNullLike $iterObj]} {
                continue
            }
            set hasIterator 1

            set items {}
            set usedNextMethod ""
            while {1} {
                set hasNext 0
                set nextObj ""
                foreach nextMethod $nextMethodCandidates {
                    foreach nextArgs [list [list $status] [list]] {
                        lassign [::BoomSkillCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                            set hasNext 1
                            set nextObj $candidate
                            set usedNextMethod $nextMethod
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

            if {$debugLabel ne ""} {
                ::BoomSkillCapture::debugLog "collectIterator($debugLabel): $createMethod -> [llength $items] items (next=$usedNextMethod)"
            }

            foreach obj $items {
                ::BoomSkillCapture::appendUniqueObject allItems $obj
            }
        }
    }
    if {$debugLabel ne "" && !$hasIterator} {
        ::BoomSkillCapture::debugLog "collectIterator($debugLabel): no working iterator found"
    }
    return $allItems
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

proc ::BoomSkillCapture::summarizeObjectClasses {objList {maxClasses 8}} {
    set counts [dict create]
    foreach obj $objList {
        set className [::BoomSkillCapture::getDboClassName $obj]
        if {$className eq ""} {
            set className "UnknownClass"
        }
        if {[dict exists $counts $className]} {
            dict set counts $className [expr {[dict get $counts $className] + 1}]
        } else {
            dict set counts $className 1
        }
    }

    set ranked {}
    dict for {className classCount} $counts {
        lappend ranked [list $classCount $className]
    }
    set ranked [lsort -decreasing -integer -index 0 $ranked]

    set parts {}
    set shown 0
    foreach row $ranked {
        lassign $row classCount className
        lappend parts "$className=$classCount"
        incr shown
        if {$shown >= $maxClasses} {
            break
        }
    }
    return [join $parts ","]
}

proc ::BoomSkillCapture::normalizeBomCandidateObject {obj status} {
    if {[::BoomSkillCapture::isNullLike $obj]} {
        return ""
    }

    set objClass [::BoomSkillCapture::getDboClassName $obj]
    if {$objClass ni {DboInstOccurrence DboOccurrence}} {
        return $obj
    }

    foreach method {GetPartInst GetCompInst GetPlacedInst GetInstance GetInst GetObject GetParent} {
        lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $obj $method $status] rc candidate
        if {$rc != 0 || [::BoomSkillCapture::isNullLike $candidate]} {
            continue
        }
        set candidateClass [::BoomSkillCapture::getDboClassName $candidate]
        if {[::BoomSkillCapture::isDefinitionObjectClass $candidateClass]} {
            continue
        }
        if {![::BoomSkillCapture::isLikelyBomObjectClass $candidateClass]} {
            continue
        }
        return $candidate
    }

    return $obj
}

proc ::BoomSkillCapture::appendPartsWithPage {listVarName pageMapVarName partObjs pageName} {
    upvar 1 $listVarName partList
    upvar 1 $pageMapVarName partPageMap
    foreach partObj $partObjs {
        if {[::BoomSkillCapture::isNullLike $partObj]} {
            continue
        }
        set objClass [::BoomSkillCapture::getDboClassName $partObj]
        if {[::BoomSkillCapture::isDefinitionObjectClass $objClass]} {
            continue
        }
        set key [string trim "$partObj"]
        if {$key eq ""} {
            continue
        }
        if {[dict exists $partPageMap $key]} {
            continue
        }
        lappend partList $key
        dict set partPageMap $key $pageName
    }
}

proc ::BoomSkillCapture::expandPartContainerCandidates {containerObj status} {
    set candidateObjs {}
    set frontier [list $containerObj]
    set seenObjIds [dict create]

    for {set depth 0} {$depth < 3 && [llength $frontier] > 0} {incr depth} {
        set nextFrontier {}
        foreach currentObj $frontier {
            if {[::BoomSkillCapture::isNullLike $currentObj]} {
                continue
            }
            set objId [string trim "$currentObj"]
            if {$objId eq "" || [dict exists $seenObjIds $objId]} {
                continue
            }
            dict set seenObjIds $objId 1
            ::BoomSkillCapture::appendUniqueObject candidateObjs $currentObj

            foreach method {
                GetSchematic
                GetRootSchematic
                GetPage
                GetContainingPage
                GetSheet
                GetContainingSheet
                GetView
                GetCurrentView
                GetOwner
                GetContainer
                GetParent
                GetObject
            } {
                lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $currentObj $method $status] rc candidate
                if {$rc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }
        }
        set frontier $nextFrontier
    }

    return $candidateObjs
}

proc ::BoomSkillCapture::getPartObjectsFromContainer {containerObj status {debugLabel ""}} {
    set containers [::BoomSkillCapture::expandPartContainerCandidates $containerObj $status]
    set rawPartObjs {}
    set candidateIndex 0
    foreach candidateObj $containers {
        set label $debugLabel
        set containerClass [::BoomSkillCapture::getDboClassName $candidateObj]
        if {$debugLabel ne ""} {
            set className $containerClass
            if {$className eq ""} {
                set className "UnknownClass"
            }
            set label "$debugLabel#container$candidateIndex:$className"
        }

        set partObjs [::BoomSkillCapture::collectIteratorItemsAll \
            $candidateObj \
            $status \
            {NewCompInstsIter NewCompInstIter NewComponentInstsIter NewPartInstsIter NewPartInstIter NewPartInstancesIter NewPlacedInstsIter NewPlacedInstIter NewPlacedInstancesIter NewOccInstsIter NewOccInstIter NewInstOccurrencesIter NewInstOccurrenceIter NewOccurrencesIter NewOccurrenceIter NewObjectsIter NewObjInstsIter NewInstancesIter NewPartsIter} \
            {NextCompInst NextComponentInst NextPartInst NextPartInstance NextPlacedInst NextOccInst NextInstOccurrence NextOccurrence NextObject NextObjInst NextInstance NextPart Next} \
            $label \
        ]
        foreach partObj $partObjs {
            ::BoomSkillCapture::appendUniqueObject rawPartObjs $partObj
        }
        incr candidateIndex
    }

    if {[llength $rawPartObjs] == 0} {
        return {}
    }

    if {$debugLabel ne ""} {
        ::BoomSkillCapture::debugLog "collectParts($debugLabel): raw=[llength $rawPartObjs] classes=[::BoomSkillCapture::summarizeObjectClasses $rawPartObjs]"
    }

    set expandedPartObjs [::BoomSkillCapture::expandDefinitionPartsToInstances $rawPartObjs $status "${debugLabel}-expand-all"]
    if {[llength $expandedPartObjs] == 0} {
        return {}
    }

    if {$debugLabel ne ""} {
        ::BoomSkillCapture::debugLog "collectParts($debugLabel): expanded=[llength $expandedPartObjs] classes=[::BoomSkillCapture::summarizeObjectClasses $expandedPartObjs]"
    }

    set filteredPartObjs {}
    foreach obj $expandedPartObjs {
        set objClass [::BoomSkillCapture::getDboClassName $obj]
        if {[::BoomSkillCapture::isDefinitionObjectClass $objClass]} {
            continue
        }
        if {![::BoomSkillCapture::isLikelyBomObjectClass $objClass]} {
            continue
        }
        ::BoomSkillCapture::appendUniqueObject filteredPartObjs $obj
    }

    if {$debugLabel ne ""} {
        ::BoomSkillCapture::debugLog "collectParts($debugLabel): filtered=[llength $filteredPartObjs] classes=[::BoomSkillCapture::summarizeObjectClasses $filteredPartObjs]"
    }

    if {[llength $filteredPartObjs] > 0} {
        set normalizedPartObjs {}
        foreach obj $filteredPartObjs {
            set normalizedObj [::BoomSkillCapture::normalizeBomCandidateObject $obj $status]
            if {[::BoomSkillCapture::isNullLike $normalizedObj]} {
                continue
            }
            set normalizedClass [::BoomSkillCapture::getDboClassName $normalizedObj]
            if {[::BoomSkillCapture::isDefinitionObjectClass $normalizedClass]} {
                continue
            }
            if {![::BoomSkillCapture::isLikelyBomObjectClass $normalizedClass]} {
                continue
            }
            ::BoomSkillCapture::appendUniqueObject normalizedPartObjs $normalizedObj
        }
        if {$debugLabel ne ""} {
            ::BoomSkillCapture::debugLog "collectParts($debugLabel): normalized=[llength $normalizedPartObjs] classes=[::BoomSkillCapture::summarizeObjectClasses $normalizedPartObjs]"
        }
        if {[llength $normalizedPartObjs] > 0} {
            return $normalizedPartObjs
        }
        return $filteredPartObjs
    }
    return {}
}

proc ::BoomSkillCapture::expandDefinitionPartsToInstances {partObjs status {debugLabel ""}} {
    set expandedObjs {}
    set idx 0
    foreach partObj $partObjs {
        if {[::BoomSkillCapture::isNullLike $partObj]} {
            continue
        }
        set className [::BoomSkillCapture::getDboClassName $partObj]

        # Definition objects tend to return template refdes (U?, R?, ...). Prefer instance/occurrence objects.
        if {[::BoomSkillCapture::isDefinitionObjectClass $className]} {
            set occObjs [::BoomSkillCapture::getOccurrencesFromObject $partObj $status]
            if {[llength $occObjs] > 0} {
                foreach occObj $occObjs {
                    ::BoomSkillCapture::appendUniqueObject expandedObjs $occObj
                }
                incr idx
                continue
            }

            set label ""
            if {$debugLabel ne ""} {
                set label "$debugLabel#$idx:$className"
            }
            set instObjs [::BoomSkillCapture::collectIteratorItems \
                $partObj \
                $status \
                {NewCompInstsIter NewCompInstIter NewComponentInstsIter NewPartInstsIter NewPartInstIter NewPartInstancesIter NewPlacedInstsIter NewPlacedInstIter NewPlacedInstancesIter NewOccInstsIter NewOccInstIter NewInstOccurrencesIter NewInstOccurrenceIter NewOccurrencesIter NewOccurrenceIter NewInstancesIter} \
                {NextCompInst NextComponentInst NextPartInst NextPartInstance NextPlacedInst NextOccInst NextInstOccurrence NextOccurrence NextInstance Next} \
                $label \
            ]
            if {[llength $instObjs] > 0} {
                foreach instObj $instObjs {
                    ::BoomSkillCapture::appendUniqueObject expandedObjs $instObj
                }
                incr idx
                continue
            }
        }

        ::BoomSkillCapture::appendUniqueObject expandedObjs $partObj
        incr idx
    }
    return $expandedObjs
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
    # Reject things that look like part numbers (IC names with mixed letters/digits)
    if {[regexp -nocase {^[A-Z]{2,}[0-9]{3,}} $text]} {
        return 0
    }
    # Reject SWIG handles
    if {[::BoomSkillCapture::isDboHandleText $text]} {
        return 0
    }
    return 1
}

proc ::BoomSkillCapture::composeSchematicPageName {schematicName pageName} {
    set schematic [string trim "$schematicName"]
    set page [string trim "$pageName"]

    if {$schematic eq "" || $schematic eq "Unknown Page"} {
        return $page
    }
    if {$page eq "" || $page eq "Unknown Page"} {
        return $schematic
    }
    if {[string equal -nocase $schematic $page]} {
        return $schematic
    }

    # If page already starts with schematic prefix (SCHEMATIC1:xx / SCHEMATIC1/xx / SCHEMATIC1\xx),
    # normalize it to SCHEMATIC1/xx.
    set sLen [string length $schematic]
    if {[string length $page] > $sLen && [string equal -nocase [string range $page 0 [expr {$sLen - 1}]] $schematic]} {
        set sepChar [string index $page $sLen]
        if {$sepChar in {":" "/" "\\"}} {
            set suffix [string trim [string range $page [expr {$sLen + 1}] end]]
            if {$suffix eq ""} {
                return $schematic
            }
            return "$schematic/$suffix"
        }
    }

    return "$schematic/$page"
}

proc ::BoomSkillCapture::resolvePartPageName {partObj fallbackPageName} {
    set schematicName ""
    if {$fallbackPageName ne "" && $fallbackPageName ne "Unknown Page"} {
        set schematicName [string trim "$fallbackPageName"]
    }

    # Try reading explicit page fields from part properties.
    set explicitPageName [::BoomSkillCapture::tryGetPropertyValue $partObj {
        "Page Name"
        PageName
        "Schematic Page"
        "Schematic Name"
        "Sheet Name"
        Sheet
        Page
        "Page Path"
        "Sheet Path"
    }]
    if {$explicitPageName ne "" && [::BoomSkillCapture::isLikelyPageName $explicitPageName]} {
        return [::BoomSkillCapture::composeSchematicPageName $schematicName $explicitPageName]
    }

    # Fallback: scan all discovered properties for anything page/sheet-like.
    set allProps [::BoomSkillCapture::getAllPartPropertiesCached $partObj]
    if {[dict size $allProps] > 0} {
        set propPageName [::BoomSkillCapture::lookupFromPropDict $allProps {
            "Page Name"
            PageName
            "Schematic Page"
            "Schematic Name"
            "Sheet Name"
            Sheet
            Page
            "Page Path"
            "Sheet Path"
        }]
        if {$propPageName ne "" && [::BoomSkillCapture::isLikelyPageName $propPageName]} {
            return [::BoomSkillCapture::composeSchematicPageName $schematicName $propPageName]
        }

        dict for {pKey pVal} $allProps {
            if {$pVal eq ""} {
                continue
            }
            if {![regexp -nocase {(page|sheet)} $pKey]} {
                continue
            }
            if {[::BoomSkillCapture::isLikelyPageName $pVal]} {
                return [::BoomSkillCapture::composeSchematicPageName $schematicName $pVal]
            }
        }
    }

    # Walk related owner/container links to find the nearest page-like object.
    set partName [::BoomSkillCapture::tryGetObjectName $partObj]
    set frontier [list $partObj]
    set seenObjIds [dict create]
    set firstChainName ""
    set specificChainName ""
    for {set depth 0} {$depth < 8 && [llength $frontier] > 0} {incr depth} {
        set nextFrontier {}
        foreach currentObj $frontier {
            if {[::BoomSkillCapture::isNullLike $currentObj]} {
                continue
            }
            set objId [string trim "$currentObj"]
            if {$objId eq "" || [dict exists $seenObjIds $objId]} {
                continue
            }
            dict set seenObjIds $objId 1

            set maybeName [::BoomSkillCapture::tryGetObjectName $currentObj]
            if {[::BoomSkillCapture::isLikelyPageName $maybeName] && $maybeName ne $partName} {
                if {$schematicName ne ""} {
                    if {[string equal -nocase $schematicName $maybeName]} {
                        # Keep searching for a more specific child page name.
                    } else {
                        set specificChainName $maybeName
                    }
                }
                if {$schematicName eq "" && $firstChainName eq ""} {
                    set firstChainName $maybeName
                } elseif {$schematicName eq "" && ![string equal -nocase $firstChainName $maybeName]} {
                    return [::BoomSkillCapture::composeSchematicPageName $firstChainName $maybeName]
                }
            }

            foreach method {
                GetPage
                GetContainingPage
                GetSheet
                GetContainingSheet
                GetView
                GetCurrentView
                GetOwner
                GetParent
                GetContainer
                GetSchematic
                GetRootSchematic
                GetOccurrence
                GetOwnerOccurrence
                GetRootOccurrence
            } {
                lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomSkillCapture::newDboState]] rc candidate
                if {$rc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }
        }
        set frontier $nextFrontier
    }

    if {$schematicName ne "" && $specificChainName ne ""} {
        return [::BoomSkillCapture::composeSchematicPageName $schematicName $specificChainName]
    }
    if {$schematicName ne ""} {
        return $schematicName
    }
    if {$firstChainName ne ""} {
        return $firstChainName
    }
    return $fallbackPageName
}

proc ::BoomSkillCapture::getAllPartProperties {partObj} {
    set propDict [dict create]
    set status [::BoomSkillCapture::newDboState]

    # Iterate all properties using NewPropsIter/NextProp pattern
    foreach createMethod {NewPropsIter NewPropIter NewDisplayPropsIter NewEffectivePropsIter NewUserPropsIter} {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomSkillCapture::invokeMethod $partObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomSkillCapture::isNullLike $iterObj]} {
                continue
            }

            set iterCount 0
            while {$iterCount < 200} {
                incr iterCount
                set hasNext 0
                set propObj ""
                foreach nextMethod {NextProp NextDisplayProp NextEffectiveProp NextUserProp Next} {
                    foreach nextArgs [list [list $status] [list]] {
                        lassign [::BoomSkillCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0} {
                            set hasNext 1
                            set propObj $candidate
                            break
                        }
                    }
                    if {$hasNext} { break }
                }

                if {!$hasNext || [::BoomSkillCapture::isNullLike $propObj]} {
                    break
                }

                # Extract property name
                set pName ""
                foreach nameMethod {GetName GetDisplayName GetId} {
                    set nameVal [::BoomSkillCapture::tryGetTextByMethod $propObj $nameMethod]
                    if {$nameVal ne ""} {
                        set pName $nameVal
                        break
                    }
                }
                if {$pName eq ""} {
                    continue
                }

                # Extract property value
                set pValue ""
                foreach valueMethod {GetStringValue GetEffectiveStringValue GetValue GetDisplayValue} {
                    set valueVal [::BoomSkillCapture::tryGetTextByMethod $propObj $valueMethod]
                    if {$valueVal ne ""} {
                        set pValue $valueVal
                        break
                    }
                }

                # Filter: if value equals the property name, it's likely returning
                # the name instead of the value (common Dbo API misinterpretation)
                if {$pValue eq $pName || [string tolower $pValue] eq [string tolower $pName]} {
                    set pValue ""
                }

                if {$pName ne "" && $pValue ne ""} {
                    dict set propDict $pName $pValue
                }
            }

            if {[dict size $propDict] > 0} {
                return $propDict
            }
        }
    }
    return $propDict
}

proc ::BoomSkillCapture::clearPartPropsCache {} {
    variable partPropsCache
    set partPropsCache [dict create]
}

proc ::BoomSkillCapture::getAllPartPropertiesCached {partObj} {
    variable partPropsCache

    set key [string trim "$partObj"]
    if {$key eq ""} {
        return [dict create]
    }
    if {[dict exists $partPropsCache $key]} {
        return [dict get $partPropsCache $key]
    }

    set props [::BoomSkillCapture::getAllPartProperties $partObj]
    dict set partPropsCache $key $props
    return $props
}

proc ::BoomSkillCapture::lookupFromPropDict {propDict candidates} {
    foreach name $candidates {
        if {[dict exists $propDict $name]} {
            set v [dict get $propDict $name]
            if {$v ne ""} {
                return $v
            }
        }
    }
    # Case-insensitive fallback
    foreach name $candidates {
        set lowerName [string tolower $name]
        dict for {key val} $propDict {
            if {[string tolower $key] eq $lowerName && $val ne ""} {
                return $val
            }
        }
    }
    return ""
}

proc ::BoomSkillCapture::cleanPartName {name} {
    set text [string trim "$name"]
    if {$text eq ""} {
        return ""
    }
    set removedNormalSuffix 0

    # Remove OrCAD internal instance suffixes like _0.Normal, _1.Normal, .Normal.
    if {[regexp -nocase {_[0-9]+\.Normal$} $text]} {
        set removedNormalSuffix 1
        regsub -nocase {_[0-9]+\.Normal$} $text "" text
    } elseif {[regexp -nocase {\.Normal$} $text]} {
        set removedNormalSuffix 1
        regsub -nocase {\.Normal$} $text "" text
    }

    # Only strip trailing _0/_1... after a Normal suffix was observed.
    if {$removedNormalSuffix} {
        regsub {_[0-9]+$} $text "" text
    }
    return [string trim $text]
}

proc ::BoomSkillCapture::buildBomItemJson {pageName partObj} {
    set refdes [::BoomSkillCapture::resolvePartRefdes $partObj]
    if {[::BoomSkillCapture::isClearlyInvalidRefdes $refdes]} {
        set refdes ""
    }

    set value [::BoomSkillCapture::tryGetPropertyValue $partObj {Value VALUE}]
    set footprint [::BoomSkillCapture::tryGetPropertyValue $partObj {"PCB Footprint" Footprint}]
    set partName [::BoomSkillCapture::tryGetPropertyValue $partObj {"Part Name" Part Device PartNumber}]

    set needsRefdesUpgrade [expr {$refdes eq "" || [::BoomSkillCapture::isWeakRefdes $refdes]}]

    # If any key field is empty (or refdes is weak), try the property iteration fallback.
    if {$value eq "" || $footprint eq "" || $partName eq "" || $needsRefdesUpgrade} {
        set allProps [::BoomSkillCapture::getAllPartPropertiesCached $partObj]
        if {[dict size $allProps] > 0} {
            if {$needsRefdesUpgrade} {
                set propRefdes [::BoomSkillCapture::normalizeRefdesToken \
                    [::BoomSkillCapture::lookupFromPropDict $allProps \
                        {"Part Reference" "Reference Designator" "Ref Des" REFDES RefDes Refdes "Component Reference" Designator Reference Name}]]
                if {[::BoomSkillCapture::isClearlyInvalidRefdes $propRefdes]} {
                    set propRefdes ""
                }
                if {[::BoomSkillCapture::looksLikeFullRefdes $propRefdes]} {
                    set refdes $propRefdes
                } elseif {$refdes eq "" || [::BoomSkillCapture::isWeakRefdes $refdes]} {
                    set refdes $propRefdes
                }
            }
            if {$value eq ""} {
                set value [::BoomSkillCapture::lookupFromPropDict $allProps {Value VALUE Val}]
            }
            if {$footprint eq ""} {
                set footprint [::BoomSkillCapture::lookupFromPropDict $allProps {"PCB Footprint" Footprint FOOTPRINT "PCB_Footprint"}]
            }
            if {$partName eq ""} {
                set partName [::BoomSkillCapture::lookupFromPropDict $allProps {"Part Name" Part PART Device PartNumber "Part Number" "Source Part"}]
            }
        }
    }

    if {$partName eq ""} {
        set partName [::BoomSkillCapture::tryGetObjectName $partObj]
    }

    # Clean OrCAD internal suffixes from partName (e.g. INA193AIDBVR_0.Normal -> INA193AIDBVR)
    set partName [::BoomSkillCapture::cleanPartName $partName]

    # Drop objects that do not look like BOM components.
    if {$refdes eq "" && $value eq "" && $footprint eq "" && $partName eq ""} {
        return ""
    }

    # Build all-properties JSON including iterated properties
    set propPairs [list \
        "Reference" [::BoomSkillCapture::jsonString $refdes] \
        "Value" [::BoomSkillCapture::jsonString $value] \
        "Footprint" [::BoomSkillCapture::jsonString $footprint] \
        "PartName" [::BoomSkillCapture::jsonString $partName] \
    ]

    # Include all discovered properties in the properties map
    if {[info exists allProps] && [dict size $allProps] > 0} {
        dict for {pKey pVal} $allProps {
            if {$pKey ni {Reference Value Footprint PartName}} {
                lappend propPairs $pKey [::BoomSkillCapture::jsonString $pVal]
            }
        }
    }

    set propsJson [::BoomSkillCapture::jsonObject $propPairs]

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
    set expandedDesignPartCount 0
    set directSchematicPartCount 0

    ::BoomSkillCapture::clearPartPropsCache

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
        set schematicNameList {}

        set schematicObjs [::BoomSkillCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewSchematicsIter NewSchematicIter NewViewsIter NewViewIter NewRootOccurrencesIter NewRootOccurrenceIter} \
            {NextSchematic NextView NextRootOccurrence NextOccurrence Next} \
            "design-schematics" \
        ]
        set schematicCount [llength $schematicObjs]

        # Phase 1: Try design-level pages first
        set designPageObjs [::BoomSkillCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter} \
            {NextPage NextSheet NextView Next} \
            "design-pages" \
        ]

        foreach pageObj $designPageObjs {
            incr pageCount
            set pageName [::BoomSkillCapture::tryGetObjectName $pageObj]
            if {$pageName eq ""} {
                set pageName "Unknown Page"
            }
            set pagePartObjs [::BoomSkillCapture::getPartObjectsFromContainer $pageObj $status "design-page-parts"]
            ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $pagePartObjs $pageName
        }

        # Phase 2: Iterate schematics — in OrCAD Dbo, each schematic IS a page
        # Also try direct GetSchematic/GetRootSchematic methods
        if {[llength $schematicObjs] == 0} {
            foreach method {GetRootSchematic GetSchematic} {
                lassign [::BoomSkillCapture::invokeMethodWithOptionalStatus $designObj $method $status] rc candidate
                if {$rc == 0 && ![::BoomSkillCapture::isNullLike $candidate]} {
                    lappend schematicObjs $candidate
                    set schematicCount [llength $schematicObjs]
                    ::BoomSkillCapture::log "getBomData: Got schematic via $method"
                    break
                }
            }
        }

        foreach schematicObj $schematicObjs {
            # Try GetPageName first (most specific), then generic name methods
            set schematicName ""
            foreach nameMethod {GetPageName GetName GetDisplayName GetTitle} {
                set candidate [::BoomSkillCapture::tryGetTextByMethod $schematicObj $nameMethod]
                if {$candidate ne "" && ![regexp -nocase {\.dsn$} $candidate]} {
                    set schematicName $candidate
                    break
                }
            }
            if {$schematicName eq ""} {
                set schematicName "Schematic [expr {$pageCount + 1}]"
            }
            if {[lsearch -exact $schematicNameList $schematicName] < 0} {
                lappend schematicNameList $schematicName
            }

            # Get parts directly from the schematic (schematic IS a page in OrCAD Dbo)
            set schematicPartObjs [::BoomSkillCapture::getPartObjectsFromContainer $schematicObj $status "schematic-parts"]
            set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
            ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $schematicPartObjs $schematicName

            # Phase 3: Some designs have sub-pages under schematics
            set pageObjs [::BoomSkillCapture::collectIteratorItems \
                $schematicObj \
                $status \
                {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter NewSchematicPagesIter NewSchematicPageIter} \
                {NextPage NextSheet NextView NextSchematicPage Next} \
                "schematic-pages" \
            ]

            foreach pageObj $pageObjs {
                incr pageCount
                set pageName [::BoomSkillCapture::tryGetObjectName $pageObj]
                if {$pageName eq ""} {
                    set pageName $schematicName
                }

                set partObjs [::BoomSkillCapture::getPartObjectsFromContainer $pageObj $status "schematic-page-parts"]
                ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $partObjs $pageName
            }
        }

        # Phase 4: Use design-level parts if nothing found from schematics/pages
        set designPartObjs [::BoomSkillCapture::getPartObjectsFromContainer $designObj $status "design-parts"]
        set directDesignPartCount [llength $designPartObjs]
        set expandedDesignPartObjs [::BoomSkillCapture::expandDefinitionPartsToInstances $designPartObjs $status "design-parts-expand"]
        set expandedDesignPartCount [llength $expandedDesignPartObjs]

        if {[llength $uniquePartObjs] == 0 && [llength $expandedDesignPartObjs] > 0} {
            set designLevelFallbackPage "Unknown Page"
            if {[llength $schematicNameList] == 1} {
                set onlySchematicName [lindex $schematicNameList 0]
                if {$onlySchematicName ne "" && [::BoomSkillCapture::isLikelyPageName $onlySchematicName]} {
                    set designLevelFallbackPage $onlySchematicName
                }
            }
            ::BoomSkillCapture::log "getBomData: Using design-level parts (raw=$directDesignPartCount expanded=$expandedDesignPartCount), fallbackPage=$designLevelFallbackPage"
            ::BoomSkillCapture::appendPartsWithPage uniquePartObjs partPageMap $expandedDesignPartObjs $designLevelFallbackPage
        }

        set bomDebugCount 0
        foreach partObj $uniquePartObjs {
            set fallbackPageName "Unknown Page"
            if {[dict exists $partPageMap $partObj]} {
                set fallbackPageName [dict get $partPageMap $partObj]
            }
            set pageName [::BoomSkillCapture::resolvePartPageName $partObj $fallbackPageName]
            set itemJson [::BoomSkillCapture::buildBomItemJson $pageName $partObj]
            if {$itemJson eq ""} {
                continue
            }
            lappend itemJsonList $itemJson

            # Debug log for first 3 parts
            if {$bomDebugCount < 3} {
                set partClass [::BoomSkillCapture::getDboClassName $partObj]
                if {$partClass eq ""} {
                    set partClass "UnknownClass"
                }
                ::BoomSkillCapture::debugLog "BOM sample #$bomDebugCount: class=$partClass page=$pageName fallback=$fallbackPageName json=$itemJson"
                incr bomDebugCount
            }
        }

        ::BoomSkillCapture::log [format "getBomData: schematics=%d pages=%d uniqueParts=%d directDesignParts=%d expandedDesignParts=%d directSchematicParts=%d" \
            $schematicCount $pageCount [llength $uniquePartObjs] $directDesignPartCount $expandedDesignPartCount $directSchematicPartCount]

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

    # Sanitize: ensure response has no embedded newlines (would break line-delimited protocol)
    set response [string map [list "\n" "" "\r" ""] $response]
    ::BoomSkillCapture::debugLog "Response length: [string length $response] chars for command=$command"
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
