# BoomFlow Capture Bridge (MVP)
# Usage in OrCAD Capture Command Window:
#   source ".../Cadence/capture/capture_bridge.tcl"
# This starts a TCP server (default 8331).

namespace eval ::BoomFlowCapture {
    variable bridgePort 8331
    variable bridgeServer ""
    variable started 0
    variable verbose 0
    variable partPropsCache [dict create]
}

proc ::BoomFlowCapture::log {message} {
    puts "BoomFlow Capture Bridge: $message"
}

proc ::BoomFlowCapture::debugLog {message} {
    variable verbose
    if {!$verbose} {
        return
    }
    ::BoomFlowCapture::log $message
}

proc ::BoomFlowCapture::jsonEscape {value} {
    set text [string map [list "\\" "\\\\" "\"" "\\\"" "\n" "\\n" "\r" "\\r" "\t" "\\t"] $value]
    # Remove any remaining control characters (U+0000 - U+001F) that could break JSON
    regsub -all {[\x00-\x08\x0b\x0c\x0e-\x1f]} $text "" text
    return $text
}

proc ::BoomFlowCapture::getTempDir {} {
    if {[info exists ::env(TEMP)] && $::env(TEMP) ne ""} {
        return $::env(TEMP)
    }
    if {[info exists ::env(TMP)] && $::env(TMP) ne ""} {
        return $::env(TMP)
    }
    return "/tmp"
}

proc ::BoomFlowCapture::getBridgeDir {} {
    return [file join [::BoomFlowCapture::getTempDir] "boomflow_capture_bridge"]
}

proc ::BoomFlowCapture::buildOkResponse {id resultJson} {
    return "{\"id\":\"[::BoomFlowCapture::jsonEscape $id]\",\"status\":\"OK\",\"result\":$resultJson}"
}

proc ::BoomFlowCapture::buildErrorResponse {id code message} {
    return "{\"id\":\"[::BoomFlowCapture::jsonEscape $id]\",\"error\":\"[::BoomFlowCapture::jsonEscape $code]\",\"message\":\"[::BoomFlowCapture::jsonEscape $message]\"}"
}

proc ::BoomFlowCapture::jsonString {value} {
    return "\"[::BoomFlowCapture::jsonEscape $value]\""
}

proc ::BoomFlowCapture::jsonArray {items} {
    return [format "\[%s\]" [join $items ","]]
}

proc ::BoomFlowCapture::jsonObject {pairs} {
    set chunks {}
    foreach {key valueJson} $pairs {
        lappend chunks "\"[::BoomFlowCapture::jsonEscape $key]\":$valueJson"
    }
    return [format "{%s}" [join $chunks ","]]
}

proc ::BoomFlowCapture::isNullLike {value} {
    set text [string trim [string tolower [string trim "$value"]]]
    if {$text eq ""} { return 1 }
    if {$text eq "null"} { return 1 }
    if {$text eq "nil"} { return 1 }
    if {$text eq "0x0"} { return 1 }
    if {$text eq "<null>"} { return 1 }
    return 0
}

proc ::BoomFlowCapture::newDboState {} {
    if {[llength [info commands DboState]] > 0} {
        if {[catch {set state [DboState]}] == 0} {
            return $state
        }
    }
    return ""
}

proc ::BoomFlowCapture::makeCString {text} {
    if {[llength [info commands DboTclHelper_sMakeCString]] > 0} {
        if {[catch {set ctext [DboTclHelper_sMakeCString $text]}] == 0} {
            return $ctext
        }
    }
    return $text
}

proc ::BoomFlowCapture::isDboHandleText {text} {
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

proc ::BoomFlowCapture::getDboClassName {obj} {
    set value [string trim "$obj"]
    if {$value eq ""} {
        return ""
    }
    if {[regexp -nocase {^_?[0-9a-f]{6,}_p_(Dbo[A-Za-z0-9_]+)$} $value _ className]} {
        return $className
    }
    return ""
}

proc ::BoomFlowCapture::isDefinitionObjectClass {className} {
    if {$className in {DboPart DboLibPart DboPackage DboDevice DboSymbol DboCachePart}} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::isLibraryContainerClass {className} {
    if {$className in {DboLib DboCache DboPackage DboDevice DboSymbol}} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::isLikelyBomObjectClass {className} {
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

proc ::BoomFlowCapture::sanitizeTextValue {text} {
    set value [string trim "$text"]
    if {[::BoomFlowCapture::isDboHandleText $value]} {
        return ""
    }
    return $value
}

proc ::BoomFlowCapture::cstringToString {value} {
    if {[llength [info commands DboTclHelper_sGetConstCharPtr]] > 0} {
        if {[catch {set text [DboTclHelper_sGetConstCharPtr $value]}] == 0} {
            return [::BoomFlowCapture::sanitizeTextValue $text]
        }
    }
    return [::BoomFlowCapture::sanitizeTextValue $value]
}

proc ::BoomFlowCapture::invokeMethod {obj method argList} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return [list 1 "OBJECT_NULL"]
    }
    set cmd [list $obj $method]
    foreach arg $argList {
        lappend cmd $arg
    }
    set rc [catch {uplevel #0 $cmd} value]
    return [list $rc $value]
}

proc ::BoomFlowCapture::invokeMethodWithOptionalStatus {obj method status} {
    foreach args [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $obj $method $args] rc value
        if {$rc == 0} {
            return [list 0 $value]
        }
    }
    return [list 1 ""]
}

proc ::BoomFlowCapture::getOccurrencesFromObject {obj status} {
    set occObjs {}
    set occCount 0

    foreach countMethod {GetOccurrencesCount} {
        lassign [::BoomFlowCapture::invokeMethod $obj $countMethod [list]] rc countVal
        if {$rc == 0} {
            if {[catch {set maybeCount [expr {int($countVal)}]}] == 0 && $maybeCount > 0} {
                set occCount $maybeCount
                break
            }
        }

        lassign [::BoomFlowCapture::invokeMethod $obj $countMethod [list $status]] rc countVal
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
            lassign [::BoomFlowCapture::invokeMethod $obj GetOccurrencesAtPos $args] rc candidate
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                set occObj $candidate
                break
            }
        }
        if {![::BoomFlowCapture::isNullLike $occObj]} {
            ::BoomFlowCapture::appendUniqueObject occObjs $occObj
        }
    }
    return $occObjs
}

proc ::BoomFlowCapture::tryGetTextByMethod {obj method} {
    set status [::BoomFlowCapture::newDboState]

    set outCString [::BoomFlowCapture::makeCString ""]
    lassign [::BoomFlowCapture::invokeMethod $obj $method [list $outCString]] rc value
    if {$rc == 0} {
        set text [::BoomFlowCapture::cstringToString $outCString]
        if {$text eq ""} {
            set text [::BoomFlowCapture::cstringToString $value]
        }
        if {$text ne ""} {
            return $text
        }
    }

    set outCString [::BoomFlowCapture::makeCString ""]
    lassign [::BoomFlowCapture::invokeMethod $obj $method [list $outCString $status]] rc value
    if {$rc == 0} {
        set text [::BoomFlowCapture::cstringToString $outCString]
        if {$text eq ""} {
            set text [::BoomFlowCapture::cstringToString $value]
        }
        if {$text ne ""} {
            return $text
        }
    }

    lassign [::BoomFlowCapture::invokeMethod $obj $method [list $status]] rc value
    if {$rc == 0} {
        set text [::BoomFlowCapture::cstringToString $value]
        if {$text ne ""} {
            return $text
        }
    }

    lassign [::BoomFlowCapture::invokeMethod $obj $method [list]] rc value
    if {$rc == 0} {
        set text [::BoomFlowCapture::cstringToString $value]
        if {$text ne ""} {
            return $text
        }
    }

    return ""
}

proc ::BoomFlowCapture::tryGetObjectName {obj} {
    foreach method {GetPageName GetName GetDisplayName GetTitle GetPathName GetPath} {
        set nameText [::BoomFlowCapture::tryGetTextByMethod $obj $method]
        if {$nameText ne ""} {
            return $nameText
        }
    }
    return ""
}

proc ::BoomFlowCapture::tryGetPropertyValue {partObj propNames} {
    set status [::BoomFlowCapture::newDboState]
    foreach propName $propNames {
        set nameCString [::BoomFlowCapture::makeCString $propName]

        # Phase 1: Try string-value methods (return string directly)
        foreach method {GetEffectivePropStringValue GetPropStringValue} {
            # (name, outValue)
            set valueCString [::BoomFlowCapture::makeCString ""]
            lassign [::BoomFlowCapture::invokeMethod $partObj $method [list $nameCString $valueCString]] rc retVal
            if {$rc == 0} {
                set propValue [::BoomFlowCapture::cstringToString $valueCString]
                if {$propValue eq ""} {
                    set propValue [::BoomFlowCapture::cstringToString $retVal]
                }
                if {$propValue ne ""} {
                    return $propValue
                }
            }

            # (name, outValue, status)
            set valueCString [::BoomFlowCapture::makeCString ""]
            lassign [::BoomFlowCapture::invokeMethod $partObj $method [list $nameCString $valueCString $status]] rc retVal
            if {$rc == 0} {
                set propValue [::BoomFlowCapture::cstringToString $valueCString]
                if {$propValue eq ""} {
                    set propValue [::BoomFlowCapture::cstringToString $retVal]
                }
                if {$propValue ne ""} {
                    return $propValue
                }
            }

            # (name, status, outValue)
            set valueCString [::BoomFlowCapture::makeCString ""]
            lassign [::BoomFlowCapture::invokeMethod $partObj $method [list $nameCString $status $valueCString]] rc retVal
            if {$rc == 0} {
                set propValue [::BoomFlowCapture::cstringToString $valueCString]
                if {$propValue eq ""} {
                    set propValue [::BoomFlowCapture::cstringToString $retVal]
                }
                if {$propValue ne ""} {
                    return $propValue
                }
            }
        }

        # Phase 2: Try GetProperty which returns a property OBJECT, then read value from it
        foreach getMethod {GetProperty FindProperty} {
            foreach getArgs [list [list $nameCString $status] [list $nameCString]] {
                lassign [::BoomFlowCapture::invokeMethod $partObj $getMethod $getArgs] rc propObj
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $propObj]} {
                    # propObj is a DboProperty/DboEffectiveProp — extract its string value
                    foreach valueMethod {GetStringValue GetEffectiveStringValue GetValue GetDisplayValue} {
                        set propValue [::BoomFlowCapture::tryGetTextByMethod $propObj $valueMethod]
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

proc ::BoomFlowCapture::normalizeRefdesToken {value} {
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

proc ::BoomFlowCapture::looksLikeFullRefdes {value} {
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

proc ::BoomFlowCapture::isClearlyInvalidRefdes {value} {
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

proc ::BoomFlowCapture::isWeakRefdes {value} {
    set text [string trim "$value"]
    if {$text eq ""} {
        return 1
    }
    if {[::BoomFlowCapture::isClearlyInvalidRefdes $text]} {
        return 1
    }
    if {[regexp -nocase {^[A-Za-z_]+\?$} $text]} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::resolveRefdesOnObject {obj} {
    set refdes [::BoomFlowCapture::tryGetPropertyValue $obj {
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
    set refdes [::BoomFlowCapture::normalizeRefdesToken $refdes]
    if {[::BoomFlowCapture::isClearlyInvalidRefdes $refdes]} {
        set refdes ""
    }

    set methodRefdes ""
    foreach method {GetRefDes GetRefdes GetReferenceDesignator GetReference GetInstanceName GetName GetDisplayName} {
        set candidate [::BoomFlowCapture::normalizeRefdesToken [::BoomFlowCapture::tryGetTextByMethod $obj $method]]
        if {$candidate eq ""} {
            continue
        }
        if {[::BoomFlowCapture::isClearlyInvalidRefdes $candidate]} {
            continue
        }
        if {[::BoomFlowCapture::looksLikeFullRefdes $candidate]} {
            return $candidate
        }
        if {$methodRefdes eq ""} {
            set methodRefdes $candidate
        }
    }

    if {[::BoomFlowCapture::looksLikeFullRefdes $refdes]} {
        return $refdes
    }

    if {[::BoomFlowCapture::looksLikeFullRefdes $methodRefdes]} {
        return $methodRefdes
    }

    set objectName [::BoomFlowCapture::normalizeRefdesToken [::BoomFlowCapture::tryGetObjectName $obj]]
    if {[::BoomFlowCapture::isClearlyInvalidRefdes $objectName]} {
        set objectName ""
    }
    if {[::BoomFlowCapture::looksLikeFullRefdes $objectName]} {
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

proc ::BoomFlowCapture::resolvePartRefdes {partObj} {
    set bestRefdes [::BoomFlowCapture::resolveRefdesOnObject $partObj]
    if {[::BoomFlowCapture::looksLikeFullRefdes $bestRefdes]} {
        return $bestRefdes
    }

    set frontier [list $partObj]
    set seenObjIds [dict create]
    for {set depth 0} {$depth < 8 && [llength $frontier] > 0} {incr depth} {
        set nextFrontier {}
        foreach currentObj $frontier {
            if {[::BoomFlowCapture::isNullLike $currentObj]} {
                continue
            }
            set objId [string trim "$currentObj"]
            if {$objId eq "" || [dict exists $seenObjIds $objId]} {
                continue
            }
            dict set seenObjIds $objId 1

            set candidateRefdes [::BoomFlowCapture::resolveRefdesOnObject $currentObj]
            if {[::BoomFlowCapture::looksLikeFullRefdes $candidateRefdes]} {
                return $candidateRefdes
            }
            if {$bestRefdes eq "" && $candidateRefdes ne ""} {
                set bestRefdes $candidateRefdes
            } elseif {[::BoomFlowCapture::isWeakRefdes $bestRefdes] && ![::BoomFlowCapture::isWeakRefdes $candidateRefdes]} {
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
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomFlowCapture::newDboState]] rc candidate
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }

            set occObjs [::BoomFlowCapture::getOccurrencesFromObject $currentObj [::BoomFlowCapture::newDboState]]
            foreach occObj $occObjs {
                lappend nextFrontier $occObj
            }
        }
        set frontier $nextFrontier
    }

    return $bestRefdes
}

proc ::BoomFlowCapture::collectIteratorItems {parentObj status createMethodCandidates nextMethodCandidates {debugLabel ""}} {
    set hasIterator 0
    foreach createMethod $createMethodCandidates {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $parentObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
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
                        lassign [::BoomFlowCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                            set hasNext 1
                            set nextObj $candidate
                            set usedNextMethod $nextMethod
                            break
                        }
                    }
                    if {$hasNext} { break }
                }

                if {!$hasNext || [::BoomFlowCapture::isNullLike $nextObj]} {
                    break
                }
                lappend items $nextObj
            }

            if {$debugLabel ne ""} {
                ::BoomFlowCapture::debugLog "collectIterator($debugLabel): $createMethod -> [llength $items] items (next=$usedNextMethod)"
            }

            if {[llength $items] > 0} {
                return $items
            }
        }
    }
    if {$debugLabel ne "" && !$hasIterator} {
        ::BoomFlowCapture::debugLog "collectIterator($debugLabel): no working iterator found"
    }
    return {}
}

proc ::BoomFlowCapture::collectIteratorItemsAll {parentObj status createMethodCandidates nextMethodCandidates {debugLabel ""}} {
    set hasIterator 0
    set allItems {}
    foreach createMethod $createMethodCandidates {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $parentObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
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
                        lassign [::BoomFlowCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                            set hasNext 1
                            set nextObj $candidate
                            set usedNextMethod $nextMethod
                            break
                        }
                    }
                    if {$hasNext} { break }
                }

                if {!$hasNext || [::BoomFlowCapture::isNullLike $nextObj]} {
                    break
                }
                lappend items $nextObj
            }

            if {$debugLabel ne ""} {
                ::BoomFlowCapture::debugLog "collectIterator($debugLabel): $createMethod -> [llength $items] items (next=$usedNextMethod)"
            }

            foreach obj $items {
                ::BoomFlowCapture::appendUniqueObject allItems $obj
            }
        }
    }
    if {$debugLabel ne "" && !$hasIterator} {
        ::BoomFlowCapture::debugLog "collectIterator($debugLabel): no working iterator found"
    }
    return $allItems
}

proc ::BoomFlowCapture::getActiveDesignObject {sessionObj status} {
    foreach method {GetActiveDesign GetCurrentDesign GetDesign} {
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $sessionObj $method $status] rc designObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $designObj]} {
            return $designObj
        }
    }
    return ""
}

proc ::BoomFlowCapture::appendUniqueObject {varName obj} {
    upvar 1 $varName objList
    if {[::BoomFlowCapture::isNullLike $obj]} {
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

proc ::BoomFlowCapture::summarizeObjectClasses {objList {maxClasses 8}} {
    set counts [dict create]
    foreach obj $objList {
        set className [::BoomFlowCapture::getDboClassName $obj]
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

proc ::BoomFlowCapture::normalizeBomCandidateObject {obj status} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return ""
    }

    set objClass [::BoomFlowCapture::getDboClassName $obj]
    if {$objClass ni {DboInstOccurrence DboOccurrence}} {
        return $obj
    }

    foreach method {GetPartInst GetCompInst GetPlacedInst GetInstance GetInst GetObject GetParent} {
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $obj $method $status] rc candidate
        if {$rc != 0 || [::BoomFlowCapture::isNullLike $candidate]} {
            continue
        }
        set candidateClass [::BoomFlowCapture::getDboClassName $candidate]
        if {[::BoomFlowCapture::isDefinitionObjectClass $candidateClass]} {
            continue
        }
        if {![::BoomFlowCapture::isLikelyBomObjectClass $candidateClass]} {
            continue
        }
        return $candidate
    }

    return $obj
}

proc ::BoomFlowCapture::appendPartsWithPage {listVarName pageMapVarName partObjs pageName} {
    upvar 1 $listVarName partList
    upvar 1 $pageMapVarName partPageMap
    foreach partObj $partObjs {
        if {[::BoomFlowCapture::isNullLike $partObj]} {
            continue
        }
        set objClass [::BoomFlowCapture::getDboClassName $partObj]
        if {[::BoomFlowCapture::isDefinitionObjectClass $objClass]} {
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

proc ::BoomFlowCapture::expandPartContainerCandidates {containerObj status} {
    set candidateObjs {}
    set frontier [list $containerObj]
    set seenObjIds [dict create]

    for {set depth 0} {$depth < 3 && [llength $frontier] > 0} {incr depth} {
        set nextFrontier {}
        foreach currentObj $frontier {
            if {[::BoomFlowCapture::isNullLike $currentObj]} {
                continue
            }
            set objId [string trim "$currentObj"]
            if {$objId eq "" || [dict exists $seenObjIds $objId]} {
                continue
            }
            dict set seenObjIds $objId 1
            ::BoomFlowCapture::appendUniqueObject candidateObjs $currentObj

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
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj $method $status] rc candidate
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }
        }
        set frontier $nextFrontier
    }

    return $candidateObjs
}

proc ::BoomFlowCapture::getPartObjectsFromContainer {containerObj status {debugLabel ""}} {
    set containers [::BoomFlowCapture::expandPartContainerCandidates $containerObj $status]
    set rawPartObjs {}
    set candidateIndex 0
    foreach candidateObj $containers {
        set label $debugLabel
        set containerClass [::BoomFlowCapture::getDboClassName $candidateObj]
        if {$debugLabel ne ""} {
            set className $containerClass
            if {$className eq ""} {
                set className "UnknownClass"
            }
            set label "$debugLabel#container$candidateIndex:$className"
        }

        set partObjs [::BoomFlowCapture::collectIteratorItemsAll \
            $candidateObj \
            $status \
            {NewCompInstsIter NewCompInstIter NewComponentInstsIter NewPartInstsIter NewPartInstIter NewPartInstancesIter NewPlacedInstsIter NewPlacedInstIter NewPlacedInstancesIter NewOccInstsIter NewOccInstIter NewInstOccurrencesIter NewInstOccurrenceIter NewOccurrencesIter NewOccurrenceIter NewObjectsIter NewObjInstsIter NewInstancesIter NewPartsIter} \
            {NextCompInst NextComponentInst NextPartInst NextPartInstance NextPlacedInst NextOccInst NextInstOccurrence NextOccurrence NextObject NextObjInst NextInstance NextPart Next} \
            $label \
        ]
        foreach partObj $partObjs {
            ::BoomFlowCapture::appendUniqueObject rawPartObjs $partObj
        }
        incr candidateIndex
    }

    if {[llength $rawPartObjs] == 0} {
        return {}
    }

    if {$debugLabel ne ""} {
        ::BoomFlowCapture::debugLog "collectParts($debugLabel): raw=[llength $rawPartObjs] classes=[::BoomFlowCapture::summarizeObjectClasses $rawPartObjs]"
    }

    set expandedPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $rawPartObjs $status "${debugLabel}-expand-all"]
    if {[llength $expandedPartObjs] == 0} {
        return {}
    }

    if {$debugLabel ne ""} {
        ::BoomFlowCapture::debugLog "collectParts($debugLabel): expanded=[llength $expandedPartObjs] classes=[::BoomFlowCapture::summarizeObjectClasses $expandedPartObjs]"
    }

    set filteredPartObjs {}
    foreach obj $expandedPartObjs {
        set objClass [::BoomFlowCapture::getDboClassName $obj]
        if {[::BoomFlowCapture::isDefinitionObjectClass $objClass]} {
            continue
        }
        if {![::BoomFlowCapture::isLikelyBomObjectClass $objClass]} {
            continue
        }
        ::BoomFlowCapture::appendUniqueObject filteredPartObjs $obj
    }

    if {$debugLabel ne ""} {
        ::BoomFlowCapture::debugLog "collectParts($debugLabel): filtered=[llength $filteredPartObjs] classes=[::BoomFlowCapture::summarizeObjectClasses $filteredPartObjs]"
    }

    if {[llength $filteredPartObjs] > 0} {
        set normalizedPartObjs {}
        foreach obj $filteredPartObjs {
            set normalizedObj [::BoomFlowCapture::normalizeBomCandidateObject $obj $status]
            if {[::BoomFlowCapture::isNullLike $normalizedObj]} {
                continue
            }
            set normalizedClass [::BoomFlowCapture::getDboClassName $normalizedObj]
            if {[::BoomFlowCapture::isDefinitionObjectClass $normalizedClass]} {
                continue
            }
            if {![::BoomFlowCapture::isLikelyBomObjectClass $normalizedClass]} {
                continue
            }
            ::BoomFlowCapture::appendUniqueObject normalizedPartObjs $normalizedObj
        }
        if {$debugLabel ne ""} {
            ::BoomFlowCapture::debugLog "collectParts($debugLabel): normalized=[llength $normalizedPartObjs] classes=[::BoomFlowCapture::summarizeObjectClasses $normalizedPartObjs]"
        }
        if {[llength $normalizedPartObjs] > 0} {
            return $normalizedPartObjs
        }
        return $filteredPartObjs
    }
    return {}
}

proc ::BoomFlowCapture::expandDefinitionPartsToInstances {partObjs status {debugLabel ""}} {
    set expandedObjs {}
    set idx 0
    foreach partObj $partObjs {
        if {[::BoomFlowCapture::isNullLike $partObj]} {
            continue
        }
        set className [::BoomFlowCapture::getDboClassName $partObj]

        # Definition objects tend to return template refdes (U?, R?, ...). Prefer instance/occurrence objects.
        if {[::BoomFlowCapture::isDefinitionObjectClass $className]} {
            set occObjs [::BoomFlowCapture::getOccurrencesFromObject $partObj $status]
            if {[llength $occObjs] > 0} {
                foreach occObj $occObjs {
                    ::BoomFlowCapture::appendUniqueObject expandedObjs $occObj
                }
                incr idx
                continue
            }

            set label ""
            if {$debugLabel ne ""} {
                set label "$debugLabel#$idx:$className"
            }
            set instObjs [::BoomFlowCapture::collectIteratorItems \
                $partObj \
                $status \
                {NewCompInstsIter NewCompInstIter NewComponentInstsIter NewPartInstsIter NewPartInstIter NewPartInstancesIter NewPlacedInstsIter NewPlacedInstIter NewPlacedInstancesIter NewOccInstsIter NewOccInstIter NewInstOccurrencesIter NewInstOccurrenceIter NewOccurrencesIter NewOccurrenceIter NewInstancesIter} \
                {NextCompInst NextComponentInst NextPartInst NextPartInstance NextPlacedInst NextOccInst NextInstOccurrence NextOccurrence NextInstance Next} \
                $label \
            ]
            if {[llength $instObjs] > 0} {
                foreach instObj $instObjs {
                    ::BoomFlowCapture::appendUniqueObject expandedObjs $instObj
                }
                incr idx
                continue
            }
        }

        ::BoomFlowCapture::appendUniqueObject expandedObjs $partObj
        incr idx
    }
    return $expandedObjs
}

proc ::BoomFlowCapture::isLikelyPageName {name} {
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
    if {[::BoomFlowCapture::isDboHandleText $text]} {
        return 0
    }
    return 1
}

proc ::BoomFlowCapture::composeSchematicPageName {schematicName pageName} {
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

proc ::BoomFlowCapture::resolvePartPageName {partObj fallbackPageName} {
    set schematicName ""
    if {$fallbackPageName ne "" && $fallbackPageName ne "Unknown Page"} {
        set schematicName [string trim "$fallbackPageName"]
    }

    # Try reading explicit page fields from part properties.
    set explicitPageName [::BoomFlowCapture::tryGetPropertyValue $partObj {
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
    if {$explicitPageName ne "" && [::BoomFlowCapture::isLikelyPageName $explicitPageName]} {
        return [::BoomFlowCapture::composeSchematicPageName $schematicName $explicitPageName]
    }

    # Fallback: scan all discovered properties for anything page/sheet-like.
    set allProps [::BoomFlowCapture::getAllPartPropertiesCached $partObj]
    if {[dict size $allProps] > 0} {
        set propPageName [::BoomFlowCapture::lookupFromPropDict $allProps {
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
        if {$propPageName ne "" && [::BoomFlowCapture::isLikelyPageName $propPageName]} {
            return [::BoomFlowCapture::composeSchematicPageName $schematicName $propPageName]
        }

        dict for {pKey pVal} $allProps {
            if {$pVal eq ""} {
                continue
            }
            if {![regexp -nocase {(page|sheet)} $pKey]} {
                continue
            }
            if {[::BoomFlowCapture::isLikelyPageName $pVal]} {
                return [::BoomFlowCapture::composeSchematicPageName $schematicName $pVal]
            }
        }
    }

    # Walk related owner/container links to find the nearest page-like object.
    set partName [::BoomFlowCapture::tryGetObjectName $partObj]
    set frontier [list $partObj]
    set seenObjIds [dict create]
    set firstChainName ""
    set specificChainName ""
    for {set depth 0} {$depth < 8 && [llength $frontier] > 0} {incr depth} {
        set nextFrontier {}
        foreach currentObj $frontier {
            if {[::BoomFlowCapture::isNullLike $currentObj]} {
                continue
            }
            set objId [string trim "$currentObj"]
            if {$objId eq "" || [dict exists $seenObjIds $objId]} {
                continue
            }
            dict set seenObjIds $objId 1

            set maybeName [::BoomFlowCapture::tryGetObjectName $currentObj]
            if {[::BoomFlowCapture::isLikelyPageName $maybeName] && $maybeName ne $partName} {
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
                    return [::BoomFlowCapture::composeSchematicPageName $firstChainName $maybeName]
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
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomFlowCapture::newDboState]] rc candidate
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }
        }
        set frontier $nextFrontier
    }

    if {$schematicName ne "" && $specificChainName ne ""} {
        return [::BoomFlowCapture::composeSchematicPageName $schematicName $specificChainName]
    }
    if {$schematicName ne ""} {
        return $schematicName
    }
    if {$firstChainName ne ""} {
        return $firstChainName
    }
    return $fallbackPageName
}

proc ::BoomFlowCapture::getAllPartProperties {partObj} {
    set propDict [dict create]
    set status [::BoomFlowCapture::newDboState]

    # Iterate all properties using NewPropsIter/NextProp pattern
    foreach createMethod {NewPropsIter NewPropIter NewDisplayPropsIter NewEffectivePropsIter NewUserPropsIter} {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $partObj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
                continue
            }

            set iterCount 0
            while {$iterCount < 200} {
                incr iterCount
                set hasNext 0
                set propObj ""
                foreach nextMethod {NextProp NextDisplayProp NextEffectiveProp NextUserProp Next} {
                    foreach nextArgs [list [list $status] [list]] {
                        lassign [::BoomFlowCapture::invokeMethod $iterObj $nextMethod $nextArgs] nextRc candidate
                        if {$nextRc == 0} {
                            set hasNext 1
                            set propObj $candidate
                            break
                        }
                    }
                    if {$hasNext} { break }
                }

                if {!$hasNext || [::BoomFlowCapture::isNullLike $propObj]} {
                    break
                }

                # Extract property name
                set pName ""
                foreach nameMethod {GetName GetDisplayName GetId} {
                    set nameVal [::BoomFlowCapture::tryGetTextByMethod $propObj $nameMethod]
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
                    set valueVal [::BoomFlowCapture::tryGetTextByMethod $propObj $valueMethod]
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

proc ::BoomFlowCapture::clearPartPropsCache {} {
    variable partPropsCache
    set partPropsCache [dict create]
}

proc ::BoomFlowCapture::getAllPartPropertiesCached {partObj} {
    variable partPropsCache

    set key [string trim "$partObj"]
    if {$key eq ""} {
        return [dict create]
    }
    if {[dict exists $partPropsCache $key]} {
        return [dict get $partPropsCache $key]
    }

    set props [::BoomFlowCapture::getAllPartProperties $partObj]
    dict set partPropsCache $key $props
    return $props
}

proc ::BoomFlowCapture::lookupFromPropDict {propDict candidates} {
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

proc ::BoomFlowCapture::cleanPartName {name} {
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

proc ::BoomFlowCapture::buildBomItemJson {pageName partObj} {
    set refdes [::BoomFlowCapture::resolvePartRefdes $partObj]
    if {[::BoomFlowCapture::isClearlyInvalidRefdes $refdes]} {
        set refdes ""
    }

    set value [::BoomFlowCapture::tryGetPropertyValue $partObj {Value VALUE}]
    set footprint [::BoomFlowCapture::tryGetPropertyValue $partObj {"PCB Footprint" Footprint}]
    set partName [::BoomFlowCapture::tryGetPropertyValue $partObj {"Part Name" Part Device PartNumber}]

    set needsRefdesUpgrade [expr {$refdes eq "" || [::BoomFlowCapture::isWeakRefdes $refdes]}]

    # If any key field is empty (or refdes is weak), try the property iteration fallback.
    if {$value eq "" || $footprint eq "" || $partName eq "" || $needsRefdesUpgrade} {
        set allProps [::BoomFlowCapture::getAllPartPropertiesCached $partObj]
        if {[dict size $allProps] > 0} {
            if {$needsRefdesUpgrade} {
                set propRefdes [::BoomFlowCapture::normalizeRefdesToken \
                    [::BoomFlowCapture::lookupFromPropDict $allProps \
                        {"Part Reference" "Reference Designator" "Ref Des" REFDES RefDes Refdes "Component Reference" Designator Reference Name}]]
                if {[::BoomFlowCapture::isClearlyInvalidRefdes $propRefdes]} {
                    set propRefdes ""
                }
                if {[::BoomFlowCapture::looksLikeFullRefdes $propRefdes]} {
                    set refdes $propRefdes
                } elseif {$refdes eq "" || [::BoomFlowCapture::isWeakRefdes $refdes]} {
                    set refdes $propRefdes
                }
            }
            if {$value eq ""} {
                set value [::BoomFlowCapture::lookupFromPropDict $allProps {Value VALUE Val}]
            }
            if {$footprint eq ""} {
                set footprint [::BoomFlowCapture::lookupFromPropDict $allProps {"PCB Footprint" Footprint FOOTPRINT "PCB_Footprint"}]
            }
            if {$partName eq ""} {
                set partName [::BoomFlowCapture::lookupFromPropDict $allProps {"Part Name" Part PART Device PartNumber "Part Number" "Source Part"}]
            }
        }
    }

    if {$partName eq ""} {
        set partName [::BoomFlowCapture::tryGetObjectName $partObj]
    }

    # Clean OrCAD internal suffixes from partName (e.g. INA193AIDBVR_0.Normal -> INA193AIDBVR)
    set partName [::BoomFlowCapture::cleanPartName $partName]

    # Drop objects that do not look like BOM components.
    if {$refdes eq "" && $value eq "" && $footprint eq "" && $partName eq ""} {
        return ""
    }

    # Build all-properties JSON including iterated properties
    set propPairs [list \
        "Reference" [::BoomFlowCapture::jsonString $refdes] \
        "Value" [::BoomFlowCapture::jsonString $value] \
        "Footprint" [::BoomFlowCapture::jsonString $footprint] \
        "PartName" [::BoomFlowCapture::jsonString $partName] \
    ]

    # Include all discovered properties in the properties map
    if {[info exists allProps] && [dict size $allProps] > 0} {
        dict for {pKey pVal} $allProps {
            if {$pKey ni {Reference Value Footprint PartName}} {
                lappend propPairs $pKey [::BoomFlowCapture::jsonString $pVal]
            }
        }
    }

    set propsJson [::BoomFlowCapture::jsonObject $propPairs]

    return [::BoomFlowCapture::jsonObject [list \
        "refdes" [::BoomFlowCapture::jsonString $refdes] \
        "value" [::BoomFlowCapture::jsonString $value] \
        "footprint" [::BoomFlowCapture::jsonString $footprint] \
        "partName" [::BoomFlowCapture::jsonString $partName] \
        "quantity" 1 \
        "schematicPage" [::BoomFlowCapture::jsonString $pageName] \
        "properties" $propsJson \
    ]]
}

proc ::BoomFlowCapture::getBomDataResultJson {paramsJson} {
    set designName "Capture"
    set itemJsonList {}
    set message "MVP bridge connected. No parts found in active design."
    set errorDetail ""
    set schematicCount 0
    set pageCount 0
    set directDesignPartCount 0
    set expandedDesignPartCount 0
    set directSchematicPartCount 0

    ::BoomFlowCapture::clearPartPropsCache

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
        set designObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
        if {[::BoomFlowCapture::isNullLike $designObj]} {
            error "Unable to resolve active design object."
        }

        set maybeDesignName [::BoomFlowCapture::tryGetObjectName $designObj]
        if {$maybeDesignName ne ""} {
            set designName $maybeDesignName
        }

        set uniquePartObjs {}
        set partPageMap [dict create]
        set schematicNameList {}

        set schematicObjs [::BoomFlowCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewSchematicsIter NewSchematicIter NewViewsIter NewViewIter NewRootOccurrencesIter NewRootOccurrenceIter} \
            {NextSchematic NextView NextRootOccurrence NextOccurrence Next} \
            "design-schematics" \
        ]
        set schematicCount [llength $schematicObjs]

        # Phase 1: Try design-level pages first
        set designPageObjs [::BoomFlowCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter} \
            {NextPage NextSheet NextView Next} \
            "design-pages" \
        ]

        foreach pageObj $designPageObjs {
            incr pageCount
            set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
            if {$pageName eq ""} {
                set pageName "Unknown Page"
            }
            set pagePartObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "design-page-parts"]
            ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $pagePartObjs $pageName
        }

        # Phase 2: Iterate schematics — in OrCAD Dbo, each schematic IS a page
        # Also try direct GetSchematic/GetRootSchematic methods
        if {[llength $schematicObjs] == 0} {
            foreach method {GetRootSchematic GetSchematic} {
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $designObj $method $status] rc candidate
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend schematicObjs $candidate
                    set schematicCount [llength $schematicObjs]
                    ::BoomFlowCapture::log "getBomData: Got schematic via $method"
                    break
                }
            }
        }

        foreach schematicObj $schematicObjs {
            # Try GetPageName first (most specific), then generic name methods
            set schematicName ""
            foreach nameMethod {GetPageName GetName GetDisplayName GetTitle} {
                set candidate [::BoomFlowCapture::tryGetTextByMethod $schematicObj $nameMethod]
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
            set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "schematic-parts"]
            set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
            ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $schematicPartObjs $schematicName

            # Phase 3: Some designs have sub-pages under schematics
            set pageObjs [::BoomFlowCapture::collectIteratorItems \
                $schematicObj \
                $status \
                {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter NewSchematicPagesIter NewSchematicPageIter} \
                {NextPage NextSheet NextView NextSchematicPage Next} \
                "schematic-pages" \
            ]

            foreach pageObj $pageObjs {
                incr pageCount
                set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
                if {$pageName eq ""} {
                    set pageName $schematicName
                }

                set partObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "schematic-page-parts"]
                ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $partObjs $pageName
            }
        }

        # Phase 4: Use design-level parts if nothing found from schematics/pages
        set designPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $designObj $status "design-parts"]
        set directDesignPartCount [llength $designPartObjs]
        set expandedDesignPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $designPartObjs $status "design-parts-expand"]
        set expandedDesignPartCount [llength $expandedDesignPartObjs]

        if {[llength $uniquePartObjs] == 0 && [llength $expandedDesignPartObjs] > 0} {
            set designLevelFallbackPage "Unknown Page"
            if {[llength $schematicNameList] == 1} {
                set onlySchematicName [lindex $schematicNameList 0]
                if {$onlySchematicName ne "" && [::BoomFlowCapture::isLikelyPageName $onlySchematicName]} {
                    set designLevelFallbackPage $onlySchematicName
                }
            }
            ::BoomFlowCapture::log "getBomData: Using design-level parts (raw=$directDesignPartCount expanded=$expandedDesignPartCount), fallbackPage=$designLevelFallbackPage"
            ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $expandedDesignPartObjs $designLevelFallbackPage
        }

        set bomDebugCount 0
        foreach partObj $uniquePartObjs {
            set fallbackPageName "Unknown Page"
            if {[dict exists $partPageMap $partObj]} {
                set fallbackPageName [dict get $partPageMap $partObj]
            }
            set pageName [::BoomFlowCapture::resolvePartPageName $partObj $fallbackPageName]
            set itemJson [::BoomFlowCapture::buildBomItemJson $pageName $partObj]
            if {$itemJson eq ""} {
                continue
            }
            lappend itemJsonList $itemJson

            # Debug log for first 3 parts
            if {$bomDebugCount < 3} {
                set partClass [::BoomFlowCapture::getDboClassName $partObj]
                if {$partClass eq ""} {
                    set partClass "UnknownClass"
                }
                ::BoomFlowCapture::debugLog "BOM sample #$bomDebugCount: class=$partClass page=$pageName fallback=$fallbackPageName json=$itemJson"
                incr bomDebugCount
            }
        }

        ::BoomFlowCapture::log [format "getBomData: schematics=%d pages=%d uniqueParts=%d directDesignParts=%d expandedDesignParts=%d directSchematicParts=%d" \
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
        ::BoomFlowCapture::log "getBomData failed: $errorDetail"
    }

    set resultPairs [list \
        "designName" [::BoomFlowCapture::jsonString $designName] \
        "totalParts" [llength $itemJsonList] \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]

    if {$errorDetail ne ""} {
        lappend resultPairs "errorDetail" [::BoomFlowCapture::jsonString $errorDetail]
    }

    return [::BoomFlowCapture::jsonObject $resultPairs]
}

proc ::BoomFlowCapture::trySetPropertyValue {partObj propName newValue} {
    set status [::BoomFlowCapture::newDboState]
    set nameCString [::BoomFlowCapture::makeCString $propName]
    set valueCString [::BoomFlowCapture::makeCString $newValue]

    # Try SetEffectivePropStringValue with different argument orders
    foreach method {SetEffectivePropStringValue SetPropStringValue} {
        foreach args [list \
            [list $nameCString $valueCString] \
            [list $nameCString $valueCString $status] \
            [list $nameCString $status $valueCString] \
        ] {
            lassign [::BoomFlowCapture::invokeMethod $partObj $method $args] rc retVal
            if {$rc == 0} {
                return 1
            }
        }
    }

    # Fallback: Try GetProperty then SetStringValue on the property object
    foreach getMethod {GetProperty FindProperty} {
        foreach getArgs [list [list $nameCString $status] [list $nameCString]] {
            lassign [::BoomFlowCapture::invokeMethod $partObj $getMethod $getArgs] rc propObj
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $propObj]} {
                foreach setMethod {SetStringValue SetValue} {
                    lassign [::BoomFlowCapture::invokeMethod $propObj $setMethod [list $valueCString]] rc2 retVal2
                    if {$rc2 == 0} {
                        return 1
                    }
                    lassign [::BoomFlowCapture::invokeMethod $propObj $setMethod [list $valueCString $status]] rc2 retVal2
                    if {$rc2 == 0} {
                        return 1
                    }
                }
            }
        }
    }

    return 0
}

proc ::BoomFlowCapture::reannotateRefdes {paramsJson} {
    # Parse items array from JSON - extract refdes/newRefdes pairs
    set changeMap [dict create]

    # Extract all refdes/newRefdes pairs using brace-safe regex patterns
    set remaining $paramsJson
    while {[regexp {"refdes"[ \t]*:[ \t]*"([^"]+)"} $remaining matchStr oldRef]} {
        set matchPos [string first $matchStr $remaining]
        set afterMatch [string range $remaining [expr {$matchPos + [string length $matchStr]}] end]
        # Look for newRefdes within next 200 chars (same JSON object)
        set chunk [string range $afterMatch 0 199]
        if {[regexp {"newRefdes"[ \t]*:[ \t]*"([^"]+)"} $chunk _ newRef]} {
            dict set changeMap $oldRef $newRef
        }
        set remaining [string range $remaining [expr {$matchPos + 1}] end]
    }

    # Also try alternate key order: newRefdes before refdes
    set remaining $paramsJson
    while {[regexp {"newRefdes"[ \t]*:[ \t]*"([^"]+)"} $remaining matchStr newRef]} {
        set matchPos [string first $matchStr $remaining]
        set afterMatch [string range $remaining [expr {$matchPos + [string length $matchStr]}] end]
        set chunk [string range $afterMatch 0 199]
        if {[regexp {"refdes"[ \t]*:[ \t]*"([^"]+)"} $chunk _ oldRef]} {
            if {![dict exists $changeMap $oldRef]} {
                dict set changeMap $oldRef $newRef
            }
        }
        set remaining [string range $remaining [expr {$matchPos + 1}] end]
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
        set designObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
        if {[::BoomFlowCapture::isNullLike $designObj]} {
            error "Unable to resolve active design object."
        }

        # Collect all parts from all pages (reuse same traversal as getBomData)
        set allPartObjs {}

        set schematicObjs [::BoomFlowCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewSchematicsIter NewSchematicIter NewViewsIter NewViewIter NewRootOccurrencesIter NewRootOccurrenceIter} \
            {NextSchematic NextView NextRootOccurrence NextOccurrence Next} \
            "reannotate-schematics" \
        ]

        # Design-level pages
        set designPageObjs [::BoomFlowCapture::collectIteratorItems \
            $designObj \
            $status \
            {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter} \
            {NextPage NextSheet NextView Next} \
            "reannotate-design-pages" \
        ]
        foreach pageObj $designPageObjs {
            set pagePartObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "reannotate-design-page-parts"]
            foreach p $pagePartObjs {
                ::BoomFlowCapture::appendUniqueObject allPartObjs $p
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
            set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "reannotate-schematic-parts"]
            foreach p $schematicPartObjs {
                ::BoomFlowCapture::appendUniqueObject allPartObjs $p
            }

            set pageObjs [::BoomFlowCapture::collectIteratorItems \
                $schematicObj \
                $status \
                {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter NewSchematicPagesIter NewSchematicPageIter} \
                {NextPage NextSheet NextView NextSchematicPage Next} \
                "reannotate-schematic-pages" \
            ]

            foreach pageObj $pageObjs {
                set partObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "reannotate-schematic-page-parts"]
                foreach p $partObjs {
                    ::BoomFlowCapture::appendUniqueObject allPartObjs $p
                }
            }
        }

        # Design-level fallback
        if {[llength $allPartObjs] == 0} {
            set designPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $designObj $status "reannotate-design-parts"]
            set expandedPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $designPartObjs $status "reannotate-expand"]
            foreach p $expandedPartObjs {
                ::BoomFlowCapture::appendUniqueObject allPartObjs $p
            }
        }

        ::BoomFlowCapture::log "reannotate: found [llength $allPartObjs] part objects, matching against $totalItems change items"

        # Apply changes
        foreach partObj $allPartObjs {
            set currentRefdes [::BoomFlowCapture::resolvePartRefdes $partObj]
            if {$currentRefdes eq ""} {
                continue
            }

            if {![dict exists $changeMap $currentRefdes]} {
                continue
            }

            set newRefdes [dict get $changeMap $currentRefdes]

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

proc ::BoomFlowCapture::parseRequest {line} {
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

# ── Place component from library ──
# Receives olbPath and partNumber via JSON params.
# Adds the .olb library and places the part in the active schematic page.
proc ::BoomFlowCapture::placeFromLibrary {paramsJson} {
    set olbPath ""
    set partNumber ""

    if {[regexp {"olbPath"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $paramsJson _ val]} {
        set olbPath $val
    }
    if {[regexp {"partNumber"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $paramsJson _ val]} {
        set partNumber $val
    }

    if {$olbPath eq ""} {
        error "olbPath is required"
    }
    if {$partNumber eq ""} {
        error "partNumber is required"
    }

    # Normalize path separators for Tcl
    regsub -all {\\} $olbPath "/" olbPath

    # Verify the .olb file exists
    if {![file exists $olbPath]} {
        error "OLB file not found: $olbPath"
    }

    ::BoomFlowCapture::debugLog "placeFromLibrary: olb=$olbPath part=$partNumber"

    set placed 0
    set resultMsg ""

    set rc [catch {
        # Use PlaceNew for interactive placement (part follows cursor).
        # PlaceNew blocks until the user clicks to place or presses Escape.
        if {[llength [info commands PlaceNew]] > 0} {
            ::BoomFlowCapture::debugLog "placeFromLibrary: PlaceNew interactive – $olbPath $partNumber"
            set placeResult [PlaceNew $olbPath $partNumber]
            if {$placeResult} {
                set placed 1
                set resultMsg "Part placed interactively."
            } else {
                set resultMsg "Placement cancelled by user."
            }
        } elseif {[llength [info commands PlacePart]] > 0} {
            # Fallback: non-interactive placement at page center
            ::BoomFlowCapture::debugLog "placeFromLibrary: PlaceNew not available, falling back to PlacePart"
            set placeX 4
            set placeY 3
            PlacePart $placeX $placeY $olbPath $partNumber "" 0
            set placed 1
            set resultMsg "Part placed at ($placeX, $placeY) (non-interactive fallback)."
        } else {
            error "Neither PlaceNew nor PlacePart commands are available."
        }
    } errMsg]

    if {$rc != 0} {
        error "placeFromLibrary failed: $errMsg"
    }

    set escapedMsg [::BoomFlowCapture::jsonEscape $resultMsg]
    set escapedPart [::BoomFlowCapture::jsonEscape $partNumber]
    set escapedPath [::BoomFlowCapture::jsonEscape $olbPath]
    return "{\"placed\":true,\"partNumber\":\"$escapedPart\",\"olbPath\":\"$escapedPath\",\"message\":\"$escapedMsg\"}"
}

# ── Create symbol (.olb) from pin definitions ──
# Receives partName, outputPath, packageType, pinCount, and pins array via JSON params.
# Tries DBO API first, falls back to spreadsheet XML import.
proc ::BoomFlowCapture::createSymbolInLib {paramsJson} {
    # Parse parameters
    set partName ""
    set outputPath ""
    set packageType ""
    set pinCount 0
    set pinsJson "\[\]"

    if {[regexp {"partName"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $paramsJson _ val]} {
        set partName $val
    }
    if {[regexp {"outputPath"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $paramsJson _ val]} {
        set outputPath $val
    }
    if {[regexp {"packageType"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $paramsJson _ val]} {
        set packageType $val
    }
    if {[regexp {"pinCount"[ \t\r\n]*:[ \t\r\n]*([0-9]+)} $paramsJson _ val]} {
        set pinCount $val
    }
    # Extract pins array
    if {[regexp {"pins"[ \t\r\n]*:[ \t\r\n]*\[([^\]]*)\]} $paramsJson _ val]} {
        set pinsJson "\[$val\]"
    }

    # Validate
    if {$partName eq ""} { error "partName is required" }
    if {$outputPath eq ""} { error "outputPath is required" }

    # Normalize path
    regsub -all {\\} $outputPath "/" outputPath

    # Ensure output directory exists
    file mkdir $outputPath

    set olbPath [file join $outputPath "${partName}.olb"]

    # Parse individual pins from JSON
    set pins [list]
    set pinPattern {"pinNumber"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"[^}]*"pinName"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"[^}]*"pinFunction"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"[^}]*"side"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"}
    set searchStart 0
    while {[regexp -start $searchStart -indices $pinPattern $pinsJson matchRange n1 n2 n3 n4]} {
        set pinNumber [string range $pinsJson [lindex $n1 0] [lindex $n1 1]]
        set pinName [string range $pinsJson [lindex $n2 0] [lindex $n2 1]]
        set pinFunction [string range $pinsJson [lindex $n3 0] [lindex $n3 1]]
        set pinSide [string range $pinsJson [lindex $n4 0] [lindex $n4 1]]
        lappend pins [list $pinNumber $pinName $pinFunction $pinSide]
        set searchStart [expr {[lindex $matchRange 1] + 1}]
    }

    # Also try alternate JSON pin field order (pinName before pinNumber)
    if {[llength $pins] == 0} {
        set pinPattern2 {"pinName"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"[^}]*"pinNumber"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"[^}]*"pinFunction"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"[^}]*"side"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"}
        set searchStart 0
        while {[regexp -start $searchStart -indices $pinPattern2 $pinsJson matchRange n1 n2 n3 n4]} {
            set pinName [string range $pinsJson [lindex $n1 0] [lindex $n1 1]]
            set pinNumber [string range $pinsJson [lindex $n2 0] [lindex $n2 1]]
            set pinFunction [string range $pinsJson [lindex $n3 0] [lindex $n3 1]]
            set pinSide [string range $pinsJson [lindex $n4 0] [lindex $n4 1]]
            lappend pins [list $pinNumber $pinName $pinFunction $pinSide]
            set searchStart [expr {[lindex $matchRange 1] + 1}]
        }
    }

    if {[llength $pins] == 0 && $pinCount > 0} {
        error "Could not parse pins from JSON"
    }

    ::BoomFlowCapture::log "createSymbol: part=$partName pins=[llength $pins] output=$olbPath"

    # Try DBO API approach first
    set rc [catch {
        ::BoomFlowCapture::createSymbolViaDbo $partName $olbPath $pins $packageType
    } errMsg]

    if {$rc != 0} {
        ::BoomFlowCapture::log "DBO approach failed: $errMsg, trying spreadsheet XML approach..."
        # Fallback: generate spreadsheet XML and import
        set rc2 [catch {
            ::BoomFlowCapture::createSymbolViaSpreadsheet $partName $olbPath $pins $packageType
        } errMsg2]

        if {$rc2 != 0} {
            error "Symbol creation failed. DBO error: $errMsg. Spreadsheet error: $errMsg2"
        }
    }

    set escapedPath [::BoomFlowCapture::jsonEscape $olbPath]
    set escapedPart [::BoomFlowCapture::jsonEscape $partName]
    return "{\"ok\":true,\"filePath\":\"$escapedPath\",\"partName\":\"$escapedPart\",\"pinCount\":[llength $pins]}"
}

# Map pin function string to Capture DBO pin type enum.
# 0=INPUT, 1=OUTPUT, 2=BIDIRECTIONAL, 3=POWER, 4=PASSIVE,
# 5=OPEN_COLLECTOR, 6=OPEN_EMITTER, 7=NO_CONNECT
proc ::BoomFlowCapture::mapPinType {pinFunction} {
    switch -exact -- $pinFunction {
        "INPUT"          { return 0 }
        "OUTPUT"         { return 1 }
        "BIDIRECTIONAL"  { return 2 }
        "IO"             { return 2 }
        "VCC"            { return 3 }
        "GND"            { return 3 }
        "POWER"          { return 3 }
        "PASSIVE"        { return 4 }
        "OPEN_COLLECTOR" { return 5 }
        "OPEN_EMITTER"   { return 6 }
        "NC"             { return 7 }
        default          { return 2 }
    }
}

# Map pin function string to human-readable Capture pin type for spreadsheet import.
proc ::BoomFlowCapture::mapPinTypeString {pinFunction} {
    switch -exact -- $pinFunction {
        "INPUT"          { return "Input" }
        "OUTPUT"         { return "Output" }
        "BIDIRECTIONAL"  { return "Bidirectional" }
        "IO"             { return "Bidirectional" }
        "VCC"            { return "Power" }
        "GND"            { return "Power" }
        "POWER"          { return "Power" }
        "PASSIVE"        { return "Passive" }
        "OPEN_COLLECTOR" { return "Open Collector" }
        "OPEN_EMITTER"   { return "Open Emitter" }
        "NC"             { return "No Connect" }
        default          { return "Bidirectional" }
    }
}

# Create symbol via DBO API (primary approach).
proc ::BoomFlowCapture::createSymbolViaDbo {partName olbPath pins packageType} {
    set lSession $::DboSession_s_pDboSession
    DboSession -this $lSession
    set lStatus [DboState]

    # Delete existing file if present
    if {[file exists $olbPath]} {
        file delete $olbPath
    }

    # Create new library
    set lLibPath [DboTclHelper_sMakeCString $olbPath]
    set lLib [$lSession NewLib $lLibPath $lStatus]
    if {[$lStatus Value] != 0} {
        error "Failed to create library: status=[$lStatus Value]"
    }

    # Create cell
    set lCellName [DboTclHelper_sMakeCString $partName]
    set lCell [$lLib NewCell $lCellName $lStatus]

    # Create Normal view
    set lViewName [DboTclHelper_sMakeCString "Normal"]
    set lView [$lCell NewCellView $lViewName 0 $lStatus]

    # Classify pins by side
    set leftPins [list]
    set rightPins [list]
    set topPins [list]
    set bottomPins [list]

    foreach pin $pins {
        lassign $pin pinNumber pinName pinFunction pinSide
        switch $pinSide {
            "left"   { lappend leftPins $pin }
            "right"  { lappend rightPins $pin }
            "top"    { lappend topPins $pin }
            "bottom" { lappend bottomPins $pin }
            default  { lappend leftPins $pin }
        }
    }

    set maxVertical [expr {max([llength $leftPins], [llength $rightPins])}]
    set maxHorizontal [expr {max([llength $topPins], [llength $bottomPins])}]
    set pinSpacing 100

    # Body dimensions
    set bodyHeight [expr {($maxVertical + 1) * $pinSpacing}]
    set bodyWidth [expr {max(($maxHorizontal + 1) * $pinSpacing, 400)}]
    if {$bodyHeight < 200} { set bodyHeight 200 }

    # Body rectangle coordinates (centered)
    set x1 [expr {-$bodyWidth / 2}]
    set y1 [expr {-$bodyHeight / 2}]
    set x2 [expr {$bodyWidth / 2}]
    set y2 [expr {$bodyHeight / 2}]

    # Place left pins
    set yPos [expr {$y2 - $pinSpacing}]
    foreach pin $leftPins {
        lassign $pin pinNumber pinName pinFunction pinSide
        set pinType [::BoomFlowCapture::mapPinType $pinFunction]
        set lPinName [DboTclHelper_sMakeCString $pinName]
        set lPinNum [DboTclHelper_sMakeCString $pinNumber]
        $lView NewPin $lPinName $lPinNum $pinType 0 [expr {$x1 - $pinSpacing}] $yPos 0 $lStatus
        set yPos [expr {$yPos - $pinSpacing}]
    }

    # Place right pins
    set yPos [expr {$y2 - $pinSpacing}]
    foreach pin $rightPins {
        lassign $pin pinNumber pinName pinFunction pinSide
        set pinType [::BoomFlowCapture::mapPinType $pinFunction]
        set lPinName [DboTclHelper_sMakeCString $pinName]
        set lPinNum [DboTclHelper_sMakeCString $pinNumber]
        $lView NewPin $lPinName $lPinNum $pinType 0 [expr {$x2 + $pinSpacing}] $yPos 1 $lStatus
        set yPos [expr {$yPos - $pinSpacing}]
    }

    # Place top pins
    set xPos [expr {$x1 + $pinSpacing}]
    foreach pin $topPins {
        lassign $pin pinNumber pinName pinFunction pinSide
        set pinType [::BoomFlowCapture::mapPinType $pinFunction]
        set lPinName [DboTclHelper_sMakeCString $pinName]
        set lPinNum [DboTclHelper_sMakeCString $pinNumber]
        $lView NewPin $lPinName $lPinNum $pinType 0 $xPos [expr {$y2 + $pinSpacing}] 2 $lStatus
        set xPos [expr {$xPos + $pinSpacing}]
    }

    # Place bottom pins
    set xPos [expr {$x1 + $pinSpacing}]
    foreach pin $bottomPins {
        lassign $pin pinNumber pinName pinFunction pinSide
        set pinType [::BoomFlowCapture::mapPinType $pinFunction]
        set lPinName [DboTclHelper_sMakeCString $pinName]
        set lPinNum [DboTclHelper_sMakeCString $pinNumber]
        $lView NewPin $lPinName $lPinNum $pinType 0 $xPos [expr {$y1 - $pinSpacing}] 3 $lStatus
        set xPos [expr {$xPos + $pinSpacing}]
    }

    # Draw body rectangle
    $lView NewRect $x1 $y1 $x2 $y2 $lStatus

    # Save and close
    $lLib Save $lStatus
    $lLib Close $lStatus

    ::BoomFlowCapture::log "Symbol created via DBO: $olbPath"
}

# Fallback: generate spreadsheet TSV and attempt import via capCreateSymbolFromSpreadsheetXML.
proc ::BoomFlowCapture::createSymbolViaSpreadsheet {partName olbPath pins packageType} {
    set tsvPath [file join [file dirname $olbPath] "${partName}_pins.tsv"]
    set fd [open $tsvPath w]
    puts $fd "Number\tName\tType\tShape\tPosition\tSection"
    foreach pin $pins {
        lassign $pin pinNumber pinName pinFunction pinSide
        set capType [::BoomFlowCapture::mapPinTypeString $pinFunction]
        set shape "LINE"
        set position $pinSide
        puts $fd "$pinNumber\t$pinName\t$capType\t$shape\t$position\t1"
    }
    close $fd

    # Try capCreateSymbolFromSpreadsheetXML if available
    if {[llength [info commands capCreateSymbolFromSpreadsheetXML]] > 0} {
        capCreateSymbolFromSpreadsheetXML $tsvPath $olbPath $partName
        ::BoomFlowCapture::log "Symbol created via spreadsheet XML: $olbPath"
    } else {
        error "DBO NewLib not available and capCreateSymbolFromSpreadsheetXML not found. Pin data saved to $tsvPath for manual import."
    }
}

proc ::BoomFlowCapture::dispatchCommand {id command paramsJson} {
    switch -exact -- $command {
        "ping" {
            set currentPort 0
            if {[info exists ::BoomFlowCapture::bridgePort]} {
                set currentPort $::BoomFlowCapture::bridgePort
            }
            return [::BoomFlowCapture::buildOkResponse $id "{\"pong\":true,\"bridge\":\"boomflow-capture-bridge\",\"port\":$currentPort}"]
        }
        "getBomData" {
            set resultJson [::BoomFlowCapture::getBomDataResultJson $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "exportBom" {
            set resultJson "{\"exported\":false,\"message\":\"MVP placeholder. Export will be implemented next.\",\"params\":$paramsJson}"
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "reannotate" {
            set resultJson [::BoomFlowCapture::reannotateRefdes $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "placeFromLibrary" {
            set resultJson [::BoomFlowCapture::placeFromLibrary $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "createSymbol" {
            set resultJson [::BoomFlowCapture::createSymbolInLib $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        default {
            return [::BoomFlowCapture::buildErrorResponse $id "UNKNOWN_COMMAND" "Unknown command: $command"]
        }
    }
}

variable ::BoomFlowCapture::hmacKey "boomflow-bridge-hmac-v1-9f3a7c2e8d1b"
variable ::BoomFlowCapture::clientAuth

proc ::BoomFlowCapture::generateChallenge {} {
    set hex ""
    for {set i 0} {$i < 32} {incr i} {
        append hex [format "%02x" [expr {int(rand() * 256)}]]
    }
    return $hex
}

proc ::BoomFlowCapture::computeHmac {challenge} {
    variable hmacKey
    # Use the sha2 package if available, otherwise fall back to simple verification
    if {[catch {package require sha256}] == 0} {
        return [::sha2::hmac -hex -key $hmacKey $challenge]
    }
    # Fallback: try Tcllib sha256 with alternate namespace
    if {[llength [info commands ::sha2::hmac]] > 0} {
        return [::sha2::hmac -hex -key $hmacKey $challenge]
    }
    # Last resort: skip HMAC verification (accept any hmac field)
    return ""
}

proc ::BoomFlowCapture::handleClient {sock} {
    variable clientAuth

    if {[eof $sock]} {
        catch {dict unset clientAuth $sock}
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

    # Check authentication state
    set authenticated 0
    set challenge ""
    if {[info exists clientAuth] && [dict exists $clientAuth $sock]} {
        set authInfo [dict get $clientAuth $sock]
        set authenticated [dict get $authInfo authenticated]
        set challenge [dict get $authInfo challenge]
    }

    if {!$authenticated} {
        # First message from client should contain hmac field
        set clientHmac ""
        if {[regexp {"hmac"[ \t]*:[ \t]*"([^"]+)"} $line _ hmacMatch]} {
            set clientHmac $hmacMatch
        }

        set expectedHmac [::BoomFlowCapture::computeHmac $challenge]
        # Verify HMAC (if server can compute it; empty expectedHmac = skip check)
        if {$expectedHmac ne "" && $clientHmac ne $expectedHmac} {
            set response [::BoomFlowCapture::buildErrorResponse "auth" "AUTH_FAILED" "HMAC verification failed."]
            set response [string map [list "\n" "" "\r" ""] $response]
            puts $sock $response
            flush $sock
            catch {dict unset clientAuth $sock}
            catch {close $sock}
            return
        }

        # Mark as authenticated
        dict set clientAuth $sock [dict create authenticated 1 challenge $challenge]
    }

    # Process the actual command
    set request [::BoomFlowCapture::parseRequest $line]
    set id [dict get $request id]
    set command [dict get $request command]
    set paramsJson [dict get $request paramsJson]

    if {$id eq ""} {
        set response [::BoomFlowCapture::buildErrorResponse "unknown" "INVALID_REQUEST" "Missing request id"]
    } elseif {$command eq ""} {
        set response [::BoomFlowCapture::buildErrorResponse $id "INVALID_REQUEST" "Missing command"]
    } else {
        set response [::BoomFlowCapture::dispatchCommand $id $command $paramsJson]
    }

    # Sanitize: ensure response has no embedded newlines (would break line-delimited protocol)
    set response [string map [list "\n" "" "\r" ""] $response]
    ::BoomFlowCapture::debugLog "Response length: [string length $response] chars for command=$command"
    puts $sock $response
    flush $sock
}

proc ::BoomFlowCapture::acceptClient {sock addr port} {
    variable clientAuth

    fconfigure $sock -buffering line -translation lf -encoding utf-8

    # Generate and send challenge for HMAC authentication
    set challenge [::BoomFlowCapture::generateChallenge]
    if {![info exists clientAuth]} {
        set clientAuth [dict create]
    }
    dict set clientAuth $sock [dict create authenticated 0 challenge $challenge]

    set challengeJson [format "{\"challenge\":\"%s\"}" [::BoomFlowCapture::jsonEscape $challenge]]
    puts $sock $challengeJson
    flush $sock

    fileevent $sock readable [list ::BoomFlowCapture::handleClient $sock]
}

proc ::BoomFlowCapture::stopBridge {} {
    variable bridgeServer
    variable started

    if {$bridgeServer ne ""} {
        catch {close $bridgeServer}
        set bridgeServer ""
    }
    set started 0
    ::BoomFlowCapture::log "stopped"
}

proc ::BoomFlowCapture::startBridge {{port 8331}} {
    variable bridgePort
    variable bridgeServer
    variable started

    if {$started} {
        ::BoomFlowCapture::log "already running on port $bridgePort"
        return $bridgePort
    }

    set bridgePort $port
    set rc [catch {socket -server ::BoomFlowCapture::acceptClient $bridgePort} serverOrError]
    if {$rc != 0} {
        return -code error "failed to listen on port $bridgePort: $serverOrError"
    }
    set bridgeServer $serverOrError
    set started 1
    ::BoomFlowCapture::log "started on port $bridgePort"
    return $bridgePort
}

# Auto-start on source for MVP workflow.
if {![info exists ::BoomFlowCapture::started] || !$::BoomFlowCapture::started} {
    set rc [catch {::BoomFlowCapture::startBridge 8331} err]
    if {$rc != 0} {
        ::BoomFlowCapture::log "start failed: $err"
    }
}
