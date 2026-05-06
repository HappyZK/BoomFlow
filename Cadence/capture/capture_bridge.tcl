# BoomFlow Capture Bridge (MVP)
# Usage in OrCAD Capture Command Window:
#   source ".../Cadence/capture/capture_bridge.tcl"
# This starts a TCP server (default 8330).

namespace eval ::BoomFlowCapture {
    variable bridgePort 8330
    variable bridgeServer ""
    variable started 0
    variable verbose 0
    variable partPropsCache [dict create]
    variable scriptDir ""
    variable scriptPath ""
    variable offpageLibPath ""
    set _scriptPath [info script]
    if {$_scriptPath ne ""} {
        set scriptPath [file normalize $_scriptPath]
        # Strip Windows extended-length path prefix (//?/ or \\?\)
        if {[string match "//?/*" $scriptPath]} {
            set scriptPath [string range $scriptPath 4 end]
        } elseif {[string match "\\\\?\\*" $scriptPath]} {
            set scriptPath [string range $scriptPath 4 end]
        }
        set scriptDir [file dirname $scriptPath]
    }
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

proc ::BoomFlowCapture::normalizeSchematicObject {obj status} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return ""
    }

    set candidateObjs {}
    ::BoomFlowCapture::appendUniqueObject candidateObjs $obj

    foreach castCommand {DboViewToDboSchematic DboInstOccMapperToDboSchematic} {
        if {[llength [info commands $castCommand]] == 0} {
            continue
        }
        if {[catch {set candidate [$castCommand $obj]}] == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
            ::BoomFlowCapture::appendUniqueObject candidateObjs $candidate
        }
    }

    foreach candidate $candidateObjs {
        set className [::BoomFlowCapture::getDboClassName $candidate]
        if {$className eq "DboSchematic"} {
            return $candidate
        }

        lassign [::BoomFlowCapture::invokeMethod $candidate NewPagesIter [list $status]] rc iterObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $iterObj]} {
            catch {delete_DboSchematicPagesIter $iterObj}
            return $candidate
        }
    }

    return ""
}

proc ::BoomFlowCapture::collectDesignSchematicObjects {designObj status {debugLabel ""}} {
    set schematicObjs {}

    # Official Capture flow: design NewViewsIter(..., IterDefs_SCHEMATICS)
    # returns DboView objects that must be cast to DboSchematic.
    if {[info exists ::IterDefs_SCHEMATICS]} {
        lassign [::BoomFlowCapture::invokeMethod $designObj NewViewsIter [list $status $::IterDefs_SCHEMATICS]] rc iterObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $iterObj]} {
            set viewCount 0
            while {1} {
                lassign [::BoomFlowCapture::invokeMethod $iterObj NextView [list $status]] nextRc viewObj
                if {$nextRc != 0 || [::BoomFlowCapture::isNullLike $viewObj]} {
                    break
                }
                set schematicObj [::BoomFlowCapture::normalizeSchematicObject $viewObj $status]
                if {![::BoomFlowCapture::isNullLike $schematicObj]} {
                    ::BoomFlowCapture::appendUniqueObject schematicObjs $schematicObj
                }
                incr viewCount
            }
            catch {delete_DboLibViewsIter $iterObj}
            if {$debugLabel ne ""} {
                ::BoomFlowCapture::debugLog "collectSchematics($debugLabel): NewViewsIter(SCHEMATICS) views=$viewCount schematics=[llength $schematicObjs]"
            }
        }
    }

    foreach obj [::BoomFlowCapture::collectIteratorItemsAll \
        $designObj \
        $status \
        {NewSchematicsIter NewSchematicIter NewViewsIter NewViewIter NewRootOccurrencesIter NewRootOccurrenceIter} \
        {NextSchematic NextView NextRootOccurrence NextOccurrence Next} \
        $debugLabel \
    ] {
        set schematicObj [::BoomFlowCapture::normalizeSchematicObject $obj $status]
        if {![::BoomFlowCapture::isNullLike $schematicObj]} {
            ::BoomFlowCapture::appendUniqueObject schematicObjs $schematicObj
        }
    }

    return $schematicObjs
}

proc ::BoomFlowCapture::collectSchematicPageObjects {schematicObj status {debugLabel ""}} {
    set normalizedSchematic [::BoomFlowCapture::normalizeSchematicObject $schematicObj $status]
    if {[::BoomFlowCapture::isNullLike $normalizedSchematic]} {
        return {}
    }

    # Some sessions lazy-load pages; this is harmless when pages are already loaded.
    catch {::BoomFlowCapture::invokeMethodWithOptionalStatus $normalizedSchematic ReadAllPages $status}

    return [::BoomFlowCapture::collectIteratorItemsAll \
        $normalizedSchematic \
        $status \
        {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter NewSchematicPagesIter NewSchematicPageIter} \
        {NextPage NextSheet NextView NextSchematicPage Next} \
        $debugLabel \
    ]
}

proc ::BoomFlowCapture::getPartObjectsFromPage {pageObj status {debugLabel ""}} {
    set partObjs {}
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return $partObjs
    }

    foreach createArgs [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $pageObj NewPartInstsIter $createArgs] createRc iterObj
        if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
            continue
        }

        set usedNextMethod ""
        while {1} {
            set hasNext 0
            set nextObj ""
            foreach nextArgs [list [list $status] [list]] {
                lassign [::BoomFlowCapture::invokeMethod $iterObj NextPartInst $nextArgs] nextRc candidate
                if {$nextRc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    set hasNext 1
                    set nextObj $candidate
                    set usedNextMethod "NextPartInst"
                    break
                }
            }

            if {!$hasNext || [::BoomFlowCapture::isNullLike $nextObj]} {
                break
            }

            set normalizedObj [::BoomFlowCapture::normalizeBomCandidateObject $nextObj $status]
            if {[::BoomFlowCapture::isNullLike $normalizedObj]} {
                set normalizedObj $nextObj
            }
            set objClass [::BoomFlowCapture::getDboClassName $normalizedObj]
            if {[::BoomFlowCapture::isDefinitionObjectClass $objClass]} {
                continue
            }
            if {![::BoomFlowCapture::isLikelyBomObjectClass $objClass]} {
                continue
            }
            ::BoomFlowCapture::appendUniqueObject partObjs $normalizedObj
        }

        catch {delete_DboPagePartInstsIter $iterObj}
        if {$debugLabel ne ""} {
            ::BoomFlowCapture::debugLog "collectPageParts($debugLabel): [llength $partObjs] items (next=$usedNextMethod)"
        }
        if {[llength $partObjs] > 0} {
            return $partObjs
        }
    }

    if {$debugLabel ne ""} {
        ::BoomFlowCapture::debugLog "collectPageParts($debugLabel): no page part iterator found"
    }
    return $partObjs
}

proc ::BoomFlowCapture::getRootSchematicObject {designObj status} {
    foreach method {GetRootSchematic GetRootView GetSchematic GetRoot} {
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $designObj $method $status] rc candidate
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
            set schematicObj [::BoomFlowCapture::normalizeSchematicObject $candidate $status]
            if {![::BoomFlowCapture::isNullLike $schematicObj]} {
                set schematicName [::BoomFlowCapture::tryGetObjectName $schematicObj]
                if {[::BoomFlowCapture::isBackupLikeSchematicName $schematicName]} {
                    continue
                }
                return $schematicObj
            }
        }
    }

    return ""
}

proc ::BoomFlowCapture::isBackupLikeSchematicName {schematicName} {
    set name [string trim "$schematicName"]
    if {$name eq ""} {
        return 0
    }
    return [expr {[regexp -nocase "(backup|bak|\u5907\u4efd|\u526f\u672c|copy)" $name] ? 1 : 0}]
}

proc ::BoomFlowCapture::filterSchematicsToRoot {designObj schematicObjs status {debugLabel ""}} {
    set rootSchematicObj [::BoomFlowCapture::getRootSchematicObject $designObj $status]
    if {![::BoomFlowCapture::isNullLike $rootSchematicObj]} {
        if {$debugLabel ne ""} {
            set rootName [::BoomFlowCapture::tryGetObjectName $rootSchematicObj]
            ::BoomFlowCapture::debugLog "filterSchematics($debugLabel): using root schematic $rootName"
        }
        return [list $rootSchematicObj]
    }

    set nonBackupSchematics {}
    foreach schematicObj $schematicObjs {
        set schematicName [::BoomFlowCapture::tryGetObjectName $schematicObj]
        if {[::BoomFlowCapture::isBackupLikeSchematicName $schematicName]} {
            continue
        }
        lappend nonBackupSchematics $schematicObj
    }
    if {[llength $nonBackupSchematics] > 0} {
        if {$debugLabel ne "" && [llength $nonBackupSchematics] != [llength $schematicObjs]} {
            ::BoomFlowCapture::debugLog "filterSchematics($debugLabel): no root schematic found; ignored backup-like schematic(s)"
        }
        return $nonBackupSchematics
    }

    return $schematicObjs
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

proc ::BoomFlowCapture::buildObjectMap {objList} {
    set objMap [dict create]
    foreach obj $objList {
        set key [string trim "$obj"]
        if {$key eq ""} {
            continue
        }
        dict set objMap $key $obj
    }
    return $objMap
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

proc ::BoomFlowCapture::isMoreSpecificPageName {currentPageName nextPageName} {
    set current [string trim "$currentPageName"]
    set next [string trim "$nextPageName"]
    if {$next eq "" || $next eq "Unknown Page"} {
        return 0
    }
    if {$current eq "" || $current eq "Unknown Page"} {
        return 1
    }
    if {[string equal -nocase $current $next]} {
        return 0
    }
    if {[string first "/" $next] >= 0 && [string first "/" $current] < 0} {
        return 1
    }
    if {[string length $next] > [string length $current] && [string equal -nocase [string range $next 0 [expr {[string length $current] - 1}]] $current]} {
        set sepChar [string index $next [string length $current]]
        if {$sepChar in {":" "/" "\\"}} {
            return 1
        }
    }
    return 0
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
            set currentPageName [dict get $partPageMap $key]
            if {[::BoomFlowCapture::isMoreSpecificPageName $currentPageName $pageName]} {
                dict set partPageMap $key $pageName
            }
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

proc ::BoomFlowCapture::getPartObjectsFromContainer {containerObj status {debugLabel ""} {allowAncestorExpansion 1} {allowDefinitionExpansion 1}} {
    if {$allowAncestorExpansion} {
        set containers [::BoomFlowCapture::expandPartContainerCandidates $containerObj $status]
    } else {
        set containers [list $containerObj]
    }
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

    if {$allowDefinitionExpansion} {
        set expandedPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $rawPartObjs $status "${debugLabel}-expand-all"]
    } else {
        set expandedPartObjs $rawPartObjs
    }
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

proc ::BoomFlowCapture::isSchematicLikeName {name} {
    set text [string trim "$name"]
    if {$text eq ""} {
        return 0
    }
    return [expr {[regexp -nocase {^(SCHEMATIC|ROOT|MAIN)[A-Za-z0-9_ -]*$} $text] ? 1 : 0}]
}

proc ::BoomFlowCapture::composeSchematicPageName {schematicName pageName} {
    set schematic [string trim "$schematicName"]
    set page [string trim "$pageName"]
    regsub -all {\\} $page "/" page

    set lastSlashIdx [string last "/" $page]
    if {$lastSlashIdx > 0} {
        set prefixPart [string trim [string range $page 0 [expr {$lastSlashIdx - 1}]]]
        set suffixPart [string trim [string range $page [expr {$lastSlashIdx + 1}] end]]
        if {$schematic eq "" && [::BoomFlowCapture::isSchematicLikeName $suffixPart] && ![::BoomFlowCapture::isSchematicLikeName $prefixPart]} {
            return "$suffixPart/$prefixPart"
        }
    }

    if {$schematic eq "" || $schematic eq "Unknown Page"} {
        return $page
    }
    if {$page eq "" || $page eq "Unknown Page"} {
        return $schematic
    }
    if {[string equal -nocase $schematic $page]} {
        return $schematic
    }

    set trailingSuffix "/$schematic"
    if {[string length $page] > [string length $trailingSuffix] && [string equal -nocase [string range $page end-[expr {[string length $trailingSuffix] - 1}] end] $trailingSuffix]} {
        set page [string trim [string range $page 0 end-[string length $trailingSuffix]]]
        if {$page eq ""} {
            return $schematic
        }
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

    # If the caller already mapped the part from an actual schematic page,
    # trust that page. Part properties sometimes report reversed paths such as
    # "01 POWER/SCHEMATIC1", which should not override "SCHEMATIC1/01 POWER".
    if {[string first "/" $schematicName] >= 0} {
        return $schematicName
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

        # If a specific design path is requested, load that design;
        # otherwise fall back to the currently active design.
        set designPath [::BoomFlowCapture::jsonGetString $paramsJson designPath ""]
        set designObj ""
        if {$designPath ne ""} {
            set pathCString [::BoomFlowCapture::makeCString $designPath]
            foreach method {GetDesignAndSchematics GetDesign} {
                if {[catch {set designObj [$sessionObj $method $pathCString $status]}] == 0 && ![::BoomFlowCapture::isNullLike $designObj]} {
                    break
                }
                set designObj ""
            }
        }
        if {[::BoomFlowCapture::isNullLike $designObj]} {
            set designObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
        }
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

        set schematicObjs [::BoomFlowCapture::collectDesignSchematicObjects $designObj $status "design-schematics"]
        set schematicObjs [::BoomFlowCapture::filterSchematicsToRoot $designObj $schematicObjs $status "bom"]
        set schematicCount [llength $schematicObjs]

        # Phase 1: Try design-level pages only when no root/main schematic is available.
        if {[llength $schematicObjs] == 0} {
            set designPageObjs [::BoomFlowCapture::collectIteratorItemsAll \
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
                set pagePartObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "design-page-parts" 0 0]
                ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $pagePartObjs $pageName
            }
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

            # Phase 3: Some designs have sub-pages under schematics
            set pageObjs [::BoomFlowCapture::collectSchematicPageObjects $schematicObj $status "schematic-pages"]

            if {[llength $pageObjs] > 0} {
                set partCountBeforePages [llength $uniquePartObjs]
                foreach pageObj $pageObjs {
                    incr pageCount
                    set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
                    if {$pageName eq ""} {
                        set pageName $schematicName
                    }
                    set pageName [::BoomFlowCapture::composeSchematicPageName $schematicName $pageName]

                    set partObjs [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status "schematic-page-parts"]
                    ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $partObjs $pageName
                }
                if {[llength $pageObjs] <= 1 && [llength $uniquePartObjs] == $partCountBeforePages} {
                    set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "schematic-parts-page-fallback" 0]
                    set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
                    ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $schematicPartObjs $schematicName
                }
            } else {
                # Get parts directly from the schematic when the schematic itself is the page.
                set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "schematic-parts" 0 0]
                set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
                ::BoomFlowCapture::appendPartsWithPage uniquePartObjs partPageMap $schematicPartObjs $schematicName
            }
        }

        # Phase 4: Use design-level parts if nothing found from schematics/pages
        set designPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $designObj $status "design-parts"]
        set directDesignPartCount [llength $designPartObjs]
        set expandedDesignPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $designPartObjs $status "design-parts-expand"]
        set expandedDesignPartCount [llength $expandedDesignPartObjs]

        if {$pageCount > 1 && [llength $uniquePartObjs] > 0 && $expandedDesignPartCount > 0 && [llength $uniquePartObjs] >= $expandedDesignPartCount} {
            set mappedPages {}
            dict for {_ mappedPageName} $partPageMap {
                if {$mappedPageName eq "" || $mappedPageName eq "Unknown Page"} {
                    continue
                }
                if {[lsearch -exact $mappedPages $mappedPageName] < 0} {
                    lappend mappedPages $mappedPageName
                }
            }
            if {[llength $mappedPages] == 1} {
                ::BoomFlowCapture::log "getBomData: single-page mapping covered the full design; resolving pages from part ownership instead"
                foreach partObj $uniquePartObjs {
                    dict set partPageMap $partObj "Unknown Page"
                }
            }
        }

        if {[llength $uniquePartObjs] == 0 && [llength $expandedDesignPartObjs] > 0} {
            set designLevelFallbackPage "Unknown Page"
            if {$pageCount <= 1 && [llength $schematicNameList] == 1} {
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
            set pageRootName $pageName
            set slashIdx [string first "/" $pageRootName]
            if {$slashIdx >= 0} {
                set pageRootName [string range $pageRootName 0 [expr {$slashIdx - 1}]]
            }
            if {[::BoomFlowCapture::isBackupLikeSchematicName $pageRootName]} {
                continue
            }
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
            set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "reannotate-schematic-parts" 0]
            foreach p $schematicPartObjs {
                ::BoomFlowCapture::appendUniqueObject allPartObjs $p
            }

            set pageObjs [::BoomFlowCapture::collectSchematicPageObjects $schematicObj $status "reannotate-schematic-pages"]

            foreach pageObj $pageObjs {
                set partObjs [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status "reannotate-schematic-page-parts"]
                foreach p $partObjs {
                    ::BoomFlowCapture::appendUniqueObject allPartObjs $p
                }
            }
        }

        # Design-level fallback
        if {[llength $allPartObjs] == 0 && [llength $schematicObjs] == 0} {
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

proc ::BoomFlowCapture::jsonGetString {jsonText key {defaultValue ""}} {
    if {[regexp [format {"%s"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $key] $jsonText _ value]} {
        return [string trim "$value"]
    }
    return $defaultValue
}

proc ::BoomFlowCapture::jsonHasKey {jsonText key} {
    return [expr {[regexp [format {"%s"[ \t\r\n]*:} $key] $jsonText] ? 1 : 0}]
}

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

proc ::BoomFlowCapture::getObjectTypeValue {obj} {
    set status [::BoomFlowCapture::newDboState]
    foreach args [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $obj GetObjectType $args] rc value
        if {$rc == 0 && $value ne ""} {
            return $value
        }
    }
    return ""
}

proc ::BoomFlowCapture::objectTypeMatchesAny {obj constNames} {
    set objectType [::BoomFlowCapture::getObjectTypeValue $obj]
    if {$objectType eq ""} {
        return 0
    }
    foreach constName $constNames {
        if {![info exists ::$constName]} {
            continue
        }
        if {$objectType == [set ::$constName]} {
            return 1
        }
    }
    return 0
}

proc ::BoomFlowCapture::isDisplayPropObject {obj} {
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {DboBaseObject_DISPLAY_PROP}]} {
        return 1
    }
    return [expr {[regexp -nocase {DisplayProp} [::BoomFlowCapture::getDboClassName $obj]] ? 1 : 0}]
}

proc ::BoomFlowCapture::isAliasObject {obj} {
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {DboBaseObject_ALIAS}]} {
        return 1
    }
    return [expr {[regexp -nocase {Alias} [::BoomFlowCapture::getDboClassName $obj]] ? 1 : 0}]
}

proc ::BoomFlowCapture::isWireLikeObject {obj} {
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {
        DboBaseObject_WIRE
        DboBaseObject_WIRE_SCALAR
        DboBaseObject_WIRE_BUS
        DboBaseObject_WIRE_BUNDLE
    }]} {
        return 1
    }
    return [expr {[regexp -nocase {DboWire} [::BoomFlowCapture::getDboClassName $obj]] ? 1 : 0}]
}

proc ::BoomFlowCapture::isPortLikeObject {obj} {
    # DboPortInst* are component pins, not schematic ports — check first
    set className [::BoomFlowCapture::getDboClassName $obj]
    if {[regexp -nocase {^DboPortInst} $className]} {
        return 0
    }
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {
        DboBaseObject_PORT
        DboBaseObject_PORT_INSTANCE
        DboBaseObject_PORT_INSTANCE_SCALAR
        DboBaseObject_PORT_INSTANCE_BUS
    }]} {
        return 1
    }
    return [expr {[regexp -nocase {Port} $className] ? 1 : 0}]
}

proc ::BoomFlowCapture::isOffpageLikeObject {obj} {
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {DboBaseObject_OFF_PAGE_CONNECTOR}]} {
        return 1
    }
    return [expr {[regexp -nocase {OffPage} [::BoomFlowCapture::getDboClassName $obj]] ? 1 : 0}]
}

proc ::BoomFlowCapture::isPinLikeObject {obj} {
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {
        DboBaseObject_PIN
        DboBaseObject_PIN_INSTANCE
        DboBaseObject_PIN_SCALAR
        DboBaseObject_PIN_BUS
        DboBaseObject_PART_INST
        DboBaseObject_CONNECTOR
    }]} {
        return 1
    }
    set className [::BoomFlowCapture::getDboClassName $obj]
    if {$className eq ""} {
        return 0
    }
    # DboPortInst* are component pin instances (not schematic ports)
    if {[regexp -nocase {^DboPortInst} $className]} {
        return 1
    }
    return [expr {[regexp -nocase {(DboPartInstPin|DboPartInst$|DboPin|DboConnector)} $className] ? 1 : 0}]
}

proc ::BoomFlowCapture::normalizeSelectionObject {obj} {
    set currentObj $obj
    for {set depth 0} {$depth < 4} {incr depth} {
        if {![::BoomFlowCapture::isDisplayPropObject $currentObj] && ![::BoomFlowCapture::isAliasObject $currentObj]} {
            break
        }
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj GetOwner [::BoomFlowCapture::newDboState]] rc ownerObj
        if {$rc != 0 || [::BoomFlowCapture::isNullLike $ownerObj]} {
            break
        }
        set currentObj $ownerObj
    }
    return $currentObj
}

proc ::BoomFlowCapture::getActivePageObject {} {
    if {[llength [info commands GetActivePage]] > 0} {
        if {[catch {set pageObj [GetActivePage]}] == 0 && ![::BoomFlowCapture::isNullLike $pageObj]} {
            return $pageObj
        }
    }

    if {![info exists ::DboSession_s_pDboSession] || [::BoomFlowCapture::isNullLike $::DboSession_s_pDboSession]} {
        return ""
    }

    set sessionObj $::DboSession_s_pDboSession
    set status [::BoomFlowCapture::newDboState]
    foreach method {GetActivePage GetCurrentPage GetPage} {
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $sessionObj $method $status] rc pageObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $pageObj]} {
            return $pageObj
        }
    }
    return ""
}

proc ::BoomFlowCapture::getSelectedObjectsList {} {
    set selectedObjs {}
    if {[llength [info commands GetSelectedObjects]] == 0} {
        return $selectedObjs
    }
    if {[catch {set rawSelection [GetSelectedObjects]}] != 0} {
        return $selectedObjs
    }

    foreach selectedObj $rawSelection {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {[::BoomFlowCapture::isNullLike $baseObj]} {
            continue
        }
        ::BoomFlowCapture::appendUniqueObject selectedObjs $baseObj
    }
    return $selectedObjs
}

proc ::BoomFlowCapture::normalizeNetName {value} {
    set text [string trim "$value"]
    if {[::BoomFlowCapture::isNullLike $text]} {
        return ""
    }
    if {[::BoomFlowCapture::isDboHandleText $text]} {
        return ""
    }
    return $text
}

proc ::BoomFlowCapture::isLikelyAutoGeneratedNetName {value} {
    set text [string trim "$value"]
    if {$text eq ""} {
        return 1
    }
    if {[regexp -nocase {^(N|NET)[0-9_]+$} $text]} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::getObjectNetName {obj} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]
    set netName ""

    if {[::BoomFlowCapture::isPortLikeObject $baseObj] || [::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
        set netName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetName]]
    } elseif {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
        set wireName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetName]]
        set wireNetName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetNetName]]
        if {$wireName ne ""} {
            set netName $wireName
        } elseif {![::BoomFlowCapture::isLikelyAutoGeneratedNetName $wireNetName]} {
            set netName $wireNetName
        }
    }

    if {$netName ne ""} {
        return $netName
    }

    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetNet $status] rc netObj
    if {$rc == 0 && ![::BoomFlowCapture::isNullLike $netObj]} {
        foreach method {GetName GetNetName GetDisplayName} {
            set candidate [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $netObj $method]]
            if {$candidate eq ""} {
                continue
            }
            if {[::BoomFlowCapture::isWireLikeObject $baseObj] && [::BoomFlowCapture::isLikelyAutoGeneratedNetName $candidate]} {
                continue
            }
            return $candidate
        }
    }

    return ""
}

proc ::BoomFlowCapture::getSourceKindForObject {obj} {
    if {[::BoomFlowCapture::isWireLikeObject $obj]} {
        return "wire"
    }
    if {[::BoomFlowCapture::isPinLikeObject $obj]} {
        return "pin"
    }
    if {[::BoomFlowCapture::isPortLikeObject $obj]} {
        return "port"
    }
    if {[::BoomFlowCapture::isOffpageLikeObject $obj]} {
        return "offpage"
    }
    return "object"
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

proc ::BoomFlowCapture::registerNetSource {varName obj netName sourceKind} {
    upvar 1 $varName sourceMap
    if {$netName eq ""} {
        return
    }
    if {[dict exists $sourceMap $netName]} {
        set sourceInfo [dict get $sourceMap $netName]
        dict set sourceInfo objectCount [expr {[dict get $sourceInfo objectCount] + 1}]
        dict set sourceMap $netName $sourceInfo
        return
    }
    dict set sourceMap $netName [dict create \
        object $obj \
        sourceKind $sourceKind \
        objectCount 1 \
    ]
}

proc ::BoomFlowCapture::getPagePhysicalGranularity {pageObj} {
    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $pageObj GetPhysicalGranularity $status] rc granularity
    if {$rc == 0 && [catch {expr {double($granularity)}}] == 0} {
        return [expr {double($granularity)}]
    }
    return 1.0
}

proc ::BoomFlowCapture::docToUser {pageObj docValue} {
    set granularity [::BoomFlowCapture::getPagePhysicalGranularity $pageObj]
    if {$granularity == 0} {
        return $docValue
    }
    return [expr {double($docValue) / $granularity}]
}

proc ::BoomFlowCapture::userToDoc {pageObj userValue} {
    set granularity [::BoomFlowCapture::getPagePhysicalGranularity $pageObj]
    return [expr {double($userValue) * $granularity}]
}

proc ::BoomFlowCapture::snapToGrid {value {gridSize 10}} {
    return [expr {round(double($value) / $gridSize) * $gridSize}]
}

proc ::BoomFlowCapture::getPageUnitScale {pageObj} {
    # Returns a scale factor for wire/offset sizing based on page unit.
    # mm pages need ~3x larger values than inch pages for the same visual size.
    set granularity [::BoomFlowCapture::getPagePhysicalGranularity $pageObj]
    if {$granularity > 2.0} {
        # mm-based page (granularity ~3.937)
        return 3.0
    }
    # inch-based page (granularity ~1.0)
    return 1.0
}

proc ::BoomFlowCapture::getObjectBoundsDoc {obj} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]
    set status [::BoomFlowCapture::newDboState]

    if {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetStartPoint $status] rcStart startPoint
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetEndPoint $status] rcEnd endPoint
        if {$rcStart == 0 && $rcEnd == 0 && ![::BoomFlowCapture::isNullLike $startPoint] && ![::BoomFlowCapture::isNullLike $endPoint]} {
            set startX [DboTclHelper_sGetCPointX $startPoint]
            set startY [DboTclHelper_sGetCPointY $startPoint]
            set endX [DboTclHelper_sGetCPointX $endPoint]
            set endY [DboTclHelper_sGetCPointY $endPoint]
            return [list \
                [expr {$startX < $endX ? $startX : $endX}] \
                [expr {$startY < $endY ? $startY : $endY}] \
                [expr {$startX > $endX ? $startX : $endX}] \
                [expr {$startY > $endY ? $startY : $endY}] \
            ]
        }
    }

    lassign [::BoomFlowCapture::invokeMethod $baseObj GetBoundingBox [list]] rc bbox
    if {$rc == 0 && ![::BoomFlowCapture::isNullLike $bbox]} {
        set topLeft [DboTclHelper_sGetCRectTopLeft $bbox]
        set bottomRight [DboTclHelper_sGetCRectBottomRight $bbox]
        if {![::BoomFlowCapture::isNullLike $topLeft] && ![::BoomFlowCapture::isNullLike $bottomRight]} {
            return [list \
                [DboTclHelper_sGetCPointX $topLeft] \
                [DboTclHelper_sGetCPointY $topLeft] \
                [DboTclHelper_sGetCPointX $bottomRight] \
                [DboTclHelper_sGetCPointY $bottomRight] \
            ]
        }
    }

    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetLocation $status] rc location
    if {$rc == 0 && ![::BoomFlowCapture::isNullLike $location]} {
        set xVal [DboTclHelper_sGetCPointX $location]
        set yVal [DboTclHelper_sGetCPointY $location]
        return [list $xVal $yVal $xVal $yVal]
    }

    return ""
}

proc ::BoomFlowCapture::getWirePlacementPointDoc {obj connectorSide} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]
    if {![::BoomFlowCapture::isWireLikeObject $baseObj]} {
        return ""
    }

    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetStartPoint $status] rcStart startPoint
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetEndPoint $status] rcEnd endPoint
    if {$rcStart != 0 || $rcEnd != 0 || [::BoomFlowCapture::isNullLike $startPoint] || [::BoomFlowCapture::isNullLike $endPoint]} {
        return ""
    }

    set startX [DboTclHelper_sGetCPointX $startPoint]
    set startY [DboTclHelper_sGetCPointY $startPoint]
    set endX [DboTclHelper_sGetCPointX $endPoint]
    set endY [DboTclHelper_sGetCPointY $endPoint]
    set deltaX [expr {abs($endX - $startX)}]
    set deltaY [expr {abs($endY - $startY)}]

    if {$deltaX >= $deltaY && $deltaX > 0} {
        if {$connectorSide eq "left"} {
            if {$startX <= $endX} {
                return [list $startX $startY]
            }
            return [list $endX $endY]
        }
        if {$startX >= $endX} {
            return [list $startX $startY]
        }
        return [list $endX $endY]
    }

    return [list \
        [expr {($startX + $endX) / 2.0}] \
        [expr {($startY + $endY) / 2.0}] \
    ]
}

proc ::BoomFlowCapture::getObjectPlacementPointDoc {obj connectorSide} {
    set wirePoint [::BoomFlowCapture::getWirePlacementPointDoc $obj $connectorSide]
    if {$wirePoint ne ""} {
        return $wirePoint
    }

    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]

    # For pin-like objects, coordinates may be relative to the parent component.
    # Try to get pin local coords and add parent component's absolute position.
    if {[::BoomFlowCapture::isPinLikeObject $baseObj]} {
        # Get pin's local coordinates
        set pinLocalX ""
        set pinLocalY ""
        foreach cmethod {GetHotSpot GetStartPoint GetOrigin GetLocation GetPosition} {
            set status [::BoomFlowCapture::newDboState]
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj $cmethod $status] rc location
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $location]} {
                if {[catch {
                    set cx [DboTclHelper_sGetCPointX $location]
                    set cy [DboTclHelper_sGetCPointY $location]
                }] == 0 && !($cx == 0 && $cy == 0)} {
                    set pinLocalX $cx
                    set pinLocalY $cy
                    ::BoomFlowCapture::log "getObjectPlacementPointDoc: pin local via $cmethod = ($cx,$cy)"
                    break
                }
            }
        }

        # Get parent component's absolute position via GetOwner
        if {$pinLocalX ne ""} {
            set parentObj ""
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj GetOwner [::BoomFlowCapture::newDboState]] rcP ownerObj
            if {$rcP == 0 && ![::BoomFlowCapture::isNullLike $ownerObj]} {
                set parentObj $ownerObj
            }
            if {$parentObj ne ""} {
                foreach pmethod {GetOrigin GetLocation GetPosition} {
                    set statusP [::BoomFlowCapture::newDboState]
                    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $parentObj $pmethod $statusP] rcP2 pLoc
                    if {$rcP2 == 0 && ![::BoomFlowCapture::isNullLike $pLoc]} {
                        if {[catch {
                            set px [DboTclHelper_sGetCPointX $pLoc]
                            set py [DboTclHelper_sGetCPointY $pLoc]
                        }] == 0 && !($px == 0 && $py == 0)} {
                            set absX [expr {$px + $pinLocalX}]
                            set absY [expr {$py + $pinLocalY}]
                            ::BoomFlowCapture::log "getObjectPlacementPointDoc: parent via $pmethod = ($px,$py), pin local = ($pinLocalX,$pinLocalY), abs = ($absX,$absY)"
                            return [list $absX $absY]
                        }
                    }
                }
            }
            # No parent found, return pin coords as-is (might be absolute already)
            return [list $pinLocalX $pinLocalY]
        }
    }

    # Non-pin objects: try coordinate methods directly
    set coordMethods {GetOrigin GetLocation GetPosition GetHotSpot}
    foreach cmethod $coordMethods {
        set status [::BoomFlowCapture::newDboState]
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $baseObj $cmethod $status] rc location
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $location]} {
            if {[catch {
                set cx [DboTclHelper_sGetCPointX $location]
                set cy [DboTclHelper_sGetCPointY $location]
            }] == 0 && !($cx == 0 && $cy == 0)} {
                return [list $cx $cy]
            }
        }
    }

    # Last resort: bounds center
    set bounds [::BoomFlowCapture::getObjectBoundsDoc $baseObj]
    if {$bounds eq ""} {
        return ""
    }

    lassign $bounds minX minY maxX maxY
    return [list \
        [expr {($minX + $maxX) / 2.0}] \
        [expr {($minY + $maxY) / 2.0}] \
    ]
}

proc ::BoomFlowCapture::computeOffpagePlacement {pageObj obj connectorSide} {
    set placementPoint [::BoomFlowCapture::getObjectPlacementPointDoc $obj $connectorSide]
    if {$placementPoint eq ""} {
        return [list 1.0 1.0]
    }

    lassign $placementPoint placeXDoc placeYDoc

    return [list \
        [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $placeXDoc]] \
        [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $placeYDoc]] \
    ]
}

proc ::BoomFlowCapture::chooseOffpageSymbolName {connectorSide} {
    if {$connectorSide eq "left"} {
        return "OFFPAGE-IN"
    }
    return "OFFPAGE-OUT"
}

# Detect pin direction from HotSpot vs StartPoint.
# Returns one of: left, right, up, down, or "" if undetectable.
proc ::BoomFlowCapture::detectPinDirection {pinObj} {
    set hsX ""; set hsY ""; set spX ""; set spY ""
    set hsStatus [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $pinObj GetHotSpot $hsStatus] hsRc hsLoc
    if {$hsRc == 0 && ![::BoomFlowCapture::isNullLike $hsLoc]} {
        catch {set hsX [DboTclHelper_sGetCPointX $hsLoc]; set hsY [DboTclHelper_sGetCPointY $hsLoc]}
    }
    set spStatus [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $pinObj GetStartPoint $spStatus] spRc spLoc
    if {$spRc == 0 && ![::BoomFlowCapture::isNullLike $spLoc]} {
        catch {set spX [DboTclHelper_sGetCPointX $spLoc]; set spY [DboTclHelper_sGetCPointY $spLoc]}
    }
    if {$hsX eq "" || $spX eq ""} {
        return ""
    }
    set diffX [expr {double($hsX) - double($spX)}]
    set diffY [expr {double($hsY) - double($spY)}]
    if {abs($diffX) >= abs($diffY)} {
        if {$diffX > 0} { return "right" }
        if {$diffX < 0} { return "left" }
    } else {
        if {$diffY > 0} { return "up" }
        if {$diffY < 0} { return "down" }
    }
    return ""
}

# Returns [symbolName rotationDegrees].
# Rotation is applied after PlaceOffPage to orient the connector to match pin direction.
proc ::BoomFlowCapture::chooseOffpageSymbolWithRotation {connectorSide pinDirection} {
    # All symbols have connection point on LEFT side, text on right.
    # OFFPAGE-IN:    input arrow (→), connection on left
    # OFFPAGE-OUT:   output arrow (←), connection on left
    # OFFPAGE-INOUT: bidirectional (↔), connection on left
    #
    # Connection point is on LEFT. When connector is placed at pin position:
    #   pin left  → connection faces pin directly → 0° (no rotation)
    #   pin right → connection faces AWAY from pin → 180° to flip it
    #   pin up    → connection faces right, need it facing down → 270° CW
    #   pin down  → connection faces right, need it facing up → 90° CW

    # Connection point is on LEFT of symbol. PlaceOffPage puts origin at pin.
    # Connector body extends to the RIGHT of origin (connection at left edge).
    #   pin left  → connection faces left (toward pin) → 0° OK
    #   pin right → connection faces left (AWAY from pin) → need 180°
    # Wait — user says right=0°, left=180°. Re-check:
    # PlaceOffPage places connector's origin at pin position.
    # For LEFT-facing pin: connector to the LEFT of IC body, pin is on left edge.
    #   Connection point (left) faces LEFT toward IC → needs 180° to face the pin wire
    # For RIGHT-facing pin: connector to the RIGHT of IC body, pin is on right edge.
    #   Connection point (left) faces LEFT toward pin wire → 0° OK
    set rotation 0
    switch -- $pinDirection {
        "left"  { set rotation 180 }
        "up"    { set rotation 90 }
        "down"  { set rotation 270 }
        default { set rotation 0 }
    }

    set symbolName [::BoomFlowCapture::chooseOffpageSymbolName $connectorSide]
    return [list $symbolName $rotation]
}

proc ::BoomFlowCapture::resolveOffpageLibrary {} {
    variable offpageLibPath
    variable scriptDir

    if {$offpageLibPath ne ""} {
        return
    }

    if {$scriptDir ne ""} {
        set candidatePath [string map {"\\" "/"} [file join $scriptDir "OFF-PAGE.OLB"]]
        if {[file exists $candidatePath]} {
            set offpageLibPath $candidatePath
            ::BoomFlowCapture::log "Off-Page library resolved: $offpageLibPath"
            return
        }
    }

    set offpageLibPath [::BoomFlowCapture::resolveCapsymLibraryPath]
    ::BoomFlowCapture::log "Off-Page library fallback: $offpageLibPath"
}

proc ::BoomFlowCapture::resolveCapsymLibraryPath {} {
    set candidatePaths {}
    if {[info exists ::env(CDSROOT)] && $::env(CDSROOT) ne ""} {
        lappend candidatePaths [file join $::env(CDSROOT) tools capture library capsym.olb]
    }
    if {[info exists ::env(CDS_HOME)] && $::env(CDS_HOME) ne ""} {
        lappend candidatePaths [file join $::env(CDS_HOME) tools capture library capsym.olb]
    }
    if {[info exists ::env(CAPTURE_ROOT)] && $::env(CAPTURE_ROOT) ne ""} {
        lappend candidatePaths [file join $::env(CAPTURE_ROOT) library capsym.olb]
    }

    foreach candidatePath $candidatePaths {
        set normalizedPath [string map {"\\" "/"} $candidatePath]
        if {[file exists $normalizedPath]} {
            return $normalizedPath
        }
    }
    return "CAPSYM.OLB"
}

proc ::BoomFlowCapture::collectPageWires {pageObj} {
    set wireObjs {}
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return $wireObjs
    }
    set status [::BoomFlowCapture::newDboState]
    set nullObj NULL
    if {[catch {set wiresIter [$pageObj NewWiresIter $status]}] != 0 || [::BoomFlowCapture::isNullLike $wiresIter]} {
        return $wireObjs
    }
    set wireObj [$wiresIter NextWire $status]
    while {$wireObj != $nullObj && ![::BoomFlowCapture::isNullLike $wireObj]} {
        ::BoomFlowCapture::appendUniqueObject wireObjs $wireObj
        set wireObj [$wiresIter NextWire $status]
    }
    catch {delete_DboPageWiresIter $wiresIter}
    catch {$wiresIter -delete}
    return $wireObjs
}

proc ::BoomFlowCapture::collectPagePorts {pageObj} {
    set portObjs {}
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return $portObjs
    }
    set status [::BoomFlowCapture::newDboState]
    set nullObj NULL
    if {[catch {set portsIter [$pageObj NewPortsIter $status]}] != 0 || [::BoomFlowCapture::isNullLike $portsIter]} {
        return $portObjs
    }
    set portObj [$portsIter NextPort $status]
    while {$portObj != $nullObj && ![::BoomFlowCapture::isNullLike $portObj]} {
        ::BoomFlowCapture::appendUniqueObject portObjs $portObj
        set portObj [$portsIter NextPort $status]
    }
    catch {delete_DboPagePortsIter $portsIter}
    catch {$portsIter -delete}
    return $portObjs
}

proc ::BoomFlowCapture::collectPageOffpages {pageObj} {
    set offpageObjs {}
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return $offpageObjs
    }
    set status [::BoomFlowCapture::newDboState]
    set nullObj NULL
    set offpageIter ""
    if {[info exists ::IterDefs_ALL]} {
        foreach args [list [list $status $::IterDefs_ALL] [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $pageObj NewOffPageConnectorsIter $args] rc iterObj
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $iterObj]} {
                set offpageIter $iterObj
                break
            }
        }
    } else {
        foreach args [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $pageObj NewOffPageConnectorsIter $args] rc iterObj
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $iterObj]} {
                set offpageIter $iterObj
                break
            }
        }
    }
    if {[::BoomFlowCapture::isNullLike $offpageIter]} {
        return $offpageObjs
    }

    set offpageObj ""
    foreach nextArgs [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $offpageIter NextOffPageConnector $nextArgs] nextRc candidate
        if {$nextRc == 0} {
            set offpageObj $candidate
            break
        }
    }
    while {$offpageObj != $nullObj && ![::BoomFlowCapture::isNullLike $offpageObj]} {
        ::BoomFlowCapture::appendUniqueObject offpageObjs $offpageObj
        set offpageObj ""
        foreach nextArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $offpageIter NextOffPageConnector $nextArgs] nextRc candidate
            if {$nextRc == 0} {
                set offpageObj $candidate
                break
            }
        }
        if {$offpageObj eq ""} {
            break
        }
    }
    catch {delete_DboPageOffPageConnectorsIter $offpageIter}
    catch {$offpageIter -delete}
    return $offpageObjs
}

proc ::BoomFlowCapture::findPlacedOffpageConnector {pageObj previousOffpageMap netName} {
    set fallbackObj ""
    foreach offpageObj [::BoomFlowCapture::collectPageOffpages $pageObj] {
        set offpageKey [string trim "$offpageObj"]
        if {$offpageKey eq ""} {
            continue
        }
        if {![string equal -nocase [::BoomFlowCapture::getObjectNetName $offpageObj] $netName]} {
            continue
        }
        if {![dict exists $previousOffpageMap $offpageKey]} {
            return $offpageObj
        }
        if {$fallbackObj eq ""} {
            set fallbackObj $offpageObj
        }
    }
    return $fallbackObj
}

proc ::BoomFlowCapture::getPinAnchorPointDoc {pinObj} {
    set status [::BoomFlowCapture::newDboState]
    # Try absolute methods first (rotation-aware), then offset methods
    foreach method {GetHotSpot GetStartPoint GetOrigin GetOffsetHotSpot GetOffsetStartPoint} {
        foreach args [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $pinObj $method $args] rc pointObj
            if {$rc != 0 || [::BoomFlowCapture::isNullLike $pointObj]} {
                continue
            }
            return [list \
                [DboTclHelper_sGetCPointX $pointObj] \
                [DboTclHelper_sGetCPointY $pointObj] \
            ]
        }
    }
    return ""
}

proc ::BoomFlowCapture::getOffpageAnchorPointDoc {offpageObj connectorSide} {
    # Use bounds to determine the connection point of the offpage connector.
    # The connection point is on the opposite side of the arrow:
    #   left edge → connection at maxX (right side of bounds)
    #   right edge → connection at minX (left side of bounds)
    #   up edge → connection at maxY (bottom of bounds)
    #   down edge → connection at minY (top of bounds)
    # This works correctly after rotation because bounds reflect the rotated shape.
    set bounds [::BoomFlowCapture::getObjectBoundsDoc $offpageObj]
    if {$bounds eq ""} {
        return ""
    }

    lassign $bounds minX minY maxX maxY
    set centerX [expr {($minX + $maxX) / 2.0}]
    set centerY [expr {($minY + $maxY) / 2.0}]
    switch -- $connectorSide {
        "left"   { return [list $maxX $centerY] }
        "right"  { return [list $minX $centerY] }
        "up"     { return [list $centerX $maxY] }
        "down"   { return [list $centerX $minY] }
        default  { return [list $minX $centerY] }
    }
}

proc ::BoomFlowCapture::moveObjectByDocOffset {pageObj obj deltaXDoc deltaYDoc} {
    if {[expr {abs($deltaXDoc)}] < 0.001 && [expr {abs($deltaYDoc)}] < 0.001} {
        return 1
    }
    if {[llength [info commands SelectObjectById]] == 0 || [llength [info commands Move]] == 0} {
        return 0
    }

    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $obj GetId $status] rc objId
    if {$rc != 0 || [string trim "$objId"] eq ""} {
        return 0
    }

    set deltaXUser [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $deltaXDoc]]
    set deltaYUser [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $deltaYDoc]]

    catch {UnSelectAll}
    set moveRc [catch {
        SelectObjectById $objId
        Move $deltaXUser $deltaYUser TRUE
    } moveErr]
    catch {UnSelectAll}
    if {$moveRc != 0} {
        ::BoomFlowCapture::debugLog "moveObjectByDocOffset failed: $moveErr"
        return 0
    }
    return 1
}

proc ::BoomFlowCapture::alignPlacedOffpageConnector {pageObj offpageObj connectorSide targetXDoc targetYDoc} {
    set anchorPoint [::BoomFlowCapture::getOffpageAnchorPointDoc $offpageObj $connectorSide]
    if {$anchorPoint eq ""} {
        ::BoomFlowCapture::debugLog "alignPlacedOffpageConnector: unable to resolve anchor point"
        return 0
    }

    lassign $anchorPoint anchorXDoc anchorYDoc
    set deltaXDoc [expr {double($targetXDoc) - double($anchorXDoc)}]
    set deltaYDoc [expr {double($targetYDoc) - double($anchorYDoc)}]

    if {[expr {abs($deltaXDoc)}] < 0.001 && [expr {abs($deltaYDoc)}] < 0.001} {
        return 1
    }

    set moved [::BoomFlowCapture::moveObjectByDocOffset $pageObj $offpageObj $deltaXDoc $deltaYDoc]
    if {$moved} {
        ::BoomFlowCapture::debugLog "alignPlacedOffpageConnector: moved by doc=($deltaXDoc,$deltaYDoc)"
    }
    return $moved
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
        set sourceKind [::BoomFlowCapture::getSourceKindForObject $selectedObj]
        if {$sourceKind ni {wire port}} {
            continue
        }
        set netName [::BoomFlowCapture::getObjectNetName $selectedObj]
        if {$netName eq ""} {
            continue
        }
        ::BoomFlowCapture::registerNetSource sourceMap $selectedObj $netName $sourceKind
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
    set libraryPath [::BoomFlowCapture::resolveCapsymLibraryPath]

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
        set targetPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide]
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
            symbolName [::BoomFlowCapture::chooseOffpageSymbolName $connectorSide] \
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

proc ::BoomFlowCapture::createOffpageConnectors {paramsJson} {
    set direction [::BoomFlowCapture::jsonGetString $paramsJson direction "input"]
    set mode [::BoomFlowCapture::jsonGetString $paramsJson mode "offpage"]

    set activePageObj [::BoomFlowCapture::getActivePageObject]
    if {[::BoomFlowCapture::isNullLike $activePageObj]} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "failedCount" 0 \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No active page found."] \
        ]]
    }

    set selectedObjs [::BoomFlowCapture::getSelectedObjectsList]
    if {[llength $selectedObjs] == 0} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "failedCount" 0 \
            "failures" "\[\]" \
            "message" [::BoomFlowCapture::jsonString "No objects selected. Select pins or wires first."] \
        ]]
    }

    # Collect unique net names from selected objects
    set netSourceMap [dict create]
    foreach selectedObj $selectedObjs {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {[::BoomFlowCapture::isNullLike $baseObj]} {
            continue
        }

        set sourceKind "object"
        set netName ""
        if {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
            set sourceKind "wire"
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetNetName]]
            }
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj GetName]]
            }
        } elseif {[::BoomFlowCapture::isPinLikeObject $baseObj]} {
            set sourceKind "pin"
            foreach method {GetPinName GetName GetNetName GetDisplayName GetReferenceName} {
                set candidate [::BoomFlowCapture::normalizeNetName [::BoomFlowCapture::tryGetTextByMethod $baseObj $method]]
                if {$candidate ne ""} {
                    set netName $candidate
                    break
                }
            }
            if {$netName eq ""} {
                set netName [::BoomFlowCapture::getObjectNetName $baseObj]
            }
        } elseif {[::BoomFlowCapture::isPortLikeObject $baseObj]} {
            set sourceKind "port"
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
        } elseif {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            set sourceKind "offpage"
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
        }

        if {$netName eq ""} {
            set dbgClass [::BoomFlowCapture::getDboClassName $baseObj]
            ::BoomFlowCapture::log "createOffpage: skipped object with empty net name (kind=$sourceKind, class=$dbgClass)"
            continue
        }
        if {![dict exists $netSourceMap $netName]} {
            dict set netSourceMap $netName [dict create object $baseObj sourceKind $sourceKind]
        }
    }

    if {[dict size $netSourceMap] == 0} {
        return [::BoomFlowCapture::jsonObject [list \
            "placedCount" 0 \
            "failedCount" 0 \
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

    set placedCount 0
    set failedCount 0
    set failureJsonList {}

    if {$mode eq "wire-net"} {
        # Wire + Net Alias mode — PlaceWire/PlaceNetAlias expect inches
        # Doc units / 100 = inches (OrCAD convention: 1 inch = 100 doc units)
        dict for {netName sourceInfo} $netSourceMap {
            set sourceObject [dict get $sourceInfo object]
            set placementPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide]
            if {$placementPointDoc eq ""} {
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $netName] \
                    "error" [::BoomFlowCapture::jsonString "Unable to determine placement coordinates."] \
                ]]
                continue
            }
            lassign $placementPointDoc srcXDocRaw srcYDocRaw
            # Snap to grid (10 doc units = 0.1 inch)
            set srcXDoc [::BoomFlowCapture::snapToGrid $srcXDocRaw 10]
            set srcYDoc [::BoomFlowCapture::snapToGrid $srcYDocRaw 10]
            # Convert doc → inches for PlaceWire/PlaceNetAlias
            set srcX [expr {$srcXDoc / 100.0}]
            set srcY [expr {$srcYDoc / 100.0}]

            # Pin direction from HotSpot - StartPoint (doc units, direction is unitless)
            set dirX 0; set dirY 0
            if {[::BoomFlowCapture::isPinLikeObject $sourceObject]} {
                set hsX ""; set hsY ""; set spX ""; set spY ""
                set hsStatus [::BoomFlowCapture::newDboState]
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $sourceObject GetHotSpot $hsStatus] hsRc hsLoc
                if {$hsRc == 0 && ![::BoomFlowCapture::isNullLike $hsLoc]} {
                    catch {set hsX [DboTclHelper_sGetCPointX $hsLoc]; set hsY [DboTclHelper_sGetCPointY $hsLoc]}
                }
                set spStatus [::BoomFlowCapture::newDboState]
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $sourceObject GetStartPoint $spStatus] spRc spLoc
                if {$spRc == 0 && ![::BoomFlowCapture::isNullLike $spLoc]} {
                    catch {set spX [DboTclHelper_sGetCPointX $spLoc]; set spY [DboTclHelper_sGetCPointY $spLoc]}
                }
                if {$hsX ne "" && $spX ne ""} {
                    set diffX [expr {$hsX - $spX}]
                    set diffY [expr {$hsY - $spY}]
                    if {abs($diffX) >= abs($diffY) && $diffX != 0} {
                        set dirX [expr {$diffX > 0 ? 1 : -1}]
                    } elseif {$diffY != 0} {
                        set dirY [expr {$diffY > 0 ? 1 : -1}]
                    }
                    ::BoomFlowCapture::log "wire-net: pin direction = ($dirX,$dirY)"
                }
            }
            if {$dirX == 0 && $dirY == 0} {
                if {$connectorSide eq "left"} { set dirX -1 } else { set dirX 1 }
            }

            # Wire end — snap to grid
            set charCount [string length $netName]
            set endXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc + $dirX * $charCount * 12}] 10]
            set endYDoc [::BoomFlowCapture::snapToGrid [expr {$srcYDoc + $dirY * $charCount * 12}] 10]
            set endX [expr {$endXDoc / 100.0}]
            set endY [expr {$endYDoc / 100.0}]

            ::BoomFlowCapture::log "wire-net: $netName inch=($srcX,$srcY)->($endX,$endY) docLen=[expr {$charCount * 12}]"

            if {[catch {PlaceWire $srcX $srcY $endX $endY} wireResult] != 0} {
                ::BoomFlowCapture::log "wire-net: PlaceWire FAILED $netName - $wireResult"
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $netName] \
                    "error" [::BoomFlowCapture::jsonString "PlaceWire failed: $wireResult"] \
                ]]
                continue
            }

            # Net alias near pin — snap to grid
            set aliasXDoc [::BoomFlowCapture::snapToGrid [expr {$srcXDoc + $dirX * 15}] 10]
            set aliasYDoc [::BoomFlowCapture::snapToGrid [expr {$srcYDoc + $dirY * 15}] 10]
            set aliasX [expr {$aliasXDoc / 100.0}]
            set aliasY [expr {$aliasYDoc / 100.0}]
            if {[catch {PlaceNetAlias $aliasX $aliasY $netName} aliasResult] != 0} {
                ::BoomFlowCapture::log "wire-net: PlaceNetAlias FAILED $netName - $aliasResult"
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $netName] \
                    "error" [::BoomFlowCapture::jsonString "PlaceNetAlias failed: $aliasResult"] \
                ]]
                continue
            }

            ::BoomFlowCapture::log "wire-net: SUCCESS $netName"
            incr placedCount
        }
    } else {
        # Offpage connector mode
        variable offpageLibPath
        if {$offpageLibPath eq ""} {
            ::BoomFlowCapture::resolveOffpageLibrary
        }
        set libraryPath $offpageLibPath
        ::BoomFlowCapture::log "createOffpage: using library = $libraryPath"

        dict for {netName sourceInfo} $netSourceMap {
            set sourceObject [dict get $sourceInfo object]

            # Detect pin direction (4-way) for rotation — always based on pin facing
            set pinDirection ""
            if {[::BoomFlowCapture::isPinLikeObject $sourceObject]} {
                set pinDirection [::BoomFlowCapture::detectPinDirection $sourceObject]
            }
            if {$pinDirection eq ""} {
                set pinDirection $connectorSide
            }

            # Always rotate based on pin direction
            lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation $connectorSide $pinDirection] symbolName rotation
            if {$direction eq "bidirectional"} {
                set symbolName "OFFPAGE-INOUT"
            }

            set targetPointDoc [::BoomFlowCapture::getObjectPlacementPointDoc $sourceObject $connectorSide]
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

            ::BoomFlowCapture::log "createOffpage: placing $netName lib=$libraryPath sym=$symbolName pinDir=$pinDirection rot=$rotation side=$connectorSide at ($targetX,$targetY)"

            if {[catch {
                ::BoomFlowCapture::placeOffpageConnector \
                    $activePageObj \
                    $targetX $targetY \
                    $libraryPath $symbolName \
                    $netName $connectorSide \
                    $hasTargetDoc $targetXDoc $targetYDoc \
                    $rotation $pinDirection
            } placeResult] == 0} {
                ::BoomFlowCapture::log "createOffpage: SUCCESS $netName"
                incr placedCount
            } else {
                ::BoomFlowCapture::log "createOffpage: FAILED $netName - $placeResult"
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::jsonObject [list \
                    "netName" [::BoomFlowCapture::jsonString $netName] \
                    "error" [::BoomFlowCapture::jsonString $placeResult] \
                ]]
            }
        }
    }

    # Refresh Capture UI
    catch {DboTclHelper_sEvalPage $activePageObj}
    catch {Menu "View::Zoom::Redraw"}

    set modeLabel [expr {$mode eq "wire-net" ? "wire+net" : "offpage"}]
    set message [format "Created %d %s connector(s) for direction '%s'." $placedCount $modeLabel $direction]
    if {$failedCount > 0} {
        set message [format "%s %d failed." $message $failedCount]
    }

    return [::BoomFlowCapture::jsonObject [list \
        "placedCount" $placedCount \
        "failedCount" $failedCount \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}

proc ::BoomFlowCapture::previewOffpageConnectors {paramsJson} {
    return [::BoomFlowCapture::buildOffpagePreviewJson [::BoomFlowCapture::prepareOffpagePreviewData $paramsJson]]
}

proc ::BoomFlowCapture::placeOffpageConnector {pageObj xUser yUser libraryPath symbolName netName connectorSide hasTargetDoc targetXDoc targetYDoc {rotation 0} {pinDirection ""}} {
    set symbolCandidates [list $symbolName]
    foreach fallbackSymbol {OFFPAGE-IN OFFPAGE-OUT OFFPAGE-INOUT} {
        if {[lsearch -exact $symbolCandidates $fallbackSymbol] < 0} {
            lappend symbolCandidates $fallbackSymbol
        }
    }

    set errorMessages {}
    foreach symbolCandidate $symbolCandidates {
        set previousOffpageMap [::BoomFlowCapture::buildObjectMap [::BoomFlowCapture::collectPageOffpages $pageObj]]
        if {[catch {PlaceOffPage $xUser $yUser $libraryPath $symbolCandidate $netName} placeResult] == 0} {
            set placedOffpageObj [::BoomFlowCapture::findPlacedOffpageConnector $pageObj $previousOffpageMap $netName]
            if {![::BoomFlowCapture::isNullLike $placedOffpageObj]} {
                # Get connector bounds (local, unchanged by rotation)
                set bounds [::BoomFlowCapture::getObjectBoundsDoc $placedOffpageObj]
                if {$bounds ne ""} {
                    lassign $bounds bMinX bMinY bMaxX bMaxY
                    set halfW [expr {($bMaxX - $bMinX) / 2.0}]
                    set halfH [expr {($bMaxY - $bMinY) / 2.0}]
                } else {
                    set halfW 0.0; set halfH 0.0
                }

                # Rotate first, then align
                set rotOk 0
                if {$rotation != 0} {
                    set rotOk [::BoomFlowCapture::rotateConnector $placedOffpageObj $rotation]
                } else {
                    set rotOk 1
                }

                # After rotation, get connector's actual page position
                # and re-query bounds to see if they changed
                set connX ""; set connY ""
                set basePlaced [::BoomFlowCapture::normalizeSelectionObject $placedOffpageObj]
                foreach cmethod {GetOrigin GetLocation GetPosition} {
                    set cstatus [::BoomFlowCapture::newDboState]
                    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $basePlaced $cmethod $cstatus] cRc cLoc
                    if {$cRc == 0 && ![::BoomFlowCapture::isNullLike $cLoc]} {
                        if {[catch {
                            set cx [DboTclHelper_sGetCPointX $cLoc]
                            set cy [DboTclHelper_sGetCPointY $cLoc]
                        }] == 0 && !($cx == 0 && $cy == 0)} {
                            set connX $cx
                            set connY $cy
                            ::BoomFlowCapture::log "placeOffpage: connector $cmethod = ($connX,$connY)"
                            break
                        }
                    }
                }
                # Get pin connection point offset via GetHotSpot (local coords)
                set pinHotX 0.0; set pinHotY 0.0
                set basePlaced [::BoomFlowCapture::normalizeSelectionObject $placedOffpageObj]
                set hsStatus [::BoomFlowCapture::newDboState]
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $basePlaced GetHotSpot $hsStatus] hsRc hsLoc
                if {$hsRc == 0 && ![::BoomFlowCapture::isNullLike $hsLoc]} {
                    catch {
                        set pinHotX [expr {double([DboTclHelper_sGetCPointX $hsLoc])}]
                        set pinHotY [expr {double([DboTclHelper_sGetCPointY $hsLoc])}]
                    }
                }
                ::BoomFlowCapture::log "placeOffpage: GetHotSpot=($pinHotX,$pinHotY) conn=($connX,$connY) bounds=($bMinX,$bMinY,$bMaxX,$bMaxY) target=($targetXDoc,$targetYDoc)"

                # Compute pin page position after rotation.
                # GetHotSpot gives the pin's LOCAL offset from connector origin.
                # After CW rotation, transform the offset:
                #   0°:   (hotX, hotY)
                #   90°:  (hotY, -hotX)
                #   180°: (-hotX, -hotY)
                #   270°: (-hotY, hotX)
                # Pin page = origin + rotated offset
                # Delta = target - pin page

                if {$hasTargetDoc && $connX ne ""} {
                    switch -- $rotation {
                        90 {
                            set rotHotX $pinHotY
                            set rotHotY [expr {-1.0 * $pinHotX}]
                        }
                        180 {
                            set rotHotX [expr {-1.0 * $pinHotX}]
                            set rotHotY [expr {-1.0 * $pinHotY}]
                        }
                        270 {
                            set rotHotX [expr {-1.0 * $pinHotY}]
                            set rotHotY $pinHotX
                        }
                        default {
                            set rotHotX $pinHotX
                            set rotHotY $pinHotY
                        }
                    }
                    set pinPageX [expr {$connX + $rotHotX}]
                    set pinPageY [expr {$connY + $rotHotY}]
                    set deltaDocX [expr {double($targetXDoc) - $pinPageX}]
                    set deltaDocY [expr {double($targetYDoc) - $pinPageY}]
                    ::BoomFlowCapture::log "placeOffpage: $netName rot=$rotation rotHot=($rotHotX,$rotHotY) pinPage=($pinPageX,$pinPageY) delta=($deltaDocX,$deltaDocY)"
                    ::BoomFlowCapture::moveObjectByDocOffset $pageObj $placedOffpageObj $deltaDocX $deltaDocY
                }
            }
            catch {$pageObj MarkModified [::BoomFlowCapture::newDboState]}
            return $symbolCandidate
        }
        lappend errorMessages "$libraryPath/$symbolCandidate: $placeResult"
    }

    error [join $errorMessages "; "]
}

proc ::BoomFlowCapture::rotateConnector {offpageObj degrees} {
    if {$degrees == 0} {
        return 1
    }

    # Number of 90° rotations needed
    set numRotations [expr {$degrees / 90}]
    if {$numRotations < 1 || $numRotations > 3} {
        ::BoomFlowCapture::log "rotate: invalid degrees=$degrees (must be 90/180/270)"
        return 0
    }

    # Rotate numRotations times (each Rotate call = 90° CW)
    set succeeded 0
    for {set r 0} {$r < $numRotations} {incr r} {
        catch {UnSelectAll}

        # Get current bounds for region selection
        set bounds [::BoomFlowCapture::getObjectBoundsDoc $offpageObj]
        set selX 0.0; set selY 0.0
        if {$bounds ne ""} {
            lassign $bounds bMinX bMinY bMaxX bMaxY
            set selX [expr {($bMinX + $bMaxX) / 200.0}]
            set selY [expr {($bMinY + $bMaxY) / 200.0}]
        }

        # Select the object — try by ID first, fallback to region
        set selected 0
        set status [::BoomFlowCapture::newDboState]
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $offpageObj GetId $status] rc objId
        ::BoomFlowCapture::log "rotate: GetId rc=$rc objId='$objId'"
        if {$rc == 0 && [string trim "$objId"] ne ""} {
            if {[catch {SelectObjectById $objId} selErr] == 0} {
                set selected 1
                ::BoomFlowCapture::log "rotate: selected by ID=$objId"
            } else {
                ::BoomFlowCapture::log "rotate: SelectObjectById failed: $selErr"
            }
        }
        if {!$selected && $bounds ne ""} {
            set selRc [catch {SelectBlock [expr {$selX - 0.05}] [expr {$selY + 0.05}] \
                               [expr {$selX + 0.05}] [expr {$selY - 0.05}] 0} selErr2]
            ::BoomFlowCapture::log "rotate: SelectBlock rc=$selRc err=$selErr2 region=([expr {$selX - 0.05}],[expr {$selY + 0.05}],[expr {$selX + 0.05}],[expr {$selY - 0.05}])"
        }

        # Try Rotate with no args
        set succeeded 0
        if {[llength [info commands Rotate]] > 0} {
            set rotRc [catch {Rotate} err]
            ::BoomFlowCapture::log "rotate: Rotate rc=$rotRc err=$err rotation [expr {$r+1}]/$numRotations"
            if {$rotRc == 0} {
                set succeeded 1
            }
        }

        if {!$succeeded} {
            ::BoomFlowCapture::log "rotate: failed at rotation [expr {$r+1}]/$numRotations"
            break
        }
    }

    catch {UnSelectAll}
    if {!$succeeded} {
        ::BoomFlowCapture::log "rotate: ALL methods failed for ${degrees}°"
    }
    return $succeeded
}

proc ::BoomFlowCapture::applyOffpageConnectors {paramsJson} {
    variable offpageLibPath
    if {$offpageLibPath eq ""} {
        ::BoomFlowCapture::resolveOffpageLibrary
    }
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
        set symbolName [dict get $itemData symbolName]

        # Detect pin direction for rotation — always based on pin facing
        set pinDirection ""
        set rotation 0
        if {[dict exists $itemData sourceObject]} {
            set sourceObject [dict get $itemData sourceObject]
            if {[::BoomFlowCapture::isPinLikeObject $sourceObject]} {
                set pinDirection [::BoomFlowCapture::detectPinDirection $sourceObject]
            }
        }
        if {$pinDirection eq ""} {
            set pinDirection $connectorSide
        }
        # Always rotate based on pin direction
        lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation $connectorSide $pinDirection] symbolName rotation

        if {[catch {
            ::BoomFlowCapture::placeOffpageConnector \
                $pageObj \
                $targetX \
                $targetY \
                $offpageLibPath \
                $symbolName \
                $netName \
                $connectorSide \
                $hasTargetDoc \
                $targetXDoc \
                $targetYDoc \
                $rotation \
                $pinDirection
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



proc ::BoomFlowCapture::tryGetObjectPath {obj} {
    foreach method {GetPathName GetPath GetFilePath GetFileName} {
        set pathText [::BoomFlowCapture::tryGetTextByMethod $obj $method]
        if {$pathText ne ""} {
            return $pathText
        }
    }
    return ""
}

proc ::BoomFlowCapture::setActiveDesignJson {paramsJson} {
    set targetPath [::BoomFlowCapture::jsonGetString $paramsJson path ""]
    if {$targetPath eq ""} {
        error "Missing required field: path"
    }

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

    set activated false
    set activatedName ""

    # Method 1: Try SetActiveDesign on session with path string
    foreach method {SetActiveDesign ActivateDesign} {
        set pathCString [::BoomFlowCapture::makeCString $targetPath]
        set status [::BoomFlowCapture::newDboState]
        foreach args [list [list $pathCString $status] [list $pathCString]] {
            if {[catch {set rc [$sessionObj $method {*}$args]}] == 0} {
                set activated true
                break
            }
        }
        if {$activated} {
            break
        }
    }

    # Method 2: Try ActivateDesign on the Capture application COM object
    if {!$activated} {
        foreach appCmd {cpGetApplication GetApplication} {
            if {[llength [info commands $appCmd]] > 0} {
                if {[catch {set appObj [$appCmd]}] == 0 && ![::BoomFlowCapture::isNullLike $appObj]} {
                    set pathCString [::BoomFlowCapture::makeCString $targetPath]
                    foreach method {ActivateDesign OpenDesign} {
                        if {[catch {$appObj $method $pathCString}] == 0} {
                            set activated true
                            break
                        }
                    }
                    if {$activated} {
                        break
                    }
                }
            }
        }
    }

    # Method 3: Try global ActivateDesign command
    if {!$activated} {
        if {[llength [info commands ActivateDesign]] > 0} {
            set pathCString [::BoomFlowCapture::makeCString $targetPath]
            if {[catch {ActivateDesign $pathCString}] == 0} {
                set activated true
            }
        }
    }

    # Verify: check if the active design now matches
    set status [::BoomFlowCapture::newDboState]
    set activeDesignObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
    if {![::BoomFlowCapture::isNullLike $activeDesignObj]} {
        set activePath [::BoomFlowCapture::tryGetObjectPath $activeDesignObj]
        set activeName [::BoomFlowCapture::tryGetObjectName $activeDesignObj]
        if {$activeName ne ""} {
            set activatedName $activeName
        }
        # Even if our activation methods didn't report success,
        # if the active design matches the target, consider it done
        if {[string equal -nocase $activePath $targetPath]} {
            set activated true
        }
    }

    return "{\"activated\":$activated,\"path\":[::BoomFlowCapture::jsonString $targetPath],\"activeName\":[::BoomFlowCapture::jsonString $activatedName]}"
}

proc ::BoomFlowCapture::getOpenDesignsJson {paramsJson} {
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
    set activeDesignObj [::BoomFlowCapture::getActiveDesignObject $sessionObj $status]
    set activeDesignPath ""
    if {![::BoomFlowCapture::isNullLike $activeDesignObj]} {
        set activeDesignPath [::BoomFlowCapture::tryGetObjectPath $activeDesignObj]
    }

    set designItems {}
    set seenPaths {}

    # Approach 1: Try NewDesignsIter on session object
    set iterMethods {NewDesignsIter NewDesignIter}
    set nextMethods {NextDesign Next}
    set foundViaIter 0

    foreach createMethod $iterMethods {
        set iterObj ""
        foreach args [list [list $status] [list]] {
            if {[catch {set iterObj [$sessionObj $createMethod {*}$args]}] == 0 && ![::BoomFlowCapture::isNullLike $iterObj]} {
                break
            }
            set iterObj ""
        }
        if {[::BoomFlowCapture::isNullLike $iterObj]} {
            continue
        }

        foreach nextMethod $nextMethods {
            set designObj ""
            foreach args [list [list $status] [list]] {
                if {[catch {set designObj [$iterObj $nextMethod {*}$args]}] == 0 && ![::BoomFlowCapture::isNullLike $designObj]} {
                    break
                }
                set designObj ""
            }
            if {[::BoomFlowCapture::isNullLike $designObj]} {
                continue
            }

            while {![::BoomFlowCapture::isNullLike $designObj]} {
                set name [::BoomFlowCapture::tryGetObjectName $designObj]
                set path [::BoomFlowCapture::tryGetObjectPath $designObj]

                if {$path eq ""} {
                    set path $name
                }
                if {$name eq "" && $path ne ""} {
                    set name [file tail $path]
                }

                if {$name ne "" && $path ne "" && ![dict exists $seenPaths $path]} {
                    dict set seenPaths $path 1
                    set isActive [string equal -nocase $path $activeDesignPath]
                    lappend designItems [dict create name $name path $path isActive $isActive]
                }

                set designObj ""
                foreach args [list [list $status] [list]] {
                    if {[catch {set designObj [$iterObj $nextMethod {*}$args]}] == 0 && ![::BoomFlowCapture::isNullLike $designObj]} {
                        break
                    }
                    set designObj ""
                }
            }
            set foundViaIter 1
            break
        }

        # Clean up iterator
        catch {
            set iterClassName [::BoomFlowCapture::getDboClassName $iterObj]
            if {$iterClassName ne ""} {
                set deleteCmd "delete_$iterClassName"
                if {[llength [info commands $deleteCmd]] > 0} {
                    $deleteCmd $iterObj
                }
            }
        }

        if {$foundViaIter} {
            break
        }
    }

    # Approach 2: If iterator failed, fall back to active design only
    if {[llength $designItems] == 0 && ![::BoomFlowCapture::isNullLike $activeDesignObj]} {
        set name [::BoomFlowCapture::tryGetObjectName $activeDesignObj]
        set path [::BoomFlowCapture::tryGetObjectPath $activeDesignObj]
        if {$path eq ""} {
            set path $name
        }
        if {$name eq "" && $path ne ""} {
            set name [file tail $path]
        }
        if {$name ne ""} {
            lappend designItems [dict create name $name path $path isActive true]
        }
    }

    set designJsonItems {}
    foreach item $designItems {
        set escapedName [::BoomFlowCapture::jsonString [dict get $item name]]
        set escapedPath [::BoomFlowCapture::jsonString [dict get $item path]]
        set isActive [dict get $item isActive]
        lappend designJsonItems "{\"name\":$escapedName,\"path\":$escapedPath,\"isActive\":$isActive}"
    }

    set designsArray [::BoomFlowCapture::jsonArray $designJsonItems]
    return "{\"designs\":$designsArray}"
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
        foreach cmethod {GetLocation GetOrigin GetPosition GetStartPoint GetEndPoint GetHotSpot GetOffset} {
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
                foreach pmethod {GetOrigin GetLocation GetPosition GetHotSpot} {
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
        ]]
    }
    return [::BoomFlowCapture::jsonObject [list \
        "count" [llength $selectedObjs] \
        "items" [::BoomFlowCapture::jsonArray $items] \
    ]]
}

proc ::BoomFlowCapture::dispatchCommand {id command paramsJson} {
    switch -exact -- $command {
        "debugSelection" {
            set resultJson [::BoomFlowCapture::debugSelectionJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "reload" {
            variable scriptPath
            if {$scriptPath ne "" && [file exists $scriptPath]} {
                ::BoomFlowCapture::stopBridge
                source $scriptPath
                return [::BoomFlowCapture::buildOkResponse $id "{\"reloaded\":true,\"path\":\"[::BoomFlowCapture::jsonEscape $scriptPath]\"}"]
            }
            return [::BoomFlowCapture::buildErrorResponse $id "RELOAD_FAILED" "Script path not found: $scriptPath"]
        }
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
        "reannotate" {
            set resultJson [::BoomFlowCapture::reannotateRefdes $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "previewOffpage" {
            set resultJson [::BoomFlowCapture::previewOffpageConnectors $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "applyOffpage" {
            set resultJson [::BoomFlowCapture::applyOffpageConnectors $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "createOffpage" {
            if {[catch {set resultJson [::BoomFlowCapture::createOffpageConnectors $paramsJson]} err]} {
                return [::BoomFlowCapture::buildErrorResponse $id "CREATE_OFFPAGE_ERROR" $err]
            }
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "testPlaceWire" {
            set x1 [::BoomFlowCapture::jsonGetString $paramsJson x1 6.30]
            set y1 [::BoomFlowCapture::jsonGetString $paramsJson y1 2.10]
            set x2 [::BoomFlowCapture::jsonGetString $paramsJson x2 6.90]
            set y2 [::BoomFlowCapture::jsonGetString $paramsJson y2 2.10]
            ::BoomFlowCapture::log "testPlaceWire: ($x1,$y1)->($x2,$y2)"
            if {[catch {PlaceWire $x1 $y1 $x2 $y2} err]} {
                return [::BoomFlowCapture::buildErrorResponse $id "PLACE_WIRE_ERROR" $err]
            }
            return [::BoomFlowCapture::buildOkResponse $id "{\"placed\":true}"]
        }
        "placeFromLibrary" {
            set resultJson [::BoomFlowCapture::placeFromLibrary $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "getOpenDesigns" {
            set resultJson [::BoomFlowCapture::getOpenDesignsJson $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "setActiveDesign" {
            set resultJson [::BoomFlowCapture::setActiveDesignJson $paramsJson]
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
            catch {puts $sock $response; flush $sock}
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
    catch {puts $sock $response; flush $sock}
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
    catch {puts $sock $challengeJson; flush $sock}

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

proc ::BoomFlowCapture::startBridge {{port 8330}} {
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

    ::BoomFlowCapture::resolveOffpageLibrary

    ::BoomFlowCapture::log "started on port $bridgePort"
    return $bridgePort
}

# Auto-start on source for MVP workflow.
if {![info exists ::BoomFlowCapture::started] || !$::BoomFlowCapture::started} {
    set rc [catch {::BoomFlowCapture::startBridge 8330} err]
    if {$rc != 0} {
        ::BoomFlowCapture::log "start failed: $err"
    }
}
