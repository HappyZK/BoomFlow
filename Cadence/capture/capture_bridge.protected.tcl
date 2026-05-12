# BoomFlow protected Capture entry.
namespace eval ::BoomFlowCaptureLoader {
    variable dir [file dirname [file normalize [info script]]]
    variable dll [file join $dir "native" "boomflow_capture_native.dll"]
    variable payload [file join $dir "capture_bridge.bfp"]
}

if {![file exists $::BoomFlowCaptureLoader::dll]} {
    error "Missing BoomFlow Capture native DLL: $::BoomFlowCaptureLoader::dll"
}

if {![file exists $::BoomFlowCaptureLoader::payload]} {
    error "Missing BoomFlow Capture protected payload: $::BoomFlowCaptureLoader::payload"
}

load $::BoomFlowCaptureLoader::dll Boomflowcapture
boomflow_load_protected_capture $::BoomFlowCaptureLoader::payload
