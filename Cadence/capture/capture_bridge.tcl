# BoomFlow Capture Bridge (MVP)
# Usage in OrCAD Capture Command Window:
#   source ".../Cadence/capture/capture_bridge.tcl"
# This starts a TCP server (default 8330).

# Tcl 8.4 compatibility layer for OrCAD Capture 16.6 (which embeds tcl84.dll).
# On Tcl 8.5+ / 8.6 (SPB 17.2+), native ::lassign and ::dict are used directly
# with zero overhead because these fallback procs are only defined when absent.
namespace eval ::BoomFlowCapture {
    if {[llength [info commands ::lassign]] == 0} {
        proc ::BoomFlowCapture::lassign {listVal args} {
            set listLen [llength $listVal]
            set idx 0
            foreach varName $args {
                if {$idx < $listLen} {
                    uplevel 1 [list set $varName [lindex $listVal $idx]]
                } else {
                    uplevel 1 [list set $varName ""]
                }
                incr idx
            }
            if {$idx < $listLen} {
                return [lrange $listVal $idx end]
            }
            return ""
        }
    }

    if {[llength [info commands ::dict]] == 0} {
        catch {package require dict}
    }

    if {[llength [info commands ::dict]] == 0} {
        proc ::BoomFlowCapture::_dictValidate {dictVal} {
            if {[catch {llength $dictVal} len] != 0 || ($len % 2) != 0} {
                return -code error "missing value to go with key"
            }
        }

        proc ::BoomFlowCapture::_dictSetNested {dictVal keys value} {
            ::BoomFlowCapture::_dictValidate $dictVal
            array set _bfMap $dictVal
            set k [lindex $keys 0]
            if {[llength $keys] == 1} {
                set _bfMap($k) $value
            } else {
                set subDict {}
                if {[info exists _bfMap($k)]} {
                    set subDict $_bfMap($k)
                }
                set _bfMap($k) [::BoomFlowCapture::_dictSetNested $subDict [lrange $keys 1 end] $value]
            }
            return [array get _bfMap]
        }

        proc ::BoomFlowCapture::_dictUnsetNested {dictVal keys} {
            ::BoomFlowCapture::_dictValidate $dictVal
            array set _bfMap $dictVal
            set k [lindex $keys 0]
            if {[llength $keys] == 1} {
                if {[info exists _bfMap($k)]} {
                    unset _bfMap($k)
                }
            } else {
                if {[info exists _bfMap($k)]} {
                    set _bfMap($k) [::BoomFlowCapture::_dictUnsetNested $_bfMap($k) [lrange $keys 1 end]]
                }
            }
            return [array get _bfMap]
        }

        proc ::BoomFlowCapture::dict {subcmd args} {
            set argc [llength $args]
            switch -exact -- $subcmd {
                "create" {
                    if {($argc % 2) != 0} {
                        return -code error "wrong # args: should be \"dict create ?key value ...?\""
                    }
                    array set _bfMap $args
                    return [array get _bfMap]
                }
                "get" {
                    if {$argc < 1} {
                        return -code error "wrong # args: should be \"dict get dictionary ?key ...?\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    if {$argc == 1} {
                        array set _bfMap $d
                        return [array get _bfMap]
                    }
                    foreach key [lrange $args 1 end] {
                        ::BoomFlowCapture::_dictValidate $d
                        array unset _bfMap
                        array set _bfMap $d
                        if {![info exists _bfMap($key)]} {
                            return -code error "key \"$key\" not known in dictionary"
                        }
                        set d $_bfMap($key)
                    }
                    return $d
                }
                "exists" {
                    if {$argc < 2} {
                        return -code error "wrong # args: should be \"dict exists dictionary key ?key ...?\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    set level 0
                    foreach key [lrange $args 1 end] {
                        if {$level > 0} {
                            if {[catch {llength $d} len] != 0 || ($len % 2) != 0} {
                                return 0
                            }
                        }
                        array unset _bfMap
                        array set _bfMap $d
                        if {![info exists _bfMap($key)]} {
                            return 0
                        }
                        set d $_bfMap($key)
                        incr level
                    }
                    return 1
                }
                "set" {
                    if {$argc < 3} {
                        return -code error "wrong # args: should be \"dict set varName key ?key ...? value\""
                    }
                    set varName [lindex $args 0]
                    set keys [lrange $args 1 end-1]
                    set val [lindex $args end]
                    upvar 1 $varName _bfDictTarget
                    if {![info exists _bfDictTarget]} {
                        set _bfDictTarget {}
                    }
                    set _bfDictTarget [::BoomFlowCapture::_dictSetNested $_bfDictTarget $keys $val]
                    return $_bfDictTarget
                }
                "unset" {
                    if {$argc < 2} {
                        return -code error "wrong # args: should be \"dict unset varName key ?key ...?\""
                    }
                    set varName [lindex $args 0]
                    set keys [lrange $args 1 end]
                    upvar 1 $varName _bfDictTarget
                    if {![info exists _bfDictTarget]} {
                        set _bfDictTarget {}
                    }
                    set _bfDictTarget [::BoomFlowCapture::_dictUnsetNested $_bfDictTarget $keys]
                    return $_bfDictTarget
                }
                "size" {
                    if {$argc != 1} {
                        return -code error "wrong # args: should be \"dict size dictionary\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    array set _bfMap $d
                    return [array size _bfMap]
                }
                "keys" {
                    if {$argc < 1 || $argc > 2} {
                        return -code error "wrong # args: should be \"dict keys dictionary ?globPattern?\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    array set _bfMap $d
                    if {$argc == 2} {
                        return [array names _bfMap [lindex $args 1]]
                    }
                    return [array names _bfMap]
                }
                "values" {
                    if {$argc < 1 || $argc > 2} {
                        return -code error "wrong # args: should be \"dict values dictionary ?globPattern?\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    array set _bfMap $d
                    set vals {}
                    set hasPat [expr {$argc == 2}]
                    set pat [expr {$hasPat ? [lindex $args 1] : "*"}]
                    foreach k [array names _bfMap] {
                        if {!$hasPat || [string match $pat $_bfMap($k)]} {
                            lappend vals $_bfMap($k)
                        }
                    }
                    return $vals
                }
                "for" {
                    if {$argc != 3} {
                        return -code error "wrong # args: should be \"dict for {keyVar valueVar} dictionary script\""
                    }
                    set vars [lindex $args 0]
                    set d [lindex $args 1]
                    set body [lindex $args 2]
                    if {[llength $vars] != 2} {
                        return -code error "must have exactly two variable names"
                    }
                    ::BoomFlowCapture::_dictValidate $d
                    array set _bfMap $d
                    set flat [array get _bfMap]
                    set kVar [lindex $vars 0]
                    set vVar [lindex $vars 1]
                    set code [catch {uplevel 1 [list foreach [list $kVar $vVar] $flat $body]} result]
                    if {$code == 0} {
                        return ""
                    } elseif {$code == 2} {
                        return -code return $result
                    } elseif {$code == 1} {
                        return -code error -errorinfo $::errorInfo -errorcode $::errorCode $result
                    } else {
                        return -code $code $result
                    }
                }
                "replace" {
                    if {$argc < 1 || (($argc - 1) % 2) != 0} {
                        return -code error "wrong # args: should be \"dict replace dictionary ?key value ...?\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    array set _bfMap $d
                    array set _bfMap [lrange $args 1 end]
                    return [array get _bfMap]
                }
                "remove" {
                    if {$argc < 1} {
                        return -code error "wrong # args: should be \"dict remove dictionary ?key ...?\""
                    }
                    set d [lindex $args 0]
                    ::BoomFlowCapture::_dictValidate $d
                    array set _bfMap $d
                    foreach key [lrange $args 1 end] {
                        if {[info exists _bfMap($key)]} {
                            unset _bfMap($key)
                        }
                    }
                    return [array get _bfMap]
                }
                "merge" {
                    array set _bfMap {}
                    foreach d $args {
                        ::BoomFlowCapture::_dictValidate $d
                        array set _bfMap $d
                    }
                    return [array get _bfMap]
                }
                "append" {
                    if {$argc < 2} {
                        return -code error "wrong # args: should be \"dict append varName key ?value ...?\""
                    }
                    set varName [lindex $args 0]
                    set key [lindex $args 1]
                    upvar 1 $varName _bfDictTarget
                    if {![info exists _bfDictTarget]} {
                        set _bfDictTarget {}
                    }
                    ::BoomFlowCapture::_dictValidate $_bfDictTarget
                    array set _bfMap $_bfDictTarget
                    if {![info exists _bfMap($key)]} {
                        set _bfMap($key) ""
                    }
                    foreach chunk [lrange $args 2 end] {
                        append _bfMap($key) $chunk
                    }
                    set _bfDictTarget [array get _bfMap]
                    return $_bfDictTarget
                }
                "lappend" {
                    if {$argc < 2} {
                        return -code error "wrong # args: should be \"dict lappend varName key ?value ...?\""
                    }
                    set varName [lindex $args 0]
                    set key [lindex $args 1]
                    upvar 1 $varName _bfDictTarget
                    if {![info exists _bfDictTarget]} {
                        set _bfDictTarget {}
                    }
                    ::BoomFlowCapture::_dictValidate $_bfDictTarget
                    array set _bfMap $_bfDictTarget
                    if {![info exists _bfMap($key)]} {
                        set _bfMap($key) {}
                    }
                    foreach item [lrange $args 2 end] {
                        lappend _bfMap($key) $item
                    }
                    set _bfDictTarget [array get _bfMap]
                    return $_bfDictTarget
                }
                "incr" {
                    if {$argc < 2 || $argc > 3} {
                        return -code error "wrong # args: should be \"dict incr varName key ?increment?\""
                    }
                    set varName [lindex $args 0]
                    set key [lindex $args 1]
                    set delta [expr {$argc == 3 ? [lindex $args 2] : 1}]
                    upvar 1 $varName _bfDictTarget
                    if {![info exists _bfDictTarget]} {
                        set _bfDictTarget {}
                    }
                    ::BoomFlowCapture::_dictValidate $_bfDictTarget
                    array set _bfMap $_bfDictTarget
                    if {![info exists _bfMap($key)]} {
                        set _bfMap($key) 0
                    }
                    incr _bfMap($key) $delta
                    set _bfDictTarget [array get _bfMap]
                    return $_bfDictTarget
                }
                default {
                    return -code error "bad option \"$subcmd\": must be append, create, exists, for, get, incr, keys, lappend, merge, remove, replace, set, size, unset, or values"
                }
            }
        }
    }

    variable bridgePort
    if {![info exists bridgePort]} { set bridgePort 8330 }
    variable bridgeServer
    if {![info exists bridgeServer]} { set bridgeServer "" }
    variable bridgeMode
    if {![info exists bridgeMode]} { set bridgeMode "" }
    variable routerPipe
    if {![info exists routerPipe]} { set routerPipe "" }
    variable routerReadyPort
    if {![info exists routerReadyPort]} { set routerReadyPort 0 }
    variable routerStartDone
    if {![info exists routerStartDone]} { set routerStartDone 0 }
    variable bridgeInstanceId
    if {![info exists bridgeInstanceId]} { set bridgeInstanceId "" }
    variable started
    if {![info exists started]} { set started 0 }
    variable verbose
    if {![info exists verbose]} { set verbose 0 }
    variable partPropsCache
    if {[info exists partPropsCache] && ![array exists partPropsCache]} { unset partPropsCache }
    if {![array exists partPropsCache]} { array set partPropsCache {} }
    variable sharedDboState
    if {![info exists sharedDboState]} { set sharedDboState "" }
    variable scriptDir
    if {![info exists scriptDir]} { set scriptDir "" }
    variable scriptPath
    if {![info exists scriptPath]} { set scriptPath "" }
    variable offpageLibPath
    if {![info exists offpageLibPath]} { set offpageLibPath "" }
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

proc ::BoomFlowCapture::getRouterBinaryPath {} {
    variable scriptDir

    if {$scriptDir eq ""} {
        return ""
    }
    set parentCandidate [file join [file dirname $scriptDir] "boomflow_bridge_server.exe"]
    if {[file exists $parentCandidate]} {
        return $parentCandidate
    }
    set localCandidate [file join $scriptDir "boomflow_bridge_server.exe"]
    if {[file exists $localCandidate]} {
        return $localCandidate
    }
    return ""
}

proc ::BoomFlowCapture::getRouterScriptPath {} {
    variable scriptDir

    if {$scriptDir eq ""} {
        return ""
    }
    return [file join $scriptDir "capture_router_server.js"]
}

proc ::BoomFlowCapture::nowMillis {} {
    if {[catch {clock milliseconds} ms] == 0} {
        return $ms
    }
    if {[catch {clock clicks -milliseconds} clicks] == 0} {
        set mask32 [expr {(wide(65536) * 65536) - 1}]
        return [expr {wide($clicks) & $mask32}]
    }
    return [expr {wide([clock seconds]) * 1000}]
}

proc ::BoomFlowCapture::getBridgeInstanceId {} {
    variable bridgeInstanceId

    if {$bridgeInstanceId eq ""} {
        set stamp [::BoomFlowCapture::nowMillis]
        set pid "unknown"
        catch {set pid [pid]}
        set bridgeInstanceId "capture-$pid-$stamp"
    }
    return $bridgeInstanceId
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

# Reusable error-status holder for read-only probing. DboState is only used as a
# scratch buffer for API error codes (which we ignore), so a single instance can
# be shared across the many per-part calls instead of allocating (and leaking) a
# fresh SWIG object every time. This is the same pattern the main BOM traversal
# already uses with its single status object.
proc ::BoomFlowCapture::getSharedDboState {} {
    variable sharedDboState
    if {![info exists sharedDboState] || $sharedDboState eq ""} {
        set sharedDboState [::BoomFlowCapture::newDboState]
    }
    return $sharedDboState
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
    if {[lsearch -exact {DboPart DboLibPart DboPackage DboDevice DboSymbol DboCachePart} $className] >= 0} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::isLibraryContainerClass {className} {
    if {[lsearch -exact {DboLib DboCache DboPackage DboDevice DboSymbol} $className] >= 0} {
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
    set status [::BoomFlowCapture::getSharedDboState]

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
    set status [::BoomFlowCapture::getSharedDboState]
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
                    # propObj is a DboProperty/DboEffectiveProp -- extract its string value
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
    # Keep unannotated prefixes like U?, IC?, R?, VR? -- show them as-is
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
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomFlowCapture::getSharedDboState]] rc candidate
                if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend nextFrontier $candidate
                }
            }

            set occObjs [::BoomFlowCapture::getOccurrencesFromObject $currentObj [::BoomFlowCapture::getSharedDboState]]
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

proc ::BoomFlowCapture::collectIteratorItemsAll {parentObj status createMethodCandidates nextMethodCandidates {debugLabel ""} {maxCount 0}} {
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
                if {$maxCount > 0 && ([llength $allItems] + [llength $items]) >= $maxCount} {
                    break
                }
            }

            if {$debugLabel ne ""} {
                ::BoomFlowCapture::debugLog "collectIterator($debugLabel): $createMethod -> [llength $items] items (next=$usedNextMethod)"
            }

            foreach obj $items {
                ::BoomFlowCapture::appendUniqueObject allItems $obj
                if {$maxCount > 0 && [llength $allItems] >= $maxCount} {
                    catch {delete_DboBaseObjectIter $iterObj}
                    return $allItems
                }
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

proc ::BoomFlowCapture::collectSchematicPageObjects {schematicObj status {debugLabel ""} {readAllPages 1} {maxCount 0}} {
    set normalizedSchematic [::BoomFlowCapture::normalizeSchematicObject $schematicObj $status]
    if {[::BoomFlowCapture::isNullLike $normalizedSchematic]} {
        return {}
    }

    # Some sessions lazy-load pages; this is harmless when pages are already loaded.
    if {$readAllPages} {
        catch {::BoomFlowCapture::invokeMethodWithOptionalStatus $normalizedSchematic ReadAllPages $status}
    }

    return [::BoomFlowCapture::collectIteratorItemsAll \
        $normalizedSchematic \
        $status \
        {NewPagesIter NewPageIter NewSheetsIter NewSheetIter NewViewsIter NewViewIter NewSchematicPagesIter NewSchematicPageIter} \
        {NextPage NextSheet NextView NextSchematicPage Next} \
        $debugLabel \
        $maxCount \
    ]
}

proc ::BoomFlowCapture::getPartObjectsFromPage {pageObj status {debugLabel ""} {maxCount 0} {skipCount 0}} {
    set partObjs {}
    set seenPartCount 0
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
            incr seenPartCount
            if {$skipCount > 0 && $seenPartCount <= $skipCount} {
                continue
            }
            ::BoomFlowCapture::appendUniqueObject partObjs $normalizedObj
            if {$maxCount > 0 && [llength $partObjs] >= $maxCount} {
                break
            }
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
    if {[lsearch -exact {DboInstOccurrence DboOccurrence} $objClass] < 0} {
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
        if {[lsearch -exact [list ":" "/" "\\"] $sepChar] >= 0} {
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

proc ::BoomFlowCapture::getBomCollectTarget {requestOffset requestLimit} {
    if {$requestLimit <= 0} {
        return 0
    }
    return [expr {$requestOffset + $requestLimit + 1}]
}

proc ::BoomFlowCapture::isBomCollectLimitReached {partCount collectTarget} {
    return [expr {$collectTarget > 0 && $partCount >= $collectTarget}]
}

proc ::BoomFlowCapture::remainingBomCollectCapacity {partCount collectTarget} {
    if {$collectTarget <= 0} {
        return 0
    }
    set remaining [expr {$collectTarget - $partCount}]
    if {$remaining < 0} {
        return 0
    }
    return $remaining
}

proc ::BoomFlowCapture::appendPartsWithPageLimited {listVarName pageMapVarName partObjs pageName collectTarget} {
    upvar 1 $listVarName partList
    upvar 1 $pageMapVarName partPageMap
    foreach partObj $partObjs {
        if {[::BoomFlowCapture::isBomCollectLimitReached [llength $partList] $collectTarget]} {
            return 1
        }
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
    return [::BoomFlowCapture::isBomCollectLimitReached [llength $partList] $collectTarget]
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

proc ::BoomFlowCapture::getPartObjectsFromContainer {containerObj status {debugLabel ""} {allowAncestorExpansion 1} {allowDefinitionExpansion 1} {maxCount 0}} {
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
            $maxCount \
        ]
        foreach partObj $partObjs {
            ::BoomFlowCapture::appendUniqueObject rawPartObjs $partObj
            if {$maxCount > 0 && [llength $rawPartObjs] >= $maxCount} {
                break
            }
        }
        if {$maxCount > 0 && [llength $rawPartObjs] >= $maxCount} {
            break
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
        if {[lsearch -exact [list ":" "/" "\\"] $sepChar] >= 0} {
            set suffix [string trim [string range $page [expr {$sLen + 1}] end]]
            if {$suffix eq ""} {
                return $schematic
            }
            return "$schematic/$suffix"
        }
    }

    return "$schematic/$page"
}

proc ::BoomFlowCapture::resolvePartPageName {partObj fallbackPageName {lightweight 0}} {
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
    # Skipped in lightweight mode to avoid the expensive all-property iteration
    # (the dominant source of native-object churn on large designs).
    if {!$lightweight} {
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
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomFlowCapture::getSharedDboState]] rc candidate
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
    array unset partPropsCache
    array set partPropsCache {}
}

proc ::BoomFlowCapture::getAllPartPropertiesCached {partObj} {
    variable partPropsCache

    set key [string trim "$partObj"]
    if {$key eq ""} {
        return [dict create]
    }
    if {[info exists partPropsCache($key)]} {
        return $partPropsCache($key)
    }

    set props [::BoomFlowCapture::getAllPartProperties $partObj]
    set partPropsCache($key) $props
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

proc ::BoomFlowCapture::tryGetTextByMethodNoOut {obj method} {
    set status [::BoomFlowCapture::getSharedDboState]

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

proc ::BoomFlowCapture::resolvePartRefdesLightweight {partObj} {
    # Reannotate must prefer explicit properties. Generic methods such as GetName
    # or GetDisplayName can return object/pin names that look like refdes tokens,
    # which can make the tool rename the wrong physical component.
    foreach propName {"Part Reference" "Reference Designator" "Ref Des" REFDES RefDes Refdes "Component Reference" Designator Reference} {
        set candidate [::BoomFlowCapture::normalizeRefdesToken [::BoomFlowCapture::tryGetPropertyValue $partObj [list $propName]]]
        if {$candidate eq "" || [::BoomFlowCapture::isClearlyInvalidRefdes $candidate]} {
            continue
        }
        return $candidate
    }

    foreach method {GetRefDes GetRefdes GetReferenceDesignator} {
        set candidate [::BoomFlowCapture::normalizeRefdesToken [::BoomFlowCapture::tryGetTextByMethodNoOut $partObj $method]]
        if {$candidate eq "" || [::BoomFlowCapture::isClearlyInvalidRefdes $candidate]} {
            continue
        }
        return $candidate
    }

    return ""
}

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

proc ::BoomFlowCapture::buildBomItemJson {pageName partObj {lightweight 0}} {
    if {$lightweight} {
        set refdes [::BoomFlowCapture::resolvePartRefdesLightweight $partObj]
        if {[::BoomFlowCapture::isClearlyInvalidRefdes $refdes]} {
            return ""
        }
        return [::BoomFlowCapture::jsonObject [list \
            "refdes" [::BoomFlowCapture::jsonString $refdes] \
            "value" [::BoomFlowCapture::jsonString ""] \
            "footprint" [::BoomFlowCapture::jsonString ""] \
            "partName" [::BoomFlowCapture::jsonString ""] \
            "quantity" 1 \
            "schematicPage" [::BoomFlowCapture::jsonString $pageName] \
            "objectKey" [::BoomFlowCapture::jsonString [string trim "$partObj"]] \
            "properties" "{}" \
        ]]
    }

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
            if {[lsearch -exact {Reference Value Footprint PartName} $pKey] < 0} {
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
        "objectKey" [::BoomFlowCapture::jsonString [string trim "$partObj"]] \
        "properties" $propsJson \
    ]]
}

proc ::BoomFlowCapture::getBomDataCursorResultJson {paramsJson} {
    set designName "Capture"
    set itemJsonList {}
    set message "MVP bridge connected. No parts found in active design."
    set errorDetail ""
    set schematicCount 0
    set pageCount 0
    set startPageIndex [::BoomFlowCapture::jsonGetInt $paramsJson pageIndex 0]
    set startPartIndex [::BoomFlowCapture::jsonGetInt $paramsJson partIndex 0]
    set requestLimit [::BoomFlowCapture::jsonGetInt $paramsJson limit 300]
    if {$startPageIndex < 0} { set startPageIndex 0 }
    if {$startPartIndex < 0} { set startPartIndex 0 }
    if {$requestLimit <= 0} { set requestLimit 300 }
    if {$requestLimit > 300} { set requestLimit 300 }
    set nextPageIndex $startPageIndex
    set nextPartIndex $startPartIndex
    set hasMore 0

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

        set useActiveDesignOnly [::BoomFlowCapture::jsonGetBoolean $paramsJson useActiveDesign 0]
        set designPath [expr {$useActiveDesignOnly ? "" : [::BoomFlowCapture::jsonGetString $paramsJson designPath ""]}]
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

        set schematicObjs [::BoomFlowCapture::collectDesignSchematicObjects $designObj $status "cursor-design-schematics"]
        set schematicObjs [::BoomFlowCapture::filterSchematicsToRoot $designObj $schematicObjs $status "cursor-bom"]
        set schematicCount [llength $schematicObjs]
        ::BoomFlowCapture::log [format "getBomData(cursor): begin startPage=%d startPart=%d limit=%d schematics=%d" \
            $startPageIndex $startPartIndex $requestLimit $schematicCount]

        if {[llength $schematicObjs] == 0} {
            foreach method {GetRootSchematic GetSchematic} {
                lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $designObj $method $status] candidateRc candidate
                if {$candidateRc == 0 && ![::BoomFlowCapture::isNullLike $candidate]} {
                    lappend schematicObjs $candidate
                    set schematicCount [llength $schematicObjs]
                    break
                }
            }
        }

        set pageGlobalIndex 0
        set selectedPartObjs {}
        set partPageMap [dict create]
        set stopScan 0

        foreach schematicObj $schematicObjs {
            if {$stopScan} { break }

            set schematicName ""
            foreach nameMethod {GetPageName GetName GetDisplayName GetTitle} {
                set candidate [::BoomFlowCapture::tryGetTextByMethod $schematicObj $nameMethod]
                if {$candidate ne "" && ![regexp -nocase {\.dsn$} $candidate]} {
                    set schematicName $candidate
                    break
                }
            }
            if {$schematicName eq ""} {
                set schematicName "Schematic [expr {$pageGlobalIndex + 1}]"
            }

            set pageObjs [::BoomFlowCapture::collectSchematicPageObjects $schematicObj $status "cursor-schematic-pages" 0]
            if {[llength $pageObjs] == 0} {
                set pageObjs [list $schematicObj]
            }
            ::BoomFlowCapture::log [format "getBomData(cursor): schematic pageCandidates=%d startPage=%d" \
                [llength $pageObjs] $startPageIndex]

            foreach pageObj $pageObjs {
                if {$pageGlobalIndex < $startPageIndex} {
                    incr pageGlobalIndex
                    continue
                }

                incr pageCount
                set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
                if {$pageName eq ""} {
                    set pageName $schematicName
                }
                set pageName [::BoomFlowCapture::composeSchematicPageName $schematicName $pageName]
                set skipCount [expr {$pageGlobalIndex == $startPageIndex ? $startPartIndex : 0}]

                set remaining [expr {$requestLimit - [llength $selectedPartObjs]}]
                if {$remaining <= 0} {
                    set hasMore 1
                    set nextPageIndex $pageGlobalIndex
                    set nextPartIndex $skipCount
                    set stopScan 1
                    break
                }

                set probeLimit [expr {$remaining + 1}]
                if {[llength $pageObjs] == 1 && [string trim "$pageObj"] eq [string trim "$schematicObj"]} {
                    set rawLimit [expr {$skipCount + $probeLimit}]
                    ::BoomFlowCapture::log [format "getBomData(cursor): collect schematicPage=%d skip=%d limit=%d" \
                        $pageGlobalIndex $skipCount $rawLimit]
                    set pagePartObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "cursor-schematic-parts" 0 0 $rawLimit]
                    if {$skipCount > 0} {
                        set pagePartObjs [lrange $pagePartObjs $skipCount end]
                    }
                    if {[llength $pagePartObjs] > $probeLimit} {
                        set pagePartObjs [lrange $pagePartObjs 0 [expr {$probeLimit - 1}]]
                    }
                } else {
                    ::BoomFlowCapture::log [format "getBomData(cursor): collect page=%d skip=%d limit=%d" \
                        $pageGlobalIndex $skipCount $probeLimit]
                    set pagePartObjs [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status "cursor-page-parts" $probeLimit $skipCount]
                }
                ::BoomFlowCapture::log [format "getBomData(cursor): collected page=%d parts=%d selectedBefore=%d" \
                    $pageGlobalIndex [llength $pagePartObjs] [llength $selectedPartObjs]]

                if {[llength $pagePartObjs] > $remaining} {
                    set usablePartObjs [lrange $pagePartObjs 0 [expr {$remaining - 1}]]
                    ::BoomFlowCapture::appendPartsWithPage selectedPartObjs partPageMap $usablePartObjs $pageName
                    set hasMore 1
                    set nextPageIndex $pageGlobalIndex
                    set nextPartIndex [expr {$skipCount + $remaining}]
                    set stopScan 1
                    break
                }

                ::BoomFlowCapture::appendPartsWithPage selectedPartObjs partPageMap $pagePartObjs $pageName
                set nextPageIndex [expr {$pageGlobalIndex + 1}]
                set nextPartIndex 0

                if {[llength $selectedPartObjs] >= $requestLimit} {
                    set hasMore 1
                    set stopScan 1
                    break
                }
                incr pageGlobalIndex
            }
        }

        set buildIndex 0
        foreach partObj $selectedPartObjs {
            set pageName "Unknown Page"
            if {[dict exists $partPageMap $partObj]} {
                set pageName [dict get $partPageMap $partObj]
            }
            set itemJson [::BoomFlowCapture::buildBomItemJson $pageName $partObj 1]
            if {$itemJson ne ""} {
                lappend itemJsonList $itemJson
            }
            incr buildIndex
            if {$buildIndex % 25 == 0} {
                ::BoomFlowCapture::log [format "getBomData(cursor): builtItems=%d" $buildIndex]
            }
        }

        ::BoomFlowCapture::log [format "getBomData(cursor): schematics=%d pagesScanned=%d returned=%d startPage=%d startPart=%d nextPage=%d nextPart=%d hasMore=%d" \
            $schematicCount $pageCount [llength $itemJsonList] $startPageIndex $startPartIndex $nextPageIndex $nextPartIndex $hasMore]

        if {[llength $itemJsonList] > 0} {
            set message [format "BOM extracted from active design (%d parts)." [llength $itemJsonList]]
        }
    } errorMessage]

    if {$rc != 0} {
        set message "BOM extraction failed. Returning empty result."
        set errorDetail "$errorMessage"
        ::BoomFlowCapture::log "getBomData(cursor) failed: $errorDetail"
    }

    set resultPairs [list \
        "designName" [::BoomFlowCapture::jsonString $designName] \
        "totalParts" [llength $itemJsonList] \
        "items" [::BoomFlowCapture::jsonArray $itemJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
        "paginationMode" [::BoomFlowCapture::jsonString "cursor"] \
        "returnedCount" [llength $itemJsonList] \
        "nextPageIndex" $nextPageIndex \
        "nextPartIndex" $nextPartIndex \
        "hasMore" [expr {$hasMore ? "true" : "false"}] \
    ]

    if {$errorDetail ne ""} {
        lappend resultPairs "errorDetail" [::BoomFlowCapture::jsonString $errorDetail]
    }

    return [::BoomFlowCapture::jsonObject $resultPairs]
}

proc ::BoomFlowCapture::getBomDataResultJson {paramsJson} {
    if {[string equal -nocase [::BoomFlowCapture::jsonGetString $paramsJson paginationMode ""] "cursor"]} {
        return [::BoomFlowCapture::getBomDataCursorResultJson $paramsJson]
    }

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

    # Optional request controls (all backward compatible):
    #   lightweight: skip footprint/partName + all-properties iteration (refdes/value/page only)
    #   offset/limit: paginate over the collected part list so a single request does a
    #                 bounded amount of native work and returns a bounded payload.
    set lightweight [::BoomFlowCapture::jsonGetBoolean $paramsJson lightweight 0]
    set requestOffset [::BoomFlowCapture::jsonGetInt $paramsJson offset 0]
    set requestLimit [::BoomFlowCapture::jsonGetInt $paramsJson limit 0]
    if {$requestOffset < 0} { set requestOffset 0 }
    if {$requestLimit < 0} { set requestLimit 0 }
    set totalCandidates 0
    set sliceNextOffset $requestOffset
    set sliceHasMore 0
    set collectTarget [::BoomFlowCapture::getBomCollectTarget $requestOffset $requestLimit]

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
                if {[::BoomFlowCapture::isBomCollectLimitReached [llength $uniquePartObjs] $collectTarget]} {
                    break
                }
                incr pageCount
                set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
                if {$pageName eq ""} {
                    set pageName "Unknown Page"
                }
                set remaining [::BoomFlowCapture::remainingBomCollectCapacity [llength $uniquePartObjs] $collectTarget]
                set pagePartObjs [::BoomFlowCapture::getPartObjectsFromContainer $pageObj $status "design-page-parts" 0 0 $remaining]
                if {[::BoomFlowCapture::appendPartsWithPageLimited uniquePartObjs partPageMap $pagePartObjs $pageName $collectTarget]} {
                    break
                }
            }
        }

        # Phase 2: Iterate schematics -- in OrCAD Dbo, each schematic IS a page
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
            if {[::BoomFlowCapture::isBomCollectLimitReached [llength $uniquePartObjs] $collectTarget]} {
                break
            }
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
            set readAllPages [expr {!($lightweight && $requestLimit > 0)}]
            set pageObjs [::BoomFlowCapture::collectSchematicPageObjects $schematicObj $status "schematic-pages" $readAllPages]

            if {[llength $pageObjs] > 0} {
                set partCountBeforePages [llength $uniquePartObjs]
                foreach pageObj $pageObjs {
                    if {[::BoomFlowCapture::isBomCollectLimitReached [llength $uniquePartObjs] $collectTarget]} {
                        break
                    }
                    incr pageCount
                    set pageName [::BoomFlowCapture::tryGetObjectName $pageObj]
                    if {$pageName eq ""} {
                        set pageName $schematicName
                    }
                    set pageName [::BoomFlowCapture::composeSchematicPageName $schematicName $pageName]

                    set remaining [::BoomFlowCapture::remainingBomCollectCapacity [llength $uniquePartObjs] $collectTarget]
                    set partObjs [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status "schematic-page-parts" $remaining]
                    if {[::BoomFlowCapture::appendPartsWithPageLimited uniquePartObjs partPageMap $partObjs $pageName $collectTarget]} {
                        break
                    }
                }
                if {[llength $pageObjs] <= 1 && [llength $uniquePartObjs] == $partCountBeforePages && ![::BoomFlowCapture::isBomCollectLimitReached [llength $uniquePartObjs] $collectTarget]} {
                    set remaining [::BoomFlowCapture::remainingBomCollectCapacity [llength $uniquePartObjs] $collectTarget]
                    set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "schematic-parts-page-fallback" 0 1 $remaining]
                    set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
                    ::BoomFlowCapture::appendPartsWithPageLimited uniquePartObjs partPageMap $schematicPartObjs $schematicName $collectTarget
                }
            } else {
                # Get parts directly from the schematic when the schematic itself is the page.
                set remaining [::BoomFlowCapture::remainingBomCollectCapacity [llength $uniquePartObjs] $collectTarget]
                set schematicPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $schematicObj $status "schematic-parts" 0 0 $remaining]
                set directSchematicPartCount [expr {$directSchematicPartCount + [llength $schematicPartObjs]}]
                ::BoomFlowCapture::appendPartsWithPageLimited uniquePartObjs partPageMap $schematicPartObjs $schematicName $collectTarget
            }
        }

        # Phase 4: Use design-level parts if nothing found from schematics/pages
        set designPartObjs {}
        set expandedDesignPartObjs {}
        if {![::BoomFlowCapture::isBomCollectLimitReached [llength $uniquePartObjs] $collectTarget] && !($lightweight && $requestLimit > 0 && [llength $uniquePartObjs] > 0)} {
            set remaining [::BoomFlowCapture::remainingBomCollectCapacity [llength $uniquePartObjs] $collectTarget]
            set designPartObjs [::BoomFlowCapture::getPartObjectsFromContainer $designObj $status "design-parts" 1 1 $remaining]
            set directDesignPartCount [llength $designPartObjs]
            set expandedDesignPartObjs [::BoomFlowCapture::expandDefinitionPartsToInstances $designPartObjs $status "design-parts-expand"]
            set expandedDesignPartCount [llength $expandedDesignPartObjs]
        }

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
            ::BoomFlowCapture::appendPartsWithPageLimited uniquePartObjs partPageMap $expandedDesignPartObjs $designLevelFallbackPage $collectTarget
        }

        set bomDebugCount 0
        set totalCandidates [llength $uniquePartObjs]
        set sliceStart $requestOffset
        if {$sliceStart > $totalCandidates} {
            set sliceStart $totalCandidates
        }
        if {$requestLimit > 0} {
            set sliceEnd [expr {$sliceStart + $requestLimit}]
            if {$sliceEnd > $totalCandidates} {
                set sliceEnd $totalCandidates
            }
        } else {
            set sliceEnd $totalCandidates
        }
        set sliceNextOffset $sliceEnd
        set sliceHasMore [expr {$sliceEnd < $totalCandidates ? 1 : 0}]

        set sliceParts {}
        if {$sliceEnd > $sliceStart} {
            set sliceParts [lrange $uniquePartObjs $sliceStart [expr {$sliceEnd - 1}]]
        }
        foreach partObj $sliceParts {
            set fallbackPageName "Unknown Page"
            if {[dict exists $partPageMap $partObj]} {
                set fallbackPageName [dict get $partPageMap $partObj]
            }
            set pageName [::BoomFlowCapture::resolvePartPageName $partObj $fallbackPageName $lightweight]
            set pageRootName $pageName
            set slashIdx [string first "/" $pageRootName]
            if {$slashIdx >= 0} {
                set pageRootName [string range $pageRootName 0 [expr {$slashIdx - 1}]]
            }
            if {[::BoomFlowCapture::isBackupLikeSchematicName $pageRootName]} {
                continue
            }
            set itemJson [::BoomFlowCapture::buildBomItemJson $pageName $partObj $lightweight]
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
        "total" $totalCandidates \
        "offset" $requestOffset \
        "returnedCount" [llength $itemJsonList] \
        "nextOffset" $sliceNextOffset \
        "hasMore" [expr {$sliceHasMore ? "true" : "false"}] \
    ]

    if {$errorDetail ne ""} {
        lappend resultPairs "errorDetail" [::BoomFlowCapture::jsonString $errorDetail]
    }

    return [::BoomFlowCapture::jsonObject $resultPairs]
}

proc ::BoomFlowCapture::trySetPropertyValue {partObj propName newValue} {
    set status [::BoomFlowCapture::getSharedDboState]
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

proc ::BoomFlowCapture::jsonGetString {jsonText key {defaultValue ""}} {
    if {[regexp [format {"%s"[ \t\r\n]*:[ \t\r\n]*"([^"]*)"} $key] $jsonText _ value]} {
        return [string trim "$value"]
    }
    return $defaultValue
}

proc ::BoomFlowCapture::jsonGetRawString {jsonText key {defaultValue ""}} {
    if {[regexp [format {"%s"[ \t\r\n]*:[ \t\r\n]*"((?:[^"\\]|\\.)*)"} $key] $jsonText _ rawValue]} {
        return [string map [list {\\} "\\" {\"} "\"" {\/} "/" {\n} "\n" {\r} "\r" {\t} "\t"] $rawValue]
    }
    return $defaultValue
}

proc ::BoomFlowCapture::jsonGetBoolean {jsonText key {defaultValue 0}} {
    if {[regexp [format {"%s"[ \t\r\n]*:[ \t\r\n]*(true|false|1|0)} $key] $jsonText _ value]} {
        set lowered [string tolower [string trim "$value"]]
        return [expr {$lowered eq "true" || $lowered eq "1"}]
    }
    if {[regexp [format {"%s"[ \t\r\n]*:[ \t\r\n]*"(true|false|1|0)"} $key] $jsonText _ value]} {
        set lowered [string tolower [string trim "$value"]]
        return [expr {$lowered eq "true" || $lowered eq "1"}]
    }
    return $defaultValue
}

proc ::BoomFlowCapture::jsonHasKey {jsonText key} {
    return [expr {[regexp [format {"%s"[ \t\r\n]*:} $key] $jsonText] ? 1 : 0}]
}

proc ::BoomFlowCapture::jsonGetInt {jsonText key {defaultValue 0}} {
    if {[regexp [format {"%s"[ \t\r\n]*:[ \t\r\n]*"?(-?[0-9]+)"?} $key] $jsonText _ value]} {
        if {[catch {set parsed [expr {int($value)}]}] == 0} {
            return $parsed
        }
    }
    return $defaultValue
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
    # DboPortInst* are component pins, not schematic ports -- check first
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

proc ::BoomFlowCapture::isPartInstanceLikeObject {obj} {
    set className [::BoomFlowCapture::getDboClassName $obj]
    if {$className ne "" && [regexp -nocase {(Pin|PortInst|Connector)} $className]} {
        return 0
    }
    if {[::BoomFlowCapture::objectTypeMatchesAny $obj {DboBaseObject_PART_INST}]} {
        return 1
    }
    set objectType [::BoomFlowCapture::getObjectTypeValue $obj]
    if {[catch {expr {$objectType == 13}} isPartType] == 0 && $isPartType} {
        return 1
    }
    if {$className eq ""} {
        return 0
    }
    if {[regexp -nocase {^Dbo(PartInst|PlacedInst|CompInst|HierBlockInst)$} $className]} {
        return 1
    }
    if {[regexp -nocase {PartInst(Occ)?$} $className]} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::normalizeSelectionObject {obj} {
    set currentObj $obj
    for {set depth 0} {$depth < 4} {incr depth} {
        if {[::BoomFlowCapture::isOffpageLikeObject $currentObj]} {
            break
        }
        set shouldPromote [expr {[::BoomFlowCapture::isDisplayPropObject $currentObj] || [::BoomFlowCapture::isAliasObject $currentObj] || [::BoomFlowCapture::isWireLikeObject $currentObj]}]
        if {!$shouldPromote} {
            break
        }
        set ownerObj ""
        foreach method {GetOwner GetParent GetObject} {
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $currentObj $method [::BoomFlowCapture::newDboState]] rc candidateObj
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $candidateObj]} {
                set ownerObj $candidateObj
                break
            }
        }
        if {[::BoomFlowCapture::isNullLike $ownerObj]} {
            break
        }
        if {[::BoomFlowCapture::isOffpageLikeObject $ownerObj] ||
            [::BoomFlowCapture::isDisplayPropObject $currentObj] ||
            [::BoomFlowCapture::isAliasObject $currentObj]} {
            set currentObj $ownerObj
            continue
        }
        break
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
    if {[::BoomFlowCapture::isOffpageLikeObject $obj]} {
        return "offpage"
    }
    if {[::BoomFlowCapture::isWireLikeObject $obj]} {
        return "wire"
    }
    if {[::BoomFlowCapture::isPinLikeObject $obj]} {
        return "pin"
    }
    if {[::BoomFlowCapture::isPortLikeObject $obj]} {
        return "port"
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

proc ::BoomFlowCapture::registerNetSource {varName obj netName sourceKind {sourceKey ""}} {
    upvar 1 $varName sourceMap
    if {$netName eq ""} {
        return
    }
    if {$sourceKey eq ""} {
        set sourceKey $netName
    }
    if {[dict exists $sourceMap $sourceKey]} {
        set sourceInfo [dict get $sourceMap $sourceKey]
        dict set sourceInfo objectCount [expr {[dict get $sourceInfo objectCount] + 1}]
        dict set sourceMap $sourceKey $sourceInfo
        return
    }
    dict set sourceMap $sourceKey [dict create \
        netName $netName \
        object $obj \
        sourceKind $sourceKind \
        objectCount 1 \
    ]
}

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

proc ::BoomFlowCapture::estimateNetAliasWidthDoc {netName} {
    set charCount [string length [string trim "$netName"]]
    set widthDoc [expr {$charCount * 6}]
    if {$widthDoc < 50} {
        set widthDoc 50
    }
    return $widthDoc
}

proc ::BoomFlowCapture::computeWireNetHorizontalLengthDoc {netNames} {
    set horizontalLengthDoc 100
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
    set requiredHorizontalDoc [expr {$labelWidthDoc + $pinClearanceDoc + $aliasInsetDoc}]
    if {$horizontalLengthDoc < $requiredHorizontalDoc} {
        set horizontalLengthDoc $requiredHorizontalDoc
    }
    if {$horizontalLengthOverrideDoc ne "" && $horizontalLengthDoc < $horizontalLengthOverrideDoc} {
        set horizontalLengthDoc $horizontalLengthOverrideDoc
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

    foreach bboxMethod {GetBoundingBox GetBBox GetBox GetBounds} {
        foreach bboxArgs [list [list] [list $status]] {
            lassign [::BoomFlowCapture::invokeMethod $baseObj $bboxMethod $bboxArgs] rc bbox
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $bbox]} {
                if {[catch {
                    set topLeft [DboTclHelper_sGetCRectTopLeft $bbox]
                    set bottomRight [DboTclHelper_sGetCRectBottomRight $bbox]
                }] != 0} {
                    continue
                }
                if {![::BoomFlowCapture::isNullLike $topLeft] && ![::BoomFlowCapture::isNullLike $bottomRight]} {
                    return [list \
                        [DboTclHelper_sGetCPointX $topLeft] \
                        [DboTclHelper_sGetCPointY $topLeft] \
                        [DboTclHelper_sGetCPointX $bottomRight] \
                        [DboTclHelper_sGetCPointY $bottomRight] \
                    ]
                }
            }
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

proc ::BoomFlowCapture::getRawObjectBoundsDoc {obj} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return ""
    }

    set status [::BoomFlowCapture::newDboState]
    foreach bboxMethod {GetBoundingBox GetBBox GetBox GetBounds} {
        foreach bboxArgs [list [list] [list $status]] {
            lassign [::BoomFlowCapture::invokeMethod $obj $bboxMethod $bboxArgs] rc bbox
            if {$rc == 0 && ![::BoomFlowCapture::isNullLike $bbox]} {
                if {[catch {
                    set topLeft [DboTclHelper_sGetCRectTopLeft $bbox]
                    set bottomRight [DboTclHelper_sGetCRectBottomRight $bbox]
                    set leftX [DboTclHelper_sGetCPointX $topLeft]
                    set topY [DboTclHelper_sGetCPointY $topLeft]
                    set rightX [DboTclHelper_sGetCPointX $bottomRight]
                    set bottomY [DboTclHelper_sGetCPointY $bottomRight]
                }] != 0} {
                    continue
                }
                return [::BoomFlowCapture::normalizeBoundsDoc [list $leftX $topY $rightX $bottomY]]
            }
        }
    }
    return ""
}

proc ::BoomFlowCapture::boundsIntersectDoc {firstBounds secondBounds {clearance 0.0}} {
    set a [::BoomFlowCapture::normalizeBoundsDoc $firstBounds]
    set b [::BoomFlowCapture::normalizeBoundsDoc $secondBounds]
    if {$a eq "" || $b eq ""} {
        return 0
    }
    lassign $a aMinX aMinY aMaxX aMaxY
    lassign $b bMinX bMinY bMaxX bMaxY
    return [expr {
        double($aMinX) <= double($bMaxX) + $clearance &&
        double($aMaxX) >= double($bMinX) - $clearance &&
        double($aMinY) <= double($bMaxY) + $clearance &&
        double($aMaxY) >= double($bMinY) - $clearance
    }]
}

proc ::BoomFlowCapture::offsetBoundsDoc {bounds offsetX offsetY} {
    set normalizedBounds [::BoomFlowCapture::normalizeBoundsDoc $bounds]
    if {$normalizedBounds eq ""} {
        return ""
    }
    lassign $normalizedBounds minX minY maxX maxY
    return [list \
        [expr {double($minX) + double($offsetX)}] \
        [expr {double($minY) + double($offsetY)}] \
        [expr {double($maxX) + double($offsetX)}] \
        [expr {double($maxY) + double($offsetY)}] \
    ]
}

proc ::BoomFlowCapture::getWireEndpointsDoc {obj} {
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

    if {[catch {
        set startX [DboTclHelper_sGetCPointX $startPoint]
        set startY [DboTclHelper_sGetCPointY $startPoint]
        set endX [DboTclHelper_sGetCPointX $endPoint]
        set endY [DboTclHelper_sGetCPointY $endPoint]
    }] != 0} {
        return ""
    }

    return [list $startX $startY $endX $endY]
}

proc ::BoomFlowCapture::pointsNearDoc {x1 y1 x2 y2 {tolerance 3.0}} {
    return [expr {abs(double($x1) - double($x2)) <= $tolerance && abs(double($y1) - double($y2)) <= $tolerance}]
}

proc ::BoomFlowCapture::pointInExpandedBoundsDoc {pointX pointY bounds {tolerance 8.0}} {
    if {$bounds eq "" || [llength $bounds] < 4} {
        return 0
    }

    lassign $bounds minX minY maxX maxY
    if {$minX > $maxX} {
        set tmp $minX
        set minX $maxX
        set maxX $tmp
    }
    if {$minY > $maxY} {
        set tmp $minY
        set minY $maxY
        set maxY $tmp
    }

    return [expr {
        double($pointX) >= double($minX) - $tolerance &&
        double($pointX) <= double($maxX) + $tolerance &&
        double($pointY) >= double($minY) - $tolerance &&
        double($pointY) <= double($maxY) + $tolerance
    }]
}

proc ::BoomFlowCapture::pointOnWireSegmentDoc {pointX pointY startX startY endX endY {tolerance 3.0}} {
    set deltaX [expr {abs(double($endX) - double($startX))}]
    set deltaY [expr {abs(double($endY) - double($startY))}]
    set minX [expr {$startX < $endX ? $startX : $endX}]
    set maxX [expr {$startX > $endX ? $startX : $endX}]
    set minY [expr {$startY < $endY ? $startY : $endY}]
    set maxY [expr {$startY > $endY ? $startY : $endY}]

    if {$deltaX >= $deltaY} {
        set lineY [expr {(double($startY) + double($endY)) / 2.0}]
        return [expr {
            abs(double($pointY) - $lineY) <= $tolerance &&
            double($pointX) >= double($minX) - $tolerance &&
            double($pointX) <= double($maxX) + $tolerance
        }]
    }

    set lineX [expr {(double($startX) + double($endX)) / 2.0}]
    return [expr {
        abs(double($pointX) - $lineX) <= $tolerance &&
        double($pointY) >= double($minY) - $tolerance &&
        double($pointY) <= double($maxY) + $tolerance
    }]
}

proc ::BoomFlowCapture::wireEndpointsSameDoc {firstEndpoints secondEndpoints {tolerance 3.0}} {
    if {$firstEndpoints eq "" || $secondEndpoints eq "" || [llength $firstEndpoints] < 4 || [llength $secondEndpoints] < 4} {
        return 0
    }

    lassign $firstEndpoints firstStartX firstStartY firstEndX firstEndY
    lassign $secondEndpoints secondStartX secondStartY secondEndX secondEndY
    if {[::BoomFlowCapture::pointsNearDoc $firstStartX $firstStartY $secondStartX $secondStartY $tolerance] &&
        [::BoomFlowCapture::pointsNearDoc $firstEndX $firstEndY $secondEndX $secondEndY $tolerance]} {
        return 1
    }
    if {[::BoomFlowCapture::pointsNearDoc $firstStartX $firstStartY $secondEndX $secondEndY $tolerance] &&
        [::BoomFlowCapture::pointsNearDoc $firstEndX $firstEndY $secondStartX $secondStartY $tolerance]} {
        return 1
    }
    return 0
}

proc ::BoomFlowCapture::distanceToBoundsDoc {pointX pointY bounds} {
    if {$bounds eq "" || [llength $bounds] < 4} {
        return ""
    }

    lassign $bounds minX minY maxX maxY
    if {$minX > $maxX} {
        set tmp $minX
        set minX $maxX
        set maxX $tmp
    }
    if {$minY > $maxY} {
        set tmp $minY
        set minY $maxY
        set maxY $tmp
    }

    set clampedX [expr {double($pointX) < double($minX) ? double($minX) : (double($pointX) > double($maxX) ? double($maxX) : double($pointX))}]
    set clampedY [expr {double($pointY) < double($minY) ? double($minY) : (double($pointY) > double($maxY) ? double($maxY) : double($pointY))}]
    set dx [expr {double($pointX) - $clampedX}]
    set dy [expr {double($pointY) - $clampedY}]
    return [expr {sqrt($dx * $dx + $dy * $dy)}]
}

proc ::BoomFlowCapture::nearestPartDistanceDoc {pageObj pointX pointY} {
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return ""
    }

    set bestDistance ""
    set status [::BoomFlowCapture::newDboState]
    foreach partObj [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status] {
        set distance [::BoomFlowCapture::distanceToBoundsDoc $pointX $pointY [::BoomFlowCapture::getObjectBoundsDoc $partObj]]
        if {$distance eq ""} {
            continue
        }
        if {$bestDistance eq "" || $distance < $bestDistance} {
            set bestDistance $distance
        }
    }
    return $bestDistance
}

proc ::BoomFlowCapture::directionNameFromVectorDoc {deltaX deltaY {fallback ""}} {
    if {abs(double($deltaX)) >= abs(double($deltaY))} {
        if {$deltaX > 0} { return "right" }
        if {$deltaX < 0} { return "left" }
    } else {
        if {$deltaY < 0} { return "up" }
        if {$deltaY > 0} { return "down" }
    }
    return $fallback
}

proc ::BoomFlowCapture::getPinDirectionFromPointMethodsDoc {pinObj {fallback ""}} {
    foreach pointPair [list \
        [list GetOffsetStartPoint GetOffsetHotSpot] \
        [list GetStartPoint GetHotSpot] \
    ] {
        lassign $pointPair startMethod hotSpotMethod
        set startPoint [::BoomFlowCapture::tryGetPointDocByMethod $pinObj $startMethod]
        set hotSpotPoint [::BoomFlowCapture::tryGetPointDocByMethod $pinObj $hotSpotMethod]
        if {$startPoint eq "" || $hotSpotPoint eq ""} {
            continue
        }

        lassign $startPoint startX startY
        lassign $hotSpotPoint hotSpotX hotSpotY
        set deltaX [expr {double($hotSpotX) - double($startX)}]
        set deltaY [expr {double($hotSpotY) - double($startY)}]
        if {abs($deltaX) < 0.001 && abs($deltaY) < 0.001} {
            continue
        }

        set directionName [::BoomFlowCapture::directionNameFromVectorDoc $deltaX $deltaY $fallback]
        if {$directionName ne ""} {
            ::BoomFlowCapture::log "pin direction: $startMethod->$hotSpotMethod delta=($deltaX,$deltaY) dir=$directionName"
            return $directionName
        }
    }
    return $fallback
}

proc ::BoomFlowCapture::getPinHotSpotPointDoc {pinObj} {
    set point [::BoomFlowCapture::tryGetPointDocByMethod $pinObj GetOffsetHotSpot]
    if {$point ne ""} {
        return $point
    }
    set point [::BoomFlowCapture::tryGetPointDocByMethod $pinObj GetHotSpot]
    if {$point ne ""} {
        return $point
    }
    return ""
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

proc ::BoomFlowCapture::resolveActiveDesignForCommand {} {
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

    return [list $designObj $status]
}

proc ::BoomFlowCapture::sanitizeFileStem {value {fallback "capture_design"}} {
    set stem [file rootname [file tail [string trim "$value"]]]
    if {$stem eq "" || $stem eq "."} {
        set stem $fallback
    }
    regsub -all {[^A-Za-z0-9_.-]+} $stem "_" stem
    if {$stem eq ""} {
        set stem $fallback
    }
    return $stem
}

proc ::BoomFlowCapture::getDesignOutputInfo {designObj} {
    set designName [::BoomFlowCapture::tryGetObjectName $designObj]
    if {$designName eq ""} {
        set designName "Capture"
    }

    set outputDir [::BoomFlowCapture::getBridgeDir]
    if {[regexp -nocase {\.((dsn)|(opj))$} $designName]} {
        if {[catch {set normalizedPath [file normalize $designName]}] == 0} {
            set candidateDir [file dirname $normalizedPath]
            if {[file isdirectory $candidateDir]} {
                set outputDir $candidateDir
            }
        }
    }

    catch {file mkdir $outputDir}
    return [dict create \
        designName $designName \
        outputDir $outputDir \
        fileStem [::BoomFlowCapture::sanitizeFileStem $designName] \
    ]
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

proc ::BoomFlowCapture::connectorSideFromDirectionName {directionName fallbackSide} {
    if {$directionName eq "left"} {
        return "left"
    }
    if {$directionName eq "right"} {
        return "right"
    }
    return $fallbackSide
}

proc ::BoomFlowCapture::wireEndpointConnectionScoreDoc {pageObj wireObj pointX pointY} {
    if {[::BoomFlowCapture::isNullLike $pageObj]} {
        return 0
    }

    set score 0
    set status [::BoomFlowCapture::newDboState]
    foreach partObj [::BoomFlowCapture::getPartObjectsFromPage $pageObj $status] {
        set bounds [::BoomFlowCapture::getObjectBoundsDoc $partObj]
        if {[::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 10.0]} {
            incr score 100
            break
        }
    }

    foreach connectObj [concat [::BoomFlowCapture::collectPagePorts $pageObj] [::BoomFlowCapture::collectPageOffpages $pageObj]] {
        set bounds [::BoomFlowCapture::getObjectBoundsDoc $connectObj]
        if {[::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 8.0]} {
            incr score 50
            continue
        }

        foreach cmethod {GetHotSpot GetStartPoint GetOrigin GetLocation GetPosition} {
            set cStatus [::BoomFlowCapture::newDboState]
            lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $connectObj $cmethod $cStatus] rc location
            if {$rc != 0 || [::BoomFlowCapture::isNullLike $location]} {
                continue
            }
            if {[catch {
                set cx [DboTclHelper_sGetCPointX $location]
                set cy [DboTclHelper_sGetCPointY $location]
            }] != 0} {
                continue
            }
            if {[::BoomFlowCapture::pointsNearDoc $pointX $pointY $cx $cy 8.0]} {
                incr score 50
                break
            }
        }
    }

    set wireKey [string trim "$wireObj"]
    set selectedEndpoints [::BoomFlowCapture::getWireEndpointsDoc $wireObj]
    foreach otherWire [::BoomFlowCapture::collectPageWires $pageObj] {
        if {[string trim "$otherWire"] eq $wireKey} {
            continue
        }

        set endpoints [::BoomFlowCapture::getWireEndpointsDoc $otherWire]
        if {$endpoints eq ""} {
            continue
        }
        if {[::BoomFlowCapture::wireEndpointsSameDoc $selectedEndpoints $endpoints 3.0]} {
            continue
        }

        lassign $endpoints otherStartX otherStartY otherEndX otherEndY
        if {[::BoomFlowCapture::pointsNearDoc $pointX $pointY $otherStartX $otherStartY 4.0] ||
            [::BoomFlowCapture::pointsNearDoc $pointX $pointY $otherEndX $otherEndY 4.0]} {
            incr score 30
            continue
        }
        if {[::BoomFlowCapture::pointOnWireSegmentDoc $pointX $pointY $otherStartX $otherStartY $otherEndX $otherEndY 4.0]} {
            incr score 20
        }
    }

    return $score
}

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

proc ::BoomFlowCapture::resolveWirePlacementDoc {obj connectorSide {pageObj ""}} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]
    set endpoints [::BoomFlowCapture::getWireEndpointsDoc $baseObj]
    if {$endpoints eq ""} {
        return ""
    }

    lassign $endpoints startX startY endX endY
    set startScore 0
    set endScore 0
    set startDistance ""
    set endDistance ""
    set anchorName ""
    set reason "fallback"

    if {![::BoomFlowCapture::isNullLike $pageObj]} {
        set startScore [::BoomFlowCapture::wireEndpointConnectionScoreDoc $pageObj $baseObj $startX $startY]
        set endScore [::BoomFlowCapture::wireEndpointConnectionScoreDoc $pageObj $baseObj $endX $endY]
        if {$startScore != $endScore} {
            if {$startScore < $endScore} {
                set anchorName "start"
            } else {
                set anchorName "end"
            }
            set reason "connection-score"
        }

        if {$anchorName eq ""} {
            set startDistance [::BoomFlowCapture::nearestPartDistanceDoc $pageObj $startX $startY]
            set endDistance [::BoomFlowCapture::nearestPartDistanceDoc $pageObj $endX $endY]
            if {$startDistance ne "" && $endDistance ne "" && abs(double($startDistance) - double($endDistance)) > 5.0} {
                if {$startDistance > $endDistance} {
                    set anchorName "start"
                } else {
                    set anchorName "end"
                }
                set reason "nearest-part-distance"
            }
        }
    }

    if {$anchorName eq ""} {
        set deltaX [expr {abs($endX - $startX)}]
        set deltaY [expr {abs($endY - $startY)}]
        if {$deltaX >= $deltaY && $deltaX > 0} {
            if {$connectorSide eq "left"} {
                set anchorName [expr {$startX <= $endX ? "start" : "end"}]
            } else {
                set anchorName [expr {$startX >= $endX ? "start" : "end"}]
            }
        } else {
            set anchorName "end"
        }
    }

    if {$anchorName eq "start"} {
        set anchorX $startX
        set anchorY $startY
        set connectedX $endX
        set connectedY $endY
    } else {
        set anchorName "end"
        set anchorX $endX
        set anchorY $endY
        set connectedX $startX
        set connectedY $startY
    }

    set directionName [::BoomFlowCapture::directionNameFromVectorDoc \
        [expr {double($anchorX) - double($connectedX)}] \
        [expr {double($anchorY) - double($connectedY)}] \
        $connectorSide \
    ]

    return [dict create \
        point [list $anchorX $anchorY] \
        connectedPoint [list $connectedX $connectedY] \
        directionName $directionName \
        physicalSide [::BoomFlowCapture::connectorSideFromDirectionName $directionName $connectorSide] \
        anchorName $anchorName \
        reason $reason \
        endpoints $endpoints \
        startScore $startScore \
        endScore $endScore \
        startDistance $startDistance \
        endDistance $endDistance \
    ]
}

proc ::BoomFlowCapture::getWirePlacementPointDoc {obj connectorSide {pageObj ""}} {
    set placementInfo [::BoomFlowCapture::resolveWirePlacementDoc $obj $connectorSide $pageObj]
    if {$placementInfo eq ""} {
        return ""
    }
    set point [dict get $placementInfo point]
    set directionName [dict get $placementInfo directionName]
    set reason [dict get $placementInfo reason]
    set startScore [dict get $placementInfo startScore]
    set endScore [dict get $placementInfo endScore]
    ::BoomFlowCapture::log "wire endpoint: using [dict get $placementInfo anchorName] point ($point), dir=$directionName reason=$reason startScore=$startScore endScore=$endScore"
    return $point
}

proc ::BoomFlowCapture::getWirePlacementDirectionDoc {obj connectorSide {pageObj ""}} {
    set placementInfo [::BoomFlowCapture::resolveWirePlacementDoc $obj $connectorSide $pageObj]
    if {$placementInfo eq ""} {
        return ""
    }
    return [dict get $placementInfo directionName]
}

proc ::BoomFlowCapture::getSourcePlacementDirectionDoc {pageObj sourceObject connectorSide} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $sourceObject]
    if {[::BoomFlowCapture::isPinLikeObject $baseObj]} {
        set pinDirection [::BoomFlowCapture::getPinPlacementDirectionDoc $baseObj $connectorSide]
        if {$pinDirection ne ""} {
            return $pinDirection
        }
    }
    if {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
        return [::BoomFlowCapture::getOffpagePlacementDirectionDoc $baseObj $connectorSide]
    }
    if {[::BoomFlowCapture::isWireLikeObject $baseObj]} {
        set wireDirection [::BoomFlowCapture::getWirePlacementDirectionDoc $baseObj $connectorSide $pageObj]
        if {$wireDirection ne ""} {
            return $wireDirection
        }
    }
    return $connectorSide
}

proc ::BoomFlowCapture::tryGetPointDocByMethod {obj method {allowZero 0}} {
    set status [::BoomFlowCapture::newDboState]
    lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $obj $method $status] rc location
    if {$rc != 0 || [::BoomFlowCapture::isNullLike $location]} {
        return ""
    }
    if {[catch {
        set pointX [DboTclHelper_sGetCPointX $location]
        set pointY [DboTclHelper_sGetCPointY $location]
    }] != 0} {
        return ""
    }
    if {!$allowZero && $pointX == 0 && $pointY == 0} {
        return ""
    }
    return [list $pointX $pointY]
}

proc ::BoomFlowCapture::getFirstPointDocByMethods {obj methods} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return ""
    }
    foreach method $methods {
        set point [::BoomFlowCapture::tryGetPointDocByMethod $obj $method]
        if {$point ne ""} {
            return $point
        }
    }
    return ""
}

proc ::BoomFlowCapture::getOwnerObject {obj} {
    foreach method {GetOwner GetParent GetObject} {
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $obj $method [::BoomFlowCapture::newDboState]] rc ownerObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $ownerObj]} {
            return $ownerObj
        }
    }
    return ""
}

proc ::BoomFlowCapture::normalizeBoundsDoc {bounds} {
    if {$bounds eq "" || [llength $bounds] < 4} {
        return ""
    }
    lassign $bounds minX minY maxX maxY
    if {$minX > $maxX} {
        set tmp $minX
        set minX $maxX
        set maxX $tmp
    }
    if {$minY > $maxY} {
        set tmp $minY
        set minY $maxY
        set maxY $tmp
    }
    return [list $minX $minY $maxX $maxY]
}

proc ::BoomFlowCapture::getBoundsCenterDoc {bounds} {
    set normalizedBounds [::BoomFlowCapture::normalizeBoundsDoc $bounds]
    if {$normalizedBounds eq ""} {
        return ""
    }
    lassign $normalizedBounds minX minY maxX maxY
    return [list \
        [expr {(double($minX) + double($maxX)) / 2.0}] \
        [expr {(double($minY) + double($maxY)) / 2.0}] \
    ]
}

proc ::BoomFlowCapture::getPointSideFromBoundsDoc {pointX pointY bounds fallbackSide} {
    set normalizedBounds [::BoomFlowCapture::normalizeBoundsDoc $bounds]
    if {$normalizedBounds eq ""} {
        return $fallbackSide
    }

    lassign $normalizedBounds minX minY maxX maxY
    set distances [list \
        left [expr {abs(double($pointX) - double($minX))}] \
        right [expr {abs(double($pointX) - double($maxX))}] \
        up [expr {abs(double($pointY) - double($minY))}] \
        down [expr {abs(double($pointY) - double($maxY))}] \
    ]

    set bestSide $fallbackSide
    set bestDistance ""
    foreach {side distance} $distances {
        if {$bestDistance eq "" || $distance < $bestDistance} {
            set bestSide $side
            set bestDistance $distance
        }
    }
    return $bestSide
}

proc ::BoomFlowCapture::getBoundsEdgePointDoc {bounds connectorSide} {
    if {$bounds eq "" || [llength $bounds] < 4} {
        return ""
    }

    lassign $bounds minX minY maxX maxY
    if {$minX > $maxX} {
        set tmp $minX
        set minX $maxX
        set maxX $tmp
    }
    if {$minY > $maxY} {
        set tmp $minY
        set minY $maxY
        set maxY $tmp
    }

    set centerX [expr {(double($minX) + double($maxX)) / 2.0}]
    set centerY [expr {(double($minY) + double($maxY)) / 2.0}]
    switch -- $connectorSide {
        "right" { return [list $maxX $centerY] }
        "up"    { return [list $centerX $minY] }
        "down"  { return [list $centerX $maxY] }
        default { return [list $minX $centerY] }
    }
}

proc ::BoomFlowCapture::getOffpagePlacementPointDoc {obj connectorSide} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]
    if {![::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
        return ""
    }

    set bounds [::BoomFlowCapture::getObjectBoundsDoc $baseObj]
    foreach method {GetOffsetHotSpot GetOffsetStartPoint} {
        set point [::BoomFlowCapture::tryGetPointDocByMethod $baseObj $method]
        if {$point eq ""} {
            continue
        }
        lassign $point pointX pointY
        if {$bounds eq "" || [::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 30.0]} {
            ::BoomFlowCapture::log "offpage point: using $method $point"
            return $point
        }
    }

    set connectorOffsets {}
    foreach method {GetHotSpot GetStartPoint} {
        set point [::BoomFlowCapture::tryGetPointDocByMethod $baseObj $method]
        if {$point eq ""} {
            continue
        }
        lassign $point pointX pointY
        if {$bounds eq "" || [::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $bounds 5.0]} {
            return $point
        }
        lappend connectorOffsets $point
    }

    foreach originMethod {GetOrigin GetLocation GetPosition} {
        set originPoint [::BoomFlowCapture::tryGetPointDocByMethod $baseObj $originMethod]
        if {$originPoint eq ""} {
            continue
        }
        lassign $originPoint originX originY
        foreach offsetPoint $connectorOffsets {
            lassign $offsetPoint offsetX offsetY
            set absoluteX [expr {double($originX) + double($offsetX)}]
            set absoluteY [expr {double($originY) + double($offsetY)}]
            if {$bounds eq "" || [::BoomFlowCapture::pointInExpandedBoundsDoc $absoluteX $absoluteY $bounds 15.0]} {
                ::BoomFlowCapture::log "offpage point: origin=$originPoint offset=$offsetPoint absolute=($absoluteX,$absoluteY)"
                return [list $absoluteX $absoluteY]
            }
        }
    }

    set edgePoint [::BoomFlowCapture::getBoundsEdgePointDoc $bounds $connectorSide]
    if {$edgePoint ne ""} {
        ::BoomFlowCapture::log "offpage point: using bounds edge $edgePoint side=$connectorSide bounds=$bounds"
        return $edgePoint
    }

    foreach method {GetOrigin GetLocation GetPosition GetHotSpot GetStartPoint} {
        set point [::BoomFlowCapture::tryGetPointDocByMethod $baseObj $method]
        if {$point ne ""} {
            return $point
        }
    }
    return ""
}

proc ::BoomFlowCapture::getOffpagePlacementDirectionDoc {obj connectorSide} {
    set point [::BoomFlowCapture::getOffpagePlacementPointDoc $obj $connectorSide]
    set bounds [::BoomFlowCapture::getObjectBoundsDoc $obj]
    if {$point eq "" || $bounds eq "" || [llength $bounds] < 4} {
        return $connectorSide
    }

    set originPoint [::BoomFlowCapture::tryGetPointDocByMethod [::BoomFlowCapture::normalizeSelectionObject $obj] GetLocation]
    if {$originPoint ne ""} {
        lassign $originPoint originX originY
        lassign $point pointX pointY
        set vectorDirection [::BoomFlowCapture::directionNameFromVectorDoc \
            [expr {double($pointX) - double($originX)}] \
            [expr {double($pointY) - double($originY)}] \
            "" \
        ]
        if {$vectorDirection ne ""} {
            return $vectorDirection
        }
    }

    lassign $point pointX pointY
    return [::BoomFlowCapture::getPointSideFromBoundsDoc $pointX $pointY $bounds $connectorSide]
}

proc ::BoomFlowCapture::getPinPlacementInfoDoc {pinObj connectorSide} {
    set baseObj [::BoomFlowCapture::normalizeSelectionObject $pinObj]
    if {![::BoomFlowCapture::isPinLikeObject $baseObj]} {
        return ""
    }

    set parentObj [::BoomFlowCapture::getOwnerObject $baseObj]
    set parentBounds ""
    if {![::BoomFlowCapture::isNullLike $parentObj]} {
        set parentBounds [::BoomFlowCapture::getObjectBoundsDoc $parentObj]
    }

    set pinPoint ""
    set pinBounds [::BoomFlowCapture::getObjectBoundsDoc $baseObj]
    set offsetHotSpotPoint [::BoomFlowCapture::getPinHotSpotPointDoc $baseObj]
    if {$offsetHotSpotPoint ne "" && ($parentBounds eq "" || [::BoomFlowCapture::pointInExpandedBoundsDoc [lindex $offsetHotSpotPoint 0] [lindex $offsetHotSpotPoint 1] $parentBounds 120.0])} {
        set pinPoint $offsetHotSpotPoint
        ::BoomFlowCapture::log "pin point: using hot spot $pinPoint bounds=$parentBounds"
    }

    set parentPoint [::BoomFlowCapture::getFirstPointDocByMethods $parentObj {GetOrigin GetLocation GetPosition GetHotSpot}]

    if {$pinPoint eq "" && $parentPoint ne ""} {
        lassign $parentPoint parentX parentY
        foreach method {GetOffsetHotSpot GetOffsetStartPoint GetHotSpot GetStartPoint GetOrigin GetLocation GetPosition} {
            set localPoint [::BoomFlowCapture::tryGetPointDocByMethod $baseObj $method]
            if {$localPoint eq ""} {
                continue
            }
            lassign $localPoint localX localY
            if {[string match "GetOffset*" $method]} {
                set candidatePoint $localPoint
            } else {
                set candidatePoint [list [expr {$parentX + $localX}] [expr {$parentY + $localY}]]
            }
            if {$parentBounds eq "" || [::BoomFlowCapture::pointInExpandedBoundsDoc [lindex $candidatePoint 0] [lindex $candidatePoint 1] $parentBounds 120.0]} {
                set pinPoint $candidatePoint
                ::BoomFlowCapture::log "pin point: method=$method parent=$parentPoint raw=$localPoint absolute=$pinPoint bounds=$parentBounds"
                break
            }
        }
    }

    if {$pinPoint eq ""} {
        set pinCenter [::BoomFlowCapture::getBoundsCenterDoc $pinBounds]
        if {$pinCenter ne "" && ($parentBounds eq "" || [::BoomFlowCapture::pointInExpandedBoundsDoc [lindex $pinCenter 0] [lindex $pinCenter 1] $parentBounds 30.0])} {
            set pinPoint $pinCenter
        }
    }

    if {$pinPoint eq ""} {
        foreach method {GetOffsetHotSpot GetOffsetStartPoint GetHotSpot GetStartPoint GetOrigin GetLocation GetPosition} {
            set point [::BoomFlowCapture::tryGetPointDocByMethod $baseObj $method]
            if {$point eq ""} {
                continue
            }
            lassign $point pointX pointY
            if {$parentBounds ne "" && [::BoomFlowCapture::pointInExpandedBoundsDoc $pointX $pointY $parentBounds 30.0]} {
                set pinPoint $point
                break
            }
        }
    }

    if {$pinPoint eq ""} {
        set pinCenter [::BoomFlowCapture::getBoundsCenterDoc $pinBounds]
        if {$pinCenter ne ""} {
            set pinPoint $pinCenter
        }
    }

    if {$pinPoint eq ""} {
        return ""
    }

    lassign $pinPoint pinX pinY
    set directionName [::BoomFlowCapture::getPinDirectionFromPointMethodsDoc $baseObj ""]
    if {$directionName eq ""} {
        set directionName [::BoomFlowCapture::getPointSideFromBoundsDoc $pinX $pinY $parentBounds $connectorSide]
    }

    return [dict create point $pinPoint directionName $directionName parentBounds $parentBounds pinBounds $pinBounds]
}

proc ::BoomFlowCapture::getPinPlacementPointDoc {pinObj connectorSide} {
    set pinInfo [::BoomFlowCapture::getPinPlacementInfoDoc $pinObj $connectorSide]
    if {$pinInfo eq ""} {
        return ""
    }
    return [dict get $pinInfo point]
}

proc ::BoomFlowCapture::getPinPlacementDirectionDoc {pinObj connectorSide} {
    set pinInfo [::BoomFlowCapture::getPinPlacementInfoDoc $pinObj $connectorSide]
    if {$pinInfo ne ""} {
        return [dict get $pinInfo directionName]
    }
    return [::BoomFlowCapture::detectPinDirection $pinObj]
}

proc ::BoomFlowCapture::getObjectPlacementPointDoc {obj connectorSide {pageObj ""}} {
    set wirePoint [::BoomFlowCapture::getWirePlacementPointDoc $obj $connectorSide $pageObj]
    if {$wirePoint ne ""} {
        return $wirePoint
    }

    set baseObj [::BoomFlowCapture::normalizeSelectionObject $obj]

    if {[::BoomFlowCapture::isPinLikeObject $baseObj]} {
        set pinPoint [::BoomFlowCapture::getPinPlacementPointDoc $baseObj $connectorSide]
        if {$pinPoint ne ""} {
            return $pinPoint
        }
    }

    if {[::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
        set offpagePoint [::BoomFlowCapture::getOffpagePlacementPointDoc $baseObj $connectorSide]
        if {$offpagePoint ne ""} {
            return $offpagePoint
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
    set placementPoint [::BoomFlowCapture::getObjectPlacementPointDoc $obj $connectorSide $pageObj]
    if {$placementPoint eq ""} {
        return [list 1.0 1.0]
    }

    lassign $placementPoint placeXDoc placeYDoc

    return [list \
        [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $placeXDoc]] \
        [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $placeYDoc]] \
    ]
}

proc ::BoomFlowCapture::chooseOffpageSymbolName {connectorSide {direction ""}} {
    switch -- [string tolower $direction] {
        "input" { return "OFFPAGE-IN" }
        "output" { return "OFFPAGE-OUT" }
        "bidirectional" { return "OFFPAGE-INOUT" }
    }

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
        if {$diffY < 0} { return "up" }
        if {$diffY > 0} { return "down" }
    }
    return ""
}

# Returns [symbolName rotationDegrees].
# Rotation is applied after PlaceOffPage to orient the connector to match pin direction.
proc ::BoomFlowCapture::chooseOffpageSymbolWithRotation {connectorSide pinDirection {direction ""}} {
    # Capture's Rotate command is 90 degrees counter-clockwise. The 0-degree
    # offpage connection point is on the left side of the symbol.

    set rotation 0
    switch -- $pinDirection {
        "left"  { set rotation 180 }
        "up"    { set rotation 90 }
        "down"  { set rotation 270 }
        default { set rotation 0 }
    }

    set symbolName [::BoomFlowCapture::chooseOffpageSymbolName $connectorSide $direction]
    return [list $symbolName $rotation]
}

proc ::BoomFlowCapture::getOffpageSymbolSizeDoc {symbolName} {
    set upperName [string toupper [string trim "$symbolName"]]
    if {[string match "*INOUT*" $upperName] || [string match "OFFPAGELEFT*" $upperName]} {
        return [list 20.0 20.0]
    }
    return [list 10.0 20.0]
}

proc ::BoomFlowCapture::getOffpageConnectionOffsetDoc {symbolName rotation} {
    lassign [::BoomFlowCapture::getOffpageSymbolSizeDoc $symbolName] symW symH
    switch -- $rotation {
        90  { return [list [expr {$symH / 2.0}] $symW] }
        180 { return [list $symW [expr {$symH / 2.0}]] }
        270 { return [list [expr {$symH / 2.0}] 0.0] }
        default { return [list 0.0 [expr {$symH / 2.0}]] }
    }
}

proc ::BoomFlowCapture::captureRotationEnumFromDegrees {degrees} {
    set normalized [expr {int($degrees) % 360}]
    if {$normalized < 0} {
        set normalized [expr {$normalized + 360}]
    }
    switch -- $normalized {
        90 {
            if {[info exists ::DboValue_NINETY]} {
                return $::DboValue_NINETY
            }
            return 1
        }
        180 {
            if {[info exists ::DboValue_ONEEIGHTY]} {
                return $::DboValue_ONEEIGHTY
            }
            return 2
        }
        270 {
            if {[info exists ::DboValue_TWOSEVENTY]} {
                return $::DboValue_TWOSEVENTY
            }
            return 3
        }
        default {
            if {[info exists ::DboValue_NOROTATION]} {
                return $::DboValue_NOROTATION
            }
            return 0
        }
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

proc ::BoomFlowCapture::setDisplayPropRotation {displayPropObj rotationEnum} {
    if {[::BoomFlowCapture::isNullLike $displayPropObj]} {
        return 0
    }

    set status [::BoomFlowCapture::newDboState]
    foreach args [list [list $status $rotationEnum] [list $rotationEnum $status] [list $rotationEnum]] {
        lassign [::BoomFlowCapture::invokeMethod $displayPropObj SetRotation $args] rc result
        if {$rc == 0} {
            catch {$displayPropObj MarkModified}
            return 1
        }
    }
    return 0
}

proc ::BoomFlowCapture::setDisplayPropLocationDoc {displayPropObj xDoc yDoc} {
    if {[::BoomFlowCapture::isNullLike $displayPropObj]} {
        return 0
    }
    if {[catch {set location [DboTclHelper_sMakeCPoint [expr {int(round(double($xDoc)))}] [expr {int(round(double($yDoc)))}]]}]} {
        return 0
    }
    set status [::BoomFlowCapture::newDboState]
    foreach args [list [list $status $location] [list $location $status] [list $location]] {
        lassign [::BoomFlowCapture::invokeMethod $displayPropObj SetLocation $args] rc result
        if {$rc == 0} {
            catch {$displayPropObj MarkModified}
            return 1
        }
    }
    return 0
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

proc ::BoomFlowCapture::getObjectDisplayPropByName {obj propName} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return ""
    }

    set status [::BoomFlowCapture::newDboState]
    foreach candidateName [list $propName [string toupper $propName] [string tolower $propName]] {
        set propNameCStr [::BoomFlowCapture::makeCString $candidateName]
        lassign [::BoomFlowCapture::invokeMethod $obj GetDisplayProp [list $propNameCStr $status]] rc displayPropObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $displayPropObj]} {
            return $displayPropObj
        }
    }
    return ""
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

proc ::BoomFlowCapture::guessOffpageSymbolNameForAlignment {offpageObj} {
    set locationPoint [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetLocation 1]
    set offsetHotSpot [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetOffsetHotSpot]
    if {$locationPoint ne "" && $offsetHotSpot ne ""} {
        lassign $locationPoint originX originY
        lassign $offsetHotSpot hotSpotX hotSpotY
        if {abs(double($hotSpotX) - double($originX)) > 15.0 ||
            abs(double($hotSpotY) - double($originY)) > 15.0} {
            return "OFFPAGE-INOUT"
        }
    }
    return "OFFPAGE-OUT"
}

proc ::BoomFlowCapture::getOffpageSymbolBodyBoundsDoc {offpageObj symbolName rotation} {
    set locationPoint [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetLocation 1]
    if {$locationPoint eq ""} {
        return ""
    }

    lassign $locationPoint originX originY
    lassign [::BoomFlowCapture::getOffpageSymbolSizeDoc $symbolName] symW symH
    set normalizedRotation [expr {int($rotation) % 360}]
    if {$normalizedRotation < 0} {
        set normalizedRotation [expr {$normalizedRotation + 360}]
    }

    if {$normalizedRotation == 90 || $normalizedRotation == 270} {
        set bodyW $symH
        set bodyH $symW
    } else {
        set bodyW $symW
        set bodyH $symH
    }

    set offsetHotSpot [::BoomFlowCapture::tryGetPointDocByMethod $offpageObj GetOffsetHotSpot]
    if {$offsetHotSpot ne ""} {
        lassign $offsetHotSpot hotSpotX hotSpotY
        set offsetX [expr {double($hotSpotX) - double($originX)}]
        set offsetY [expr {double($hotSpotY) - double($originY)}]
        set absOffsetX [expr {abs($offsetX)}]
        set absOffsetY [expr {abs($offsetY)}]
        set eps 0.001

        switch -- $normalizedRotation {
            90 -
            270 {
                # The vertical connector hotspot sits on the top/bottom edge and
                # is horizontally centered, so the measured hotspot gives us the
                # symbol width directly and the edge-side height when available.
                if {$absOffsetX > $eps} {
                    set bodyW [expr {$absOffsetX * 2.0}]
                }
                if {$absOffsetY > $eps} {
                    set bodyH $absOffsetY
                }
            }
            180 {
                if {$absOffsetX > $eps} {
                    set bodyW $absOffsetX
                }
                if {$absOffsetY > $eps} {
                    set bodyH [expr {$absOffsetY * 2.0}]
                }
            }
            default {
                if {$absOffsetX > $eps} {
                    set bodyW $absOffsetX
                }
                if {$absOffsetY > $eps} {
                    set bodyH [expr {$absOffsetY * 2.0}]
                }
            }
        }
    }

    return [::BoomFlowCapture::normalizeBoundsDoc [list \
        $originX \
        $originY \
        [expr {double($originX) + double($bodyW)}] \
        [expr {double($originY) + double($bodyH)}] \
    ]]
}

proc ::BoomFlowCapture::getOffpageSymbolBodyLocalBoundsDoc {offpageObj symbolName rotation} {
    lassign [::BoomFlowCapture::getOffpageSymbolSizeDoc $symbolName] symW symH
    set normalizedRotation [expr {int($rotation) % 360}]
    if {$normalizedRotation < 0} {
        set normalizedRotation [expr {$normalizedRotation + 360}]
    }

    if {$normalizedRotation == 90 || $normalizedRotation == 270} {
        set bodyW [expr {double($symH)}]
        set bodyH [expr {double($symW)}]
    } else {
        set bodyW [expr {double($symW)}]
        set bodyH [expr {double($symH)}]
    }

    lassign [::BoomFlowCapture::getOffpageConnectionOffsetDoc $symbolName $normalizedRotation] hotLocalX hotLocalY

    # Display-prop locations are in the symbol's library-local space.  A placed
    # offpage's OffsetHotSpot is page-space after Capture's rotation transform,
    # so using it here makes Name placement drift differently for top/bottom
    # connectors and for different symbol bodies.

    switch -- $normalizedRotation {
        90 {
            set minX [expr {$hotLocalX - $bodyW / 2.0}]
            set maxX [expr {$hotLocalX + $bodyW / 2.0}]
            set minY [expr {$hotLocalY - $bodyH}]
            set maxY $hotLocalY
        }
        270 {
            set minX [expr {$hotLocalX - $bodyW / 2.0}]
            set maxX [expr {$hotLocalX + $bodyW / 2.0}]
            set minY $hotLocalY
            set maxY [expr {$hotLocalY + $bodyH}]
        }
        180 {
            set minX [expr {$hotLocalX - $bodyW}]
            set maxX $hotLocalX
            set minY [expr {$hotLocalY - $bodyH / 2.0}]
            set maxY [expr {$hotLocalY + $bodyH / 2.0}]
        }
        default {
            set minX $hotLocalX
            set maxX [expr {$hotLocalX + $bodyW}]
            set minY [expr {$hotLocalY - $bodyH / 2.0}]
            set maxY [expr {$hotLocalY + $bodyH / 2.0}]
        }
    }

    return [::BoomFlowCapture::normalizeBoundsDoc [list $minX $minY $maxX $maxY]]
}

proc ::BoomFlowCapture::alignOffpageNameDisplayProp {offpageObj symbolName rotation} {
    if {[::BoomFlowCapture::isNullLike $offpageObj]} {
        return 0
    }
    set normalizedRotation [expr {int($rotation) % 360}]
    if {$normalizedRotation < 0} {
        set normalizedRotation [expr {$normalizedRotation + 360}]
    }
    if {[lsearch -exact {0 90 180 270} $normalizedRotation] < 0} {
        return 0
    }

    set nameProp [::BoomFlowCapture::getObjectDisplayPropByName $offpageObj "Name"]
    if {[::BoomFlowCapture::isNullLike $nameProp]} {
        return 0
    }

    if {$normalizedRotation == 90 || $normalizedRotation == 270} {
        # Match the rotated pin names in the part body: bottom of the text faces right.
        ::BoomFlowCapture::setDisplayPropRotation $nameProp [::BoomFlowCapture::captureRotationEnumFromDegrees 90]
    } else {
        # Keep horizontal offpage names readable even when the symbol body is flipped.
        ::BoomFlowCapture::setDisplayPropRotation $nameProp [::BoomFlowCapture::captureRotationEnumFromDegrees 0]
    }

    set currentPoint [::BoomFlowCapture::tryGetPointDocByMethod $nameProp GetLocation 1]
    if {$currentPoint eq ""} {
        return 0
    }

    lassign $currentPoint currentX currentY
    set clearanceDoc 1.0
    set targetX 5.0
    set targetY 0.0

    set symbolLocalBounds [::BoomFlowCapture::getOffpageSymbolBodyLocalBoundsDoc $offpageObj $symbolName $normalizedRotation]
    if {$symbolLocalBounds eq ""} {
        return 0
    }
    lassign $symbolLocalBounds symMinX symMinY symMaxX symMaxY

    set nameBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $nameProp]]
    set textWidthDoc 0.0
    set textHeightDoc 0.0
    if {$nameBounds ne ""} {
        lassign $nameBounds nameMinX nameMinY nameMaxX nameMaxY
        set textWidthDoc [expr {double($nameMaxX) - double($nameMinX)}]
        set textHeightDoc [expr {double($nameMaxY) - double($nameMinY)}]
    }
    set netName [::BoomFlowCapture::getObjectNetName $offpageObj]
    set estimatedWidthDoc [expr {[string length $netName] * 5.0}]
    if {$estimatedWidthDoc < 20.0} {
        set estimatedWidthDoc 20.0
    }
    if {$textWidthDoc < $estimatedWidthDoc} {
        set textWidthDoc $estimatedWidthDoc
    }
    set estimatedHeightDoc [expr {[string length $netName] * 5.0}]
    if {$estimatedHeightDoc < 25.0} {
        set estimatedHeightDoc 25.0
    }
    if {($normalizedRotation == 90 || $normalizedRotation == 270) && $textHeightDoc < $estimatedHeightDoc} {
        set textHeightDoc $estimatedHeightDoc
    } elseif {$textHeightDoc < 10.0} {
        set textHeightDoc 10.0
    }

    set symbolNearEdgeX ""
    set symbolNearEdgeY ""
    switch -- $normalizedRotation {
        90 {
            set symbolNearEdgeY $symMinY
            set targetY [expr {double($symbolNearEdgeY) - $clearanceDoc - $textHeightDoc}]
        }
        270 {
            set symbolNearEdgeY $symMaxY
            set targetY [expr {double($symbolNearEdgeY) + $clearanceDoc}]
        }
        180 {
            set symbolNearEdgeX $symMinX
            set targetX [expr {double($symbolNearEdgeX) - $clearanceDoc - $textWidthDoc}]
            set targetY [expr {(double($symMinY) + double($symMaxY) - $textHeightDoc) / 2.0}]
        }
        default {
            set symbolNearEdgeX $symMaxX
            set targetX [expr {double($symbolNearEdgeX) + $clearanceDoc}]
            set targetY [expr {(double($symMinY) + double($symMaxY) - $textHeightDoc) / 2.0}]
        }
    }

    if {![::BoomFlowCapture::setDisplayPropLocationDoc $nameProp $targetX $targetY]} {
        return 0
    }

    set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $nameProp]]
    if {$finalBounds ne ""} {
        lassign $finalBounds finalMinX finalMinY finalMaxX finalMaxY
        # Only use Capture's final bbox for a small correction when it clearly
        # tracks the display-prop location; otherwise it may still be stale.
        if {($normalizedRotation == 90 || $normalizedRotation == 270) &&
            abs(double($finalMinY) - double($targetY)) <= 2.0} {
            if {$normalizedRotation == 90} {
                set deltaY [expr {(double($symbolNearEdgeY) - $clearanceDoc) - double($finalMaxY)}]
            } else {
                set deltaY [expr {(double($symbolNearEdgeY) + $clearanceDoc) - double($finalMinY)}]
            }
            if {abs($deltaY) >= 0.5} {
                set targetY [expr {double($targetY) + $deltaY}]
                if {![::BoomFlowCapture::setDisplayPropLocationDoc $nameProp $targetX $targetY]} {
                    return 0
                }
                set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $nameProp]]
            }
        } elseif {($normalizedRotation == 0 || $normalizedRotation == 180) &&
            abs(double($finalMinX) - double($targetX)) <= 2.0} {
            if {$normalizedRotation == 180} {
                set deltaX [expr {(double($symbolNearEdgeX) - $clearanceDoc) - double($finalMaxX)}]
            } else {
                set deltaX [expr {(double($symbolNearEdgeX) + $clearanceDoc) - double($finalMinX)}]
            }
            if {abs($deltaX) >= 0.5} {
                set targetX [expr {double($targetX) + $deltaX}]
                if {![::BoomFlowCapture::setDisplayPropLocationDoc $nameProp $targetX $targetY]} {
                    return 0
                }
                set finalBounds [::BoomFlowCapture::normalizeBoundsDoc [::BoomFlowCapture::getRawObjectBoundsDoc $nameProp]]
            }
        }
    }
    ::BoomFlowCapture::log "offpage name align: sym=$symbolName rot=$rotation loc=($currentX,$currentY)->($targetX,$targetY) bbox=$finalBounds symbolBox=$symbolLocalBounds symbolNear=($symbolNearEdgeX,$symbolNearEdgeY) textSize=($textWidthDoc,$textHeightDoc)"
    catch {$offpageObj MarkModified [::BoomFlowCapture::newDboState]}
    return 1
}

proc ::BoomFlowCapture::realignSelectedOffpageNamesJson {paramsJson} {
    set selectedObjs [::BoomFlowCapture::getSelectedObjectsList]
    set alignedCount 0
    set skippedCount 0
    foreach selectedObj $selectedObjs {
        set baseObj [::BoomFlowCapture::normalizeSelectionObject $selectedObj]
        if {![::BoomFlowCapture::isOffpageLikeObject $baseObj]} {
            incr skippedCount
            continue
        }

        set rotation [::BoomFlowCapture::inferOffpageRotationForNameAlign $baseObj]
        if {[lsearch -exact {0 90 180 270} $rotation] < 0} {
            incr skippedCount
            continue
        }

        set symbolName [::BoomFlowCapture::jsonGetString $paramsJson symbolName ""]
        if {$symbolName eq ""} {
            set symbolName [::BoomFlowCapture::guessOffpageSymbolNameForAlignment $baseObj]
        }
        if {[::BoomFlowCapture::alignOffpageNameDisplayProp $baseObj $symbolName $rotation]} {
            incr alignedCount
        } else {
            incr skippedCount
        }
    }
    return [::BoomFlowCapture::jsonObject [list \
        "alignedCount" $alignedCount \
        "skippedCount" $skippedCount \
    ]]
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

proc ::BoomFlowCapture::setObjectDisplayPropsRotation {obj degrees} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return 0
    }

    set rotationEnum [::BoomFlowCapture::captureRotationEnumFromDegrees $degrees]
    set changedCount 0
    set status [::BoomFlowCapture::newDboState]
    foreach propName {Name NAME NetName NetAlias} {
        set propNameCStr [::BoomFlowCapture::makeCString $propName]
        lassign [::BoomFlowCapture::invokeMethod $obj GetDisplayProp [list $propNameCStr $status]] rc displayPropObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $displayPropObj]} {
            if {[::BoomFlowCapture::setDisplayPropRotation $displayPropObj $rotationEnum]} {
                incr changedCount
            }
        }
    }

    foreach createMethod {NewDisplayPropsIter NewPropsIter} {
        foreach createArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $obj $createMethod $createArgs] createRc iterObj
            if {$createRc != 0 || [::BoomFlowCapture::isNullLike $iterObj]} {
                continue
            }

            set iterCount 0
            while {$iterCount < 50} {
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
                if {[::BoomFlowCapture::setDisplayPropRotation $displayPropObj $rotationEnum]} {
                    incr changedCount
                }
            }

            catch {delete_DboDisplayPropsIter $iterObj}
            catch {delete_DboPropsIter $iterObj}
            catch {$iterObj -delete}
            if {$changedCount > 0} {
                break
            }
        }
        if {$changedCount > 0} {
            break
        }
    }

    if {$changedCount > 0} {
        catch {$obj MarkModified [::BoomFlowCapture::newDboState]}
        ::BoomFlowCapture::log "display props: rotationEnum=$rotationEnum changed=$changedCount"
    }
    return $changedCount
}

proc ::BoomFlowCapture::setObjectRotation {obj degrees} {
    if {[::BoomFlowCapture::isNullLike $obj]} {
        return 0
    }

    set rotationEnum [::BoomFlowCapture::captureRotationEnumFromDegrees $degrees]
    lassign [::BoomFlowCapture::invokeMethod $obj SetRotation [list $rotationEnum]] rc result
    if {$rc == 0} {
        catch {$obj MarkModified [::BoomFlowCapture::newDboState]}
        ::BoomFlowCapture::setObjectDisplayPropsRotation $obj $degrees
        ::BoomFlowCapture::log "object rotation: SetRotation enum=$rotationEnum degrees=$degrees"
        return 1
    }
    return 0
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

proc ::BoomFlowCapture::collectWireAliases {wireObj} {
    set aliasObjs {}
    if {[::BoomFlowCapture::isNullLike $wireObj]} {
        return $aliasObjs
    }

    set status [::BoomFlowCapture::newDboState]
    set nullObj NULL
    set aliasIter ""
    foreach createArgs [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $wireObj NewAliasesIter $createArgs] rc iterObj
        if {$rc == 0 && ![::BoomFlowCapture::isNullLike $iterObj]} {
            set aliasIter $iterObj
            break
        }
    }
    if {[::BoomFlowCapture::isNullLike $aliasIter]} {
        return $aliasObjs
    }

    set aliasObj ""
    foreach nextArgs [list [list $status] [list]] {
        lassign [::BoomFlowCapture::invokeMethod $aliasIter NextAlias $nextArgs] rc candidate
        if {$rc == 0} {
            set aliasObj $candidate
            break
        }
    }
    while {$aliasObj != $nullObj && ![::BoomFlowCapture::isNullLike $aliasObj]} {
        ::BoomFlowCapture::appendUniqueObject aliasObjs $aliasObj
        set aliasObj ""
        foreach nextArgs [list [list $status] [list]] {
            lassign [::BoomFlowCapture::invokeMethod $aliasIter NextAlias $nextArgs] rc candidate
            if {$rc == 0} {
                set aliasObj $candidate
                break
            }
        }
        if {$aliasObj eq ""} {
            break
        }
    }

    catch {delete_DboWireAliasesIter $aliasIter}
    catch {$aliasIter -delete}
    return $aliasObjs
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

proc ::BoomFlowCapture::appendOffpagePlaceCandidate {varName libraryPath symbolName mirrorAfter setNameAfter} {
    upvar 1 $varName candidates
    set normalizedPath [string map {"\\" "/"} [string trim "$libraryPath"]]
    set normalizedSymbol [string trim "$symbolName"]
    if {$normalizedPath eq "" || $normalizedSymbol eq ""} {
        return
    }
    set key "[string tolower $normalizedPath]::[string toupper $normalizedSymbol]::${mirrorAfter}::${setNameAfter}"
    foreach candidate $candidates {
        if {[dict get $candidate key] eq $key} {
            return
        }
    }
    lappend candidates [dict create \
        key $key \
        libraryPath $normalizedPath \
        symbolName $normalizedSymbol \
        mirrorAfter $mirrorAfter \
        setNameAfter $setNameAfter \
    ]
}

proc ::BoomFlowCapture::getCapsymOffpageCandidates {connectorSide direction} {
    set primary {}
    switch -- $direction {
        "input" {
            if {$connectorSide eq "left"} {
                set primary [list [list "OFFPAGELEFT-L" 1]]
            } else {
                set primary [list [list "OFFPAGELEFT-R" 1]]
            }
        }
        "output" {
            if {$connectorSide eq "left"} {
                set primary [list [list "OFFPAGELEFT-R" 0]]
            } else {
                set primary [list [list "OFFPAGELEFT-L" 0]]
            }
        }
        default {
            set primary [list [list "OFFPAGELEFT-R" 0] [list "OFFPAGELEFT-L" 0]]
        }
    }

    set candidates $primary
    foreach fallback [list \
        [list "OFFPAGELEFT-R" 0] \
        [list "OFFPAGELEFT-L" 0] \
        [list "OFFPAGELEFT-R" 1] \
        [list "OFFPAGELEFT-L" 1] \
    ] {
        set exists 0
        foreach candidate $candidates {
            if {[lindex $candidate 0] eq [lindex $fallback 0] && [lindex $candidate 1] == [lindex $fallback 1]} {
                set exists 1
                break
            }
        }
        if {!$exists} {
            lappend candidates $fallback
        }
    }
    return $candidates
}

proc ::BoomFlowCapture::buildOffpagePlaceCandidates {libraryPath symbolName connectorSide direction} {
    set candidates {}

    ::BoomFlowCapture::appendOffpagePlaceCandidate candidates $libraryPath $symbolName 0 0
    foreach fallbackSymbol {OFFPAGE-IN OFFPAGE-OUT OFFPAGE-INOUT} {
        ::BoomFlowCapture::appendOffpagePlaceCandidate candidates $libraryPath $fallbackSymbol 0 0
    }

    set capsymPath [::BoomFlowCapture::resolveCapsymLibraryPath]
    foreach capsymCandidate [::BoomFlowCapture::getCapsymOffpageCandidates $connectorSide $direction] {
        lassign $capsymCandidate capsymSymbol mirrorAfter
        ::BoomFlowCapture::appendOffpagePlaceCandidate candidates $capsymPath $capsymSymbol $mirrorAfter 1
    }

    return $candidates
}

proc ::BoomFlowCapture::resolveOffpageLibrary {} {
    variable offpageLibPath
    variable scriptDir

    if {$offpageLibPath ne ""} {
        return $offpageLibPath
    }

    if {$scriptDir ne ""} {
        set candidatePath [string map {"\\" "/"} [file join $scriptDir "OFF-PAGE.OLB"]]
        if {[file exists $candidatePath]} {
            set offpageLibPath $candidatePath
            ::BoomFlowCapture::log "Off-Page library resolved: $offpageLibPath"
            return $offpageLibPath
        }
    }

    set offpageLibPath [::BoomFlowCapture::resolveCapsymLibraryPath]
    ::BoomFlowCapture::log "Off-Page library fallback: $offpageLibPath"
    return $offpageLibPath
}

proc ::BoomFlowCapture::resolveCapsymLibraryPath {} {
    set candidatePaths {}
    if {[catch {set executableName [info nameofexecutable]}] == 0 && $executableName ne ""} {
        set executablePath [string map {"\\" "/"} $executableName]
        set exeDir [file dirname $executablePath]
        lappend candidatePaths [file join $exeDir library capsym.olb]
        if {[regexp -nocase {^(.*?/(?:spb|orcad)_[^/]+)(?:/|$)} $executablePath _ installRoot]} {
            lappend candidatePaths [file join $installRoot tools capture library capsym.olb]
        }
    }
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

proc ::BoomFlowCapture::dboStateFailed {stateObj} {
    if {[::BoomFlowCapture::isNullLike $stateObj]} {
        return 0
    }
    if {[::BoomFlowCapture::isDboHandleText $stateObj]} {
        if {[catch {set failed [$stateObj Failed]}] == 0} {
            if {[string is integer -strict $failed] && $failed != 0} {
                return 1
            }
        }
    }
    return 0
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

proc ::BoomFlowCapture::createOffpageConnectors {paramsJson} {
    set direction [::BoomFlowCapture::jsonGetString $paramsJson direction "input"]
    set mode [::BoomFlowCapture::jsonGetString $paramsJson mode "offpage"]
    set expandPartPins [::BoomFlowCapture::jsonGetBoolean $paramsJson expandPartPins [expr {$mode eq "wire-net"}]]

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
            "message" [::BoomFlowCapture::jsonString "No objects selected. Select pins, wires, ports, or parts first."] \
        ]]
    }

    # Collect unique net names from selected objects
    set netSourceMap [dict create]
    set skippedOffpageCount 0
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
            if {$mode ne "wire-net"} {
                incr skippedOffpageCount
                ::BoomFlowCapture::log "createOffpage: skipped selected off-page connector; use pins, wires, or ports as sources."
                continue
            }
            set netName [::BoomFlowCapture::getObjectNetName $baseObj]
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
        if {$skippedOffpageCount > 0} {
            return [::BoomFlowCapture::jsonObject [list \
                "placedCount" 0 \
                "failedCount" 0 \
                "failures" "\[\]" \
                "message" [::BoomFlowCapture::jsonString "Selected off-page connector(s) were ignored. Select pins, wires, or ports to create off-page connectors."] \
            ]]
        }
        if {$mode eq "wire-net" && ($expandedPartCount > 0 || $skippedConnectedPinCount > 0)} {
            return [::BoomFlowCapture::jsonObject [list \
                "placedCount" 0 \
                "failedCount" 0 \
                "failures" "\[\]" \
                "message" [::BoomFlowCapture::jsonString "No unconnected named pins were found. Connected pins are skipped in Wire + Net Alias mode."] \
            ]]
        }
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
    set sortedSourceEntries [::BoomFlowCapture::getSortedSourceEntries $netSourceMap]

    if {$mode eq "wire-net"} {
        if {[::BoomFlowCapture::isMetricPage $activePageObj]} {
            return [::BoomFlowCapture::jsonObject [list \
                "placedCount" 0 \
                "failedCount" 0 \
                "failures" "\[\]" \
                "message" [::BoomFlowCapture::jsonString "Wire + Net Alias mode is disabled on metric pages because PlaceWire/PlaceNetAlias use inch coordinates."] \
            ]]
        }

        # Wire + Net Alias mode - PlaceWire/PlaceNetAlias expect inches
        # Doc units / 100 = inches (OrCAD convention: 1 inch = 100 doc units)
        set batchNetNames [::BoomFlowCapture::collectNetNamesFromSourceEntries $sortedSourceEntries]
        set batchWireLengthDoc [::BoomFlowCapture::computeWireNetHorizontalLengthDoc $batchNetNames]
        ::BoomFlowCapture::log "wire-net: batch horizontal length=$batchWireLengthDoc nets=[llength $batchNetNames]"
        foreach sourceEntry $sortedSourceEntries {
            set placeStats [::BoomFlowCapture::placeWireNetSourceEntry $activePageObj $sourceEntry $connectorSide $batchWireLengthDoc]
            incr placedCount [dict get $placeStats placedCount]
            incr failedCount [dict get $placeStats failedCount]
            if {[dict get $placeStats failureJson] ne ""} {
                lappend failureJsonList [dict get $placeStats failureJson]
            }
        }
    } else {
        # Offpage connector mode
        variable offpageLibPath
        if {$offpageLibPath eq ""} {
            ::BoomFlowCapture::resolveOffpageLibrary
        }
        set libraryPath $offpageLibPath
        ::BoomFlowCapture::log "createOffpage: using library = $libraryPath"

        foreach sourceEntry $sortedSourceEntries {
            lassign $sourceEntry sourceKey sourceInfo
            set netName [::BoomFlowCapture::getSourceInfoNetName $sourceKey $sourceInfo]
            set sourceObject [dict get $sourceInfo object]

            # Physical direction controls where the connector touches the selected source.
            # Logical input/output only controls the symbol family.
            set pinDirection [::BoomFlowCapture::getSourcePlacementDirectionDoc $activePageObj $sourceObject $connectorSide]
            set physicalSide [::BoomFlowCapture::connectorSideFromDirectionName $pinDirection $connectorSide]

            lassign [::BoomFlowCapture::chooseOffpageSymbolWithRotation $physicalSide $pinDirection $direction] symbolName rotation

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

            ::BoomFlowCapture::log "createOffpage: placing $netName lib=$libraryPath sym=$symbolName physicalDir=$pinDirection rot=$rotation logicalSide=$connectorSide physicalSide=$physicalSide at ($targetX,$targetY)"

            if {[catch {
                ::BoomFlowCapture::placeOffpageConnector \
                    $activePageObj \
                    $targetX $targetY \
                    $libraryPath $symbolName \
                    $netName $physicalSide \
                    $hasTargetDoc $targetXDoc $targetYDoc \
                    $rotation $pinDirection $direction
            } placeResult] == 0} {
                ::BoomFlowCapture::log "createOffpage: SUCCESS $netName"
                incr placedCount
            } else {
                ::BoomFlowCapture::log "createOffpage: FAILED $netName - $placeResult"
                incr failedCount
                lappend failureJsonList [::BoomFlowCapture::buildPlacementFailureJson $netName $placeResult]
            }
        }
    }

    # Refresh Capture UI
    catch {DboTclHelper_sEvalPage $activePageObj}
    catch {Menu "View::Zoom::Redraw"}

    set modeLabel [expr {$mode eq "wire-net" ? "wire+net" : "offpage"}]
    set message [format "Created %d %s connector(s) for direction '%s'." $placedCount $modeLabel $direction]
    if {$mode eq "wire-net" && $expandedPartPinCount > 0} {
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
        "failedCount" $failedCount \
        "failures" [::BoomFlowCapture::jsonArray $failureJsonList] \
        "message" [::BoomFlowCapture::jsonString $message] \
    ]]
}

proc ::BoomFlowCapture::previewOffpageConnectors {paramsJson} {
    return [::BoomFlowCapture::buildOffpagePreviewJson [::BoomFlowCapture::prepareOffpagePreviewData $paramsJson]]
}

proc ::BoomFlowCapture::placeOffpageConnector {pageObj xUser yUser libraryPath symbolName netName connectorSide hasTargetDoc targetXDoc targetYDoc {rotation 0} {pinDirection ""} {direction ""}} {
    set errorMessages {}
    foreach candidate [::BoomFlowCapture::buildOffpagePlaceCandidates $libraryPath $symbolName $connectorSide $direction] {
        set candidateLibrary [dict get $candidate libraryPath]
        set symbolCandidate [dict get $candidate symbolName]
        set mirrorAfter [dict get $candidate mirrorAfter]
        set setNameAfter [dict get $candidate setNameAfter]

        set placeX $xUser
        set placeY $yUser
        if {$hasTargetDoc} {
            lassign [::BoomFlowCapture::getOffpageConnectionOffsetDoc $symbolCandidate $rotation] connOffX connOffY
            set originXDoc [expr {double($targetXDoc) - $connOffX}]
            set originYDoc [expr {double($targetYDoc) - $connOffY}]
            set placeX [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $originXDoc]]
            set placeY [format "%.4f" [::BoomFlowCapture::docToUser $pageObj $originYDoc]]
            ::BoomFlowCapture::log "placeOffpage: $netName sym=$symbolCandidate rot=$rotation target=($targetXDoc,$targetYDoc) offset=($connOffX,$connOffY) origin=($originXDoc,$originYDoc) user=($placeX,$placeY)"
        }

        set previousOffpageMap [::BoomFlowCapture::buildObjectMap [::BoomFlowCapture::collectPageOffpages $pageObj]]
        if {[catch {PlaceOffPage $placeX $placeY $candidateLibrary $symbolCandidate $netName} placeResult] == 0} {
            if {$mirrorAfter} {
                catch {MirrorHorizontal}
            }
            if {$setNameAfter} {
                catch {SetProperty {Name} $netName}
            }
            set placedOffpageObj [::BoomFlowCapture::findPlacedOffpageConnector $pageObj $previousOffpageMap $netName]
            if {![::BoomFlowCapture::isNullLike $placedOffpageObj]} {
                if {$rotation != 0} {
                    if {![::BoomFlowCapture::setObjectRotation $placedOffpageObj $rotation]} {
                        if {[::BoomFlowCapture::rotateConnector $placedOffpageObj $rotation]} {
                            ::BoomFlowCapture::setObjectDisplayPropsRotation $placedOffpageObj $rotation
                        }
                    }
                    ::BoomFlowCapture::alignOffpageNameDisplayProp $placedOffpageObj $symbolCandidate $rotation
                } else {
                    ::BoomFlowCapture::setObjectDisplayPropsRotation $placedOffpageObj 0
                }
            }
            catch {$pageObj MarkModified [::BoomFlowCapture::newDboState]}
            return $symbolCandidate
        }
        lappend errorMessages "$candidateLibrary/$symbolCandidate: $placeResult"
    }

    error [join $errorMessages "; "]
}

proc ::BoomFlowCapture::rotateConnector {offpageObj degrees} {
    if {$degrees == 0} {
        return 1
    }

    # Number of 90-degree rotations needed
    set numRotations [expr {$degrees / 90}]
    if {$numRotations < 1 || $numRotations > 3} {
        ::BoomFlowCapture::log "rotate: invalid degrees=$degrees (must be 90/180/270)"
        return 0
    }

    # Rotate numRotations times. Capture's Rotate command is 90 deg counter-clockwise.
    set succeeded 0
    for {set r 0} {$r < $numRotations} {incr r} {
        catch {UnSelectAll}

        # Select object by ID, fallback to region
        set selected 0
        set status [::BoomFlowCapture::newDboState]
        lassign [::BoomFlowCapture::invokeMethodWithOptionalStatus $offpageObj GetId $status] rc objId
        if {$rc == 0 && [string trim "$objId"] ne ""} {
            catch {SelectObjectById $objId} selErr
            set selected [expr {$selErr eq ""}]
        }
        if {!$selected} {
            set bounds [::BoomFlowCapture::getObjectBoundsDoc $offpageObj]
            if {$bounds ne ""} {
                lassign $bounds bMinX bMinY bMaxX bMaxY
                set selX [expr {($bMinX + $bMaxX) / 200.0}]
                set selY [expr {($bMinY + $bMaxY) / 200.0}]
                catch {SelectBlock [expr {$selX - 0.05}] [expr {$selY + 0.05}] \
                                   [expr {$selX + 0.05}] [expr {$selY - 0.05}] 0}
            }
        }

        # Rotate
        set succeeded 0
        if {[llength [info commands Rotate]] > 0} {
            if {[catch {Rotate} err] == 0} {
                set succeeded 1
            }
        }
        if {!$succeeded} {
            ::BoomFlowCapture::log "rotate: failed at [expr {$r+1}]/$numRotations for ${degrees}deg"
            break
        }
    }

    catch {UnSelectAll}
    return $succeeded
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
    set paramsKey "\"params\""
    set paramsPos [string first $paramsKey $line]
    if {$paramsPos >= 0} {
        set colonPos [string first ":" $line [expr {$paramsPos + [string length $paramsKey]}]]
        if {$colonPos >= 0} {
            set firstBrace [string first "\173" $line [expr {$colonPos + 1}]]
            if {$firstBrace >= 0} {
                set depth 0
                set inString 0
                set escaped 0
                set lastBrace -1
                for {set idx $firstBrace} {$idx < [string length $line]} {incr idx} {
                    set ch [string index $line $idx]
                    if {$escaped} {
                        set escaped 0
                        continue
                    }
                    if {$ch eq "\\"} {
                        set escaped 1
                        continue
                    }
                    if {$ch eq "\""} {
                        set inString [expr {!$inString}]
                        continue
                    }
                    if {$inString} {
                        continue
                    }
                    scan $ch %c chCode
                    if {$chCode == 123} {
                        incr depth
                    } elseif {$chCode == 125} {
                        incr depth -1
                        if {$depth == 0} {
                            set lastBrace $idx
                            break
                        }
                    }
                }
                if {$lastBrace >= $firstBrace} {
                    set paramsJson [string range $line $firstBrace $lastBrace]
                }
            }
        }
    }

    return [dict create id $id command $command paramsJson $paramsJson]
}

proc ::BoomFlowCapture::parseRouterRequestLine {line} {
    set text [string trim $line]
    set prefix "REQUEST:"
    if {![string match "${prefix}*" $text]} {
        return ""
    }

    set rest [string range $text [string length $prefix] end]
    set splitAt [string first ":" $rest]
    if {$splitAt < 0} {
        return ""
    }

    set requestId [string range $rest 0 [expr {$splitAt - 1}]]
    set payloadJson [string range $rest [expr {$splitAt + 1}] end]
    if {$requestId eq "" || $payloadJson eq ""} {
        return ""
    }

    set parsed [::BoomFlowCapture::parseRequest $payloadJson]
    if {[dict get $parsed id] eq ""} {
        dict set parsed id $requestId
    }
    dict set parsed routerRequestId $requestId
    return $parsed
}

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
            lassign [::BoomFlowCapture::invokeMethod $sessionObj $method $args] callRc rc
            if {$callRc == 0} {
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
            lassign [::BoomFlowCapture::invokeMethod $sessionObj $createMethod $args] callRc candidateIter
            if {$callRc == 0 && ![::BoomFlowCapture::isNullLike $candidateIter]} {
                set iterObj $candidateIter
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
                lassign [::BoomFlowCapture::invokeMethod $iterObj $nextMethod $args] callRc candidateDesign
                if {$callRc == 0 && ![::BoomFlowCapture::isNullLike $candidateDesign]} {
                    set designObj $candidateDesign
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
                    lassign [::BoomFlowCapture::invokeMethod $iterObj $nextMethod $args] callRc candidateDesign
                    if {$callRc == 0 && ![::BoomFlowCapture::isNullLike $candidateDesign]} {
                        set designObj $candidateDesign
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

proc ::BoomFlowCapture::dispatchCommand {id command paramsJson} {
    switch -exact -- $command {
        "debugSelection" {
            set resultJson [::BoomFlowCapture::debugSelectionJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "realignOffpageNames" {
            set resultJson [::BoomFlowCapture::realignSelectedOffpageNamesJson $paramsJson]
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
        "annotateSelectedParts" {
            set resultJson [::BoomFlowCapture::annotateSelectedPartsJson $paramsJson]
            return [::BoomFlowCapture::buildOkResponse $id $resultJson]
        }
        "inspectSelectedParts" {
            set resultJson [::BoomFlowCapture::inspectSelectedPartsJson $paramsJson]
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

proc ::BoomFlowCapture::handleRouterReadable {} {
    variable routerPipe

    if {$routerPipe eq ""} {
        return
    }

    if {[eof $routerPipe]} {
        ::BoomFlowCapture::log "router pipe closed"
        ::BoomFlowCapture::stopBridge
        return
    }

    set readLen [gets $routerPipe line]
    if {$readLen < 0} {
        return
    }

    set request [::BoomFlowCapture::parseRouterRequestLine $line]
    if {$request eq ""} {
        ::BoomFlowCapture::debugLog "router ignored line: $line"
        return
    }

    set routerRequestId [dict get $request routerRequestId]
    set id [dict get $request id]
    set command [dict get $request command]
    set paramsJson [dict get $request paramsJson]

    if {$id eq ""} {
        set response [::BoomFlowCapture::buildErrorResponse "unknown" "INVALID_REQUEST" "Missing request id"]
    } elseif {$command eq ""} {
        set response [::BoomFlowCapture::buildErrorResponse $id "INVALID_REQUEST" "Missing command"]
    } else {
        set rc [catch {
            set response [::BoomFlowCapture::dispatchCommand $id $command $paramsJson]
        } err]
        if {$rc != 0} {
            set response [::BoomFlowCapture::buildErrorResponse $id "CAPTURE_COMMAND_ERROR" $err]
        }
    }

    set response [string map [list "\n" "" "\r" ""] $response]
    catch {puts $routerPipe "RESPONSE:$routerRequestId:$response"; flush $routerPipe}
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
    variable routerPipe
    variable routerReadyPort
    variable routerStartDone
    variable bridgeMode
    variable started

    if {$bridgeServer ne ""} {
        catch {close $bridgeServer}
        set bridgeServer ""
    }
    if {$routerPipe ne ""} {
        catch {fileevent $routerPipe readable ""}
        catch {close $routerPipe}
        set routerPipe ""
    }
    set routerReadyPort 0
    set routerStartDone 0
    set bridgeMode ""
    set started 0
    ::BoomFlowCapture::log "stopped"
}

proc ::BoomFlowCapture::startBridge {{port 8330}} {
    variable bridgePort
    variable bridgeServer
    variable bridgeMode
    variable routerPipe
    variable routerReadyPort
    variable routerStartDone
    variable started

    if {$started} {
        ::BoomFlowCapture::log "already running on port $bridgePort"
        return $bridgePort
    }

    set bridgePort $port
    set routerBin [::BoomFlowCapture::getRouterBinaryPath]
    set routerScript [::BoomFlowCapture::getRouterScriptPath]
    set routerCmd ""
    if {$routerBin ne "" && [file exists $routerBin]} {
        set instanceId [::BoomFlowCapture::getBridgeInstanceId]
        set routerCmd [list | $routerBin --mode capture --port $bridgePort --instance-id $instanceId]
    } elseif {$routerScript ne "" && [file exists $routerScript]} {
        set instanceId [::BoomFlowCapture::getBridgeInstanceId]
        set routerCmd [list | node $routerScript --port $bridgePort --instance-id $instanceId]
    }
    if {$routerCmd ne ""} {
        set routerRc [catch {open $routerCmd r+} pipeOrError]
        if {$routerRc == 0} {
            set routerPipe $pipeOrError
            fconfigure $routerPipe -buffering line -translation lf -encoding utf-8 -blocking 0
            set startMs [::BoomFlowCapture::nowMillis]
            set startupError ""
            set waitIter 0
            while {$waitIter < 60} {
                incr waitIter
                set elapsedMs [expr {[::BoomFlowCapture::nowMillis] - $startMs}]
                if {$elapsedMs >= 2500} {
                    break
                }
                if {[eof $routerPipe]} {
                    set startupError "router process exited"
                    break
                }
                set readLen [gets $routerPipe line]
                if {$readLen >= 0} {
                    set line [string trim $line]
                    if {[regexp {^READY:([0-9]+)$} $line _ readyPort]} {
                        set routerReadyPort $readyPort
                        set routerStartDone 1
                        break
                    }
                    ::BoomFlowCapture::debugLog "router startup: $line"
                }
                catch {update}
                after 50
            }

            if {$routerStartDone} {
                fileevent $routerPipe readable [list ::BoomFlowCapture::handleRouterReadable]
                set bridgeMode "router"
                set started 1
                ::BoomFlowCapture::resolveOffpageLibrary
                ::BoomFlowCapture::log "started router on port $routerReadyPort"
                return $routerReadyPort
            }

            catch {close $routerPipe}
            set routerPipe ""
            ::BoomFlowCapture::log "router start failed: [expr {$startupError ne "" ? $startupError : "timeout waiting for READY"}]"
        } else {
            ::BoomFlowCapture::log "router start failed: $pipeOrError"
        }
    } else {
        ::BoomFlowCapture::log "router script not found; using legacy Tcl socket"
    }

    set rc [catch {socket -server ::BoomFlowCapture::acceptClient $bridgePort} serverOrError]
    if {$rc != 0} {
        return -code error "failed to listen on port $bridgePort: $serverOrError"
    }
    set bridgeServer $serverOrError
    set bridgeMode "legacy"
    set started 1

    ::BoomFlowCapture::resolveOffpageLibrary

    ::BoomFlowCapture::log "started legacy socket on port $bridgePort"
    return $bridgePort
}

# Auto-start on source for MVP workflow.
if {![info exists ::BoomFlowCapture::started] || !$::BoomFlowCapture::started} {
    set rc [catch {::BoomFlowCapture::startBridge 8330} err]
    if {$rc != 0} {
        ::BoomFlowCapture::log "start failed: $err"
    }
}
