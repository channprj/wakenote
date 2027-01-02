fn main() {
    // ggml-metal (via whisper-rs-sys) compiles `@available` checks that recent
    // Apple clang lowers to `___isPlatformVersionAtLeast`. That symbol lives in
    // clang's compiler-rt (`libclang_rt.osx.a`), which Rust's `-nodefaultlibs`
    // link line omits — so the final binary/test fails to link. Add it back.
    #[cfg(target_os = "macos")]
    link_clang_compiler_rt();

    // Tauri checks Windows resource paths while this crate compiles. sherpa-rs-sys
    // has already copied its DLLs into the Cargo profile directory by then, but
    // NSIS does not bundle those DLLs unless they are listed as resources.
    #[cfg(windows)]
    stage_windows_runtime_dlls();

    tauri_build::build();
}

#[cfg(windows)]
fn stage_windows_runtime_dlls() {
    use std::path::{Path, PathBuf};

    const DLLS: [&str; 4] = [
        "sherpa-onnx-c-api.dll",
        "sherpa-onnx-cxx-api.dll",
        "onnxruntime.dll",
        "onnxruntime_providers_shared.dll",
    ];

    let manifest_dir = PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
    let destination = manifest_dir.join("resources").join("windows");
    std::fs::create_dir_all(&destination).expect("create Windows runtime resource directory");

    let profile_dir = cargo_profile_dir();
    let target_dir = profile_dir
        .parent()
        .map(Path::to_path_buf)
        .unwrap_or_else(|| profile_dir.clone());
    for name in DLLS {
        println!("cargo:rerun-if-changed={}", profile_dir.join(name).display());
        let source = [
            profile_dir.clone(),
            profile_dir.join("deps"),
            target_dir.join("release"),
            target_dir.join("release").join("deps"),
            target_dir.join("debug"),
            target_dir.join("debug").join("deps"),
        ]
        .into_iter()
        .map(|dir| dir.join(name))
        .find(|candidate| candidate.is_file());
        let Some(source) = source else {
            // `cargo check` can run before the sherpa build script copies the
            // DLLs. The later compile that actually links the app stages them.
            println!("cargo:warning=Windows runtime DLL is not ready yet: {name}");
            continue;
        };
        let target = destination.join(name);
        if target.is_file()
            && std::fs::read(&source).ok().as_deref() == std::fs::read(&target).ok().as_deref()
        {
            continue;
        }
        std::fs::copy(&source, &target).unwrap_or_else(|error| {
            panic!("failed to stage {}: {error}", source.display());
        });
    }
}

#[cfg(windows)]
fn cargo_profile_dir() -> std::path::PathBuf {
    let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").expect("OUT_DIR"));
    let profile = std::env::var("PROFILE").expect("PROFILE");
    let mut current = out_dir.as_path();
    while let Some(parent) = current.parent() {
        if parent.ends_with(&profile) {
            return parent.to_path_buf();
        }
        current = parent;
    }
    panic!("could not find the Cargo profile directory from OUT_DIR");
}

#[cfg(target_os = "macos")]
fn link_clang_compiler_rt() {
    use std::path::Path;
    use std::process::Command;

    let Ok(output) = Command::new("clang").arg("-print-runtime-dir").output() else {
        println!("cargo:warning=`clang -print-runtime-dir` failed; skipping compiler-rt link");
        return;
    };
    let dir = String::from_utf8_lossy(&output.stdout);
    let rt = Path::new(dir.trim()).join("libclang_rt.osx.a");
    if rt.exists() {
        // `rustc-link-arg` applies to bins, tests, and examples (not the lib
        // rlib) — exactly the targets that perform a final link.
        println!("cargo:rustc-link-arg={}", rt.display());
    } else {
        println!(
            "cargo:warning=libclang_rt.osx.a not found at {}",
            rt.display()
        );
    }
}
