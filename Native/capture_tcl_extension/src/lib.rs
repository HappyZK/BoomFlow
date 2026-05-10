#![allow(non_camel_case_types)]

use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use pbkdf2::pbkdf2_hmac;
use sha2::Sha256;
use std::{
    ffi::{c_void, CStr, CString},
    fs,
    os::raw::{c_char, c_int},
    ptr,
    sync::OnceLock,
};
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};

type ClientData = *mut c_void;
type Tcl_Interp = c_void;
type Tcl_Obj = c_void;
type Tcl_ObjCmdProc =
    unsafe extern "C" fn(ClientData, *mut Tcl_Interp, c_int, *const *mut Tcl_Obj) -> c_int;
type Tcl_CmdDeleteProc = unsafe extern "C" fn(ClientData);

const TCL_OK: c_int = 0;
const TCL_ERROR: c_int = 1;
const TCL_EVAL_GLOBAL: c_int = 1 << 10;
const PAYLOAD_MAGIC: &[u8] = b"BFCAP001";
const SALT_LEN: usize = 16;
const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;
const HEADER_LEN: usize = PAYLOAD_MAGIC.len() + SALT_LEN + NONCE_LEN + TAG_LEN;
const PBKDF2_ITERATIONS: u32 = 210_000;
const CAPTURE_PAYLOAD_PASSWORD: &str = env!("BOOMFLOW_CAPTURE_PAYLOAD_PASSWORD");

type TclCreateObjCommand = unsafe extern "C" fn(
    *mut Tcl_Interp,
    *const c_char,
    Tcl_ObjCmdProc,
    ClientData,
    Option<Tcl_CmdDeleteProc>,
) -> *mut c_void;
type TclSetResult = unsafe extern "C" fn(
    *mut Tcl_Interp,
    *mut c_char,
    Option<unsafe extern "C" fn(*mut c_char)>,
);
type TclGetString = unsafe extern "C" fn(*mut Tcl_Obj) -> *mut c_char;
type TclEvalEx = unsafe extern "C" fn(*mut Tcl_Interp, *const c_char, c_int, c_int) -> c_int;

struct TclApi {
    create_obj_command: TclCreateObjCommand,
    set_result: TclSetResult,
    get_string: TclGetString,
    eval_ex: TclEvalEx,
}

static TCL_API: OnceLock<Result<TclApi, String>> = OnceLock::new();

static PACKAGE_NAME: &[u8] = b"Boomflowcapture\0";
static PING_COMMAND: &[u8] = b"boomflow_native_ping\0";
static LOAD_CAPTURE_COMMAND: &[u8] = b"boomflow_load_protected_capture\0";
static PING_RESULT: &[u8] = b"boomflow-native-ok\0";

unsafe fn load_tcl_symbol<T>(module: *mut c_void, name: &'static [u8]) -> Result<T, String> {
    let address = GetProcAddress(module, name.as_ptr());
    match address {
        Some(proc_address) => Ok(std::mem::transmute_copy::<_, T>(&proc_address)),
        None => {
            let printable = String::from_utf8_lossy(&name[..name.len().saturating_sub(1)]);
            Err(format!("Cannot resolve Tcl API: {printable}"))
        }
    }
}

unsafe fn resolve_tcl_api() -> Result<&'static TclApi, String> {
    let result = TCL_API.get_or_init(|| {
        let module = GetModuleHandleA(b"tcl86.dll\0".as_ptr());
        if module.is_null() {
            return Err("Cannot find loaded Tcl runtime: tcl86.dll".to_string());
        }

        Ok(TclApi {
            create_obj_command: load_tcl_symbol(module, b"Tcl_CreateObjCommand\0")?,
            set_result: load_tcl_symbol(module, b"Tcl_SetResult\0")?,
            get_string: load_tcl_symbol(module, b"Tcl_GetString\0")?,
            eval_ex: load_tcl_symbol(module, b"Tcl_EvalEx\0")?,
        })
    });
    match result {
        Ok(api) => Ok(api),
        Err(error) => Err(error.clone()),
    }
}

unsafe fn set_tcl_error(interp: *mut Tcl_Interp, message: impl AsRef<str>) -> c_int {
    let api = match resolve_tcl_api() {
        Ok(api) => api,
        Err(_) => return TCL_ERROR,
    };
    let sanitized = message.as_ref().replace('\0', " ");
    match CString::new(sanitized) {
        Ok(c_message) => (api.set_result)(interp, c_message.into_raw(), Some(free_c_string)),
        Err(_) => (api.set_result)(
            interp,
            b"BoomFlow Capture native error\0".as_ptr() as *mut c_char,
            None,
        ),
    }
    TCL_ERROR
}

unsafe extern "C" fn free_c_string(value: *mut c_char) {
    if !value.is_null() {
        let _ = CString::from_raw(value);
    }
}

fn decrypt_payload(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.len() <= HEADER_LEN {
        return Err("Protected Capture payload is too short.".to_string());
    }
    if &bytes[..PAYLOAD_MAGIC.len()] != PAYLOAD_MAGIC {
        return Err("Protected Capture payload has an invalid signature.".to_string());
    }

    let mut offset = PAYLOAD_MAGIC.len();
    let salt = &bytes[offset..offset + SALT_LEN];
    offset += SALT_LEN;
    let nonce = &bytes[offset..offset + NONCE_LEN];
    offset += NONCE_LEN;
    let tag = &bytes[offset..offset + TAG_LEN];
    offset += TAG_LEN;
    let ciphertext = &bytes[offset..];

    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(
        CAPTURE_PAYLOAD_PASSWORD.as_bytes(),
        salt,
        PBKDF2_ITERATIONS,
        &mut key,
    );

    let cipher = Aes256Gcm::new_from_slice(&key)
        .map_err(|_| "Failed to initialize Capture payload cipher.".to_string())?;
    let mut combined = Vec::with_capacity(ciphertext.len() + TAG_LEN);
    combined.extend_from_slice(ciphertext);
    combined.extend_from_slice(tag);
    cipher
        .decrypt(Nonce::from_slice(nonce), combined.as_ref())
        .map_err(|_| "Failed to decrypt Capture payload.".to_string())
}

unsafe extern "C" fn boomflow_native_ping(
    _client_data: ClientData,
    interp: *mut Tcl_Interp,
    _objc: c_int,
    _objv: *const *mut Tcl_Obj,
) -> c_int {
    let api = match resolve_tcl_api() {
        Ok(api) => api,
        Err(error) => return set_tcl_error(interp, error),
    };
    (api.set_result)(interp, PING_RESULT.as_ptr() as *mut c_char, None);
    TCL_OK
}

unsafe extern "C" fn boomflow_load_protected_capture(
    _client_data: ClientData,
    interp: *mut Tcl_Interp,
    objc: c_int,
    objv: *const *mut Tcl_Obj,
) -> c_int {
    let api = match resolve_tcl_api() {
        Ok(api) => api,
        Err(error) => return set_tcl_error(interp, error),
    };

    if objc != 2 || objv.is_null() {
        return set_tcl_error(interp, "Usage: boomflow_load_protected_capture payload_path");
    }

    let payload_obj = *objv.add(1);
    if payload_obj.is_null() {
        return set_tcl_error(interp, "Capture protected payload path is empty.");
    }

    let payload_path_ptr = (api.get_string)(payload_obj);
    if payload_path_ptr.is_null() {
        return set_tcl_error(interp, "Cannot read Capture protected payload path.");
    }

    let payload_path = match CStr::from_ptr(payload_path_ptr).to_str() {
        Ok(value) if !value.trim().is_empty() => value.to_string(),
        _ => return set_tcl_error(interp, "Capture protected payload path is invalid."),
    };

    let payload = match fs::read(&payload_path) {
        Ok(value) => value,
        Err(error) => {
            return set_tcl_error(
                interp,
                format!("Cannot read Capture protected payload: {error}"),
            )
        }
    };

    let script = match decrypt_payload(&payload) {
        Ok(value) => value,
        Err(error) => return set_tcl_error(interp, error),
    };

    if script.len() > c_int::MAX as usize {
        return set_tcl_error(interp, "Capture protected payload is too large.");
    }

    (api.eval_ex)(
        interp,
        script.as_ptr() as *const c_char,
        script.len() as c_int,
        TCL_EVAL_GLOBAL,
    )
}

#[no_mangle]
pub unsafe extern "C" fn Boomflowcapture_Init(interp: *mut Tcl_Interp) -> c_int {
    if interp.is_null() {
        return TCL_ERROR;
    }

    let api = match resolve_tcl_api() {
        Ok(api) => api,
        Err(_) => return TCL_ERROR,
    };

    let command = (api.create_obj_command)(
        interp,
        PING_COMMAND.as_ptr() as *const c_char,
        boomflow_native_ping,
        ptr::null_mut(),
        None,
    );
    if command.is_null() {
        return TCL_ERROR;
    }

    let command = (api.create_obj_command)(
        interp,
        LOAD_CAPTURE_COMMAND.as_ptr() as *const c_char,
        boomflow_load_protected_capture,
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
