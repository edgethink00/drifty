use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    // The same names and icon the app's Tauri build script gives its binaries.
    let icon = "../../icons/icon.ico";
    println!("cargo:rerun-if-changed={icon}");
    tauri_winres::WindowsResource::new()
        .set("ProductName", "drifty")
        .set("FileDescription", "drifty")
        .set("CompanyName", "drifty")
        .set_icon_with_id(icon, "32512")
        .compile()
        .expect("compile the browser host resources");

    if env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        link_vc_runtime_statically();
        // Derive the link timestamp and PDB id from the content, not the clock.
        println!("cargo:rustc-link-arg-bins=/Brepro");
    }
}

/// What `tauri_build` does for the app: the VC runtime is linked in and only
/// the Windows-provided UCRT stays dynamic, so no redistributable is needed.
fn link_vc_runtime_statically() {
    // Rust hard-codes msvcrt.lib; an object file with no content replaces it.
    let machine: [u8; 2] = match env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
        Ok("x86_64") => [0x64, 0x86],
        Ok("x86") => [0x4c, 0x01],
        _ => return,
    };
    let mut empty_object = [0_u8; 20];
    empty_object[..2].copy_from_slice(&machine);
    let output = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo OUT_DIR"));
    fs::write(output.join("msvcrt.lib"), empty_object).expect("write the empty msvcrt.lib");
    println!("cargo:rustc-link-search=native={}", output.display());

    for library in [
        "libvcruntimed",
        "vcruntime",
        "vcruntimed",
        "libcmtd",
        "msvcrt",
        "msvcrtd",
        "libucrt",
        "libucrtd",
    ] {
        println!("cargo:rustc-link-arg-bins=/NODEFAULTLIB:{library}.lib");
    }
    for library in ["libcmt", "libvcruntime", "ucrt"] {
        println!("cargo:rustc-link-arg-bins=/DEFAULTLIB:{library}.lib");
    }
}
