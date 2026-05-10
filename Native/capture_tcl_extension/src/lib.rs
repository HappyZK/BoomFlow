#![allow(non_camel_case_types)]

use std::{
    ffi::c_void,
    os::raw::{c_char, c_int},
    ptr,
};

type ClientData = *mut c_void;
type Tcl_Interp = c_void;
type Tcl_Obj = c_void;
type Tcl_ObjCmdProc =
    unsafe extern "C" fn(ClientData, *mut Tcl_Interp, c_int, *const *mut Tcl_Obj) -> c_int;
type Tcl_CmdDeleteProc = unsafe extern "C" fn(ClientData);

const TCL_OK: c_int = 0;
const TCL_ERROR: c_int = 1;

#[link(name = "tcl86")]
extern "C" {
    fn Tcl_CreateObjCommand(
        interp: *mut Tcl_Interp,
        cmd_name: *const c_char,
        proc_: Tcl_ObjCmdProc,
        client_data: ClientData,
        delete_proc: Option<Tcl_CmdDeleteProc>,
    ) -> *mut c_void;
    fn Tcl_SetResult(interp: *mut Tcl_Interp, result: *mut c_char, free_proc: Option<unsafe extern "C" fn(*mut c_char)>);
}

static PACKAGE_NAME: &[u8] = b"Boomflowcapture\0";
static PING_COMMAND: &[u8] = b"boomflow_native_ping\0";
static PING_RESULT: &[u8] = b"boomflow-native-ok\0";

unsafe extern "C" fn boomflow_native_ping(
    _client_data: ClientData,
    interp: *mut Tcl_Interp,
    _objc: c_int,
    _objv: *const *mut Tcl_Obj,
) -> c_int {
    Tcl_SetResult(interp, PING_RESULT.as_ptr() as *mut c_char, None);
    TCL_OK
}

#[no_mangle]
pub unsafe extern "C" fn Boomflowcapture_Init(interp: *mut Tcl_Interp) -> c_int {
    if interp.is_null() {
        return TCL_ERROR;
    }

    let command = Tcl_CreateObjCommand(
        interp,
        PING_COMMAND.as_ptr() as *const c_char,
        boomflow_native_ping,
        ptr::null_mut(),
        None,
    );
    if command.is_null() {
        return TCL_ERROR;
    }

    TCL_OK
}

#[no_mangle]
pub unsafe extern "C" fn Boomflow_capture_native_Init(interp: *mut Tcl_Interp) -> c_int {
    Boomflowcapture_Init(interp)
}

#[no_mangle]
pub unsafe extern "C" fn Boomflowcapturenative_Init(interp: *mut Tcl_Interp) -> c_int {
    Boomflowcapture_Init(interp)
}

#[no_mangle]
pub unsafe extern "C" fn Boomflow_capture_Init(interp: *mut Tcl_Interp) -> c_int {
    Boomflowcapture_Init(interp)
}

#[no_mangle]
pub unsafe extern "C" fn Boomflowcapture_SafeInit(interp: *mut Tcl_Interp) -> c_int {
    Boomflowcapture_Init(interp)
}

#[used]
static _PACKAGE_NAME_MARKER: &[u8] = PACKAGE_NAME;
