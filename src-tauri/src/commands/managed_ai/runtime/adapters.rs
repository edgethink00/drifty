//! Optional LoRA adapters that ship alongside a managed base model.
//!
//! An adapter is used only when every file the catalog lists is present in the
//! model's adapters folder with the pinned size and SHA-256. Anything else,
//! including a partial set, starts the base model alone, exactly as before.
//!
//! Adapters also need a machine that is a good fit for the model (16 GiB for
//! the 4B model). On 8 GiB Macs they added 105-152 MiB and new swap at model
//! load in the 8 GiB product-runtime test, so those Macs keep the base model.

use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha256};

use super::super::catalog::{ManagedAiAdapterSpec, ADAPTER_DIR_NAME};
use super::super::hardware::machine_memory_bytes;
use super::super::ManagedAiModelSpec;

pub(super) struct VerifiedAdapter {
    pub(super) path: PathBuf,
    pub(super) scale: &'static str,
}

/// The adapters to load, after checking every pinned file. The FNAME:SCALE
/// argument form cannot carry a Windows drive path, so adapters are used on
/// macOS only.
pub(super) fn verified_adapters(
    artifact_dir: &Path,
    spec: ManagedAiModelSpec,
) -> Vec<VerifiedAdapter> {
    verified_adapters_for_memory(artifact_dir, spec, machine_memory_bytes())
}

fn verified_adapters_for_memory(
    artifact_dir: &Path,
    spec: ManagedAiModelSpec,
    memory_bytes: Option<u64>,
) -> Vec<VerifiedAdapter> {
    if !adapters_allowed(spec, memory_bytes) {
        return Vec::new();
    }
    let dir = artifact_dir.join(ADAPTER_DIR_NAME);
    let mut verified = Vec::with_capacity(spec.adapters.len());
    for adapter in spec.adapters {
        let path = dir.join(adapter.file_name);
        if !adapter_size_matches(&path, adapter) || !adapter_hash_matches(&path, adapter) {
            return Vec::new();
        }
        verified.push(VerifiedAdapter {
            path,
            scale: adapter.scale,
        });
    }
    verified
}

/// How many adapters a running server was started with, judged by the pinned
/// sizes. Start already checked the hashes; status polling must stay cheap.
pub(super) fn installed_adapter_count(
    artifact_dir: &Path,
    spec: ManagedAiModelSpec,
) -> Option<u32> {
    installed_adapter_count_for_memory(artifact_dir, spec, machine_memory_bytes())
}

fn installed_adapter_count_for_memory(
    artifact_dir: &Path,
    spec: ManagedAiModelSpec,
    memory_bytes: Option<u64>,
) -> Option<u32> {
    if !adapters_allowed(spec, memory_bytes) {
        return None;
    }
    let dir = artifact_dir.join(ADAPTER_DIR_NAME);
    spec.adapters
        .iter()
        .all(|adapter| adapter_size_matches(&dir.join(adapter.file_name), adapter))
        .then(|| u32::try_from(spec.adapters.len()).unwrap_or(0))
}

fn adapters_supported() -> bool {
    cfg!(target_os = "macos")
}

/// Adapters run only where the base model is a good fit, so smaller machines
/// keep exactly the memory profile of the base model.
fn adapters_allowed(spec: ManagedAiModelSpec, memory_bytes: Option<u64>) -> bool {
    adapters_supported()
        && !spec.adapters.is_empty()
        && memory_bytes.is_some_and(|bytes| bytes >= spec.good_memory_bytes)
}

fn adapter_size_matches(path: &Path, adapter: &ManagedAiAdapterSpec) -> bool {
    path.metadata()
        .is_ok_and(|metadata| metadata.is_file() && metadata.len() == adapter.expected_size_bytes)
}

fn adapter_hash_matches(path: &Path, adapter: &ManagedAiAdapterSpec) -> bool {
    let Ok(mut file) = File::open(path) else {
        return false;
    };
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    loop {
        match file.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => hasher.update(&buffer[..read]),
            Err(_) => return false,
        }
    }
    format!("{:x}", hasher.finalize()) == adapter.expected_sha256
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;

    const GIB: u64 = 1024 * 1024 * 1024;
    const ROOMY: Option<u64> = Some(64 * GIB);

    fn spec_with(adapters: &'static [ManagedAiAdapterSpec]) -> ManagedAiModelSpec {
        let mut spec =
            super::super::super::require_model("drifty-qwen3-5-4b-default").expect("model");
        spec.adapters = adapters;
        spec
    }

    // sha256("adapter-one"), 11 bytes
    const ONE: &[ManagedAiAdapterSpec] = &[ManagedAiAdapterSpec {
        file_name: "one.gguf",
        expected_size_bytes: 11,
        expected_sha256: "a4f3b5ea0dc48df8e0e9c7da3b0e2a5ff9b5af83f7a3c2c3cb6d4b5a3e1d9f06",
        scale: "0.5",
    }];

    #[test]
    fn missing_or_mismatched_adapters_fall_back_to_the_base_model() {
        let root = tempfile::tempdir().expect("temp root");
        let spec = spec_with(ONE);
        assert!(verified_adapters_for_memory(root.path(), spec, ROOMY).is_empty());
        fs::create_dir_all(root.path().join(ADAPTER_DIR_NAME)).expect("adapter dir");
        fs::write(
            root.path().join(ADAPTER_DIR_NAME).join("one.gguf"),
            b"adapter-two",
        )
        .expect("write");
        // Same size, different bytes: the size check passes but the hash does not.
        assert!(verified_adapters_for_memory(root.path(), spec, ROOMY).is_empty());
    }

    fn pinned_one(root: &Path) -> &'static [ManagedAiAdapterSpec] {
        let dir = root.join(ADAPTER_DIR_NAME);
        fs::create_dir_all(&dir).expect("adapter dir");
        fs::write(dir.join("one.gguf"), b"adapter-one").expect("write");
        let digest = format!("{:x}", Sha256::digest(b"adapter-one"));
        Box::leak(Box::new([ManagedAiAdapterSpec {
            file_name: "one.gguf",
            expected_size_bytes: 11,
            expected_sha256: Box::leak(digest.into_boxed_str()),
            scale: "0.5",
        }]))
    }

    #[test]
    fn pinned_adapters_are_loaded_with_their_scale() {
        let root = tempfile::tempdir().expect("temp root");
        let pinned = pinned_one(root.path());
        let adapters = verified_adapters_for_memory(root.path(), spec_with(pinned), ROOMY);
        if adapters_supported() {
            assert_eq!(adapters.len(), 1);
            assert_eq!(adapters[0].scale, "0.5");
            assert_eq!(
                installed_adapter_count_for_memory(root.path(), spec_with(pinned), ROOMY),
                Some(1)
            );
        } else {
            assert!(adapters.is_empty());
        }
    }

    #[test]
    fn machines_below_the_good_fit_keep_the_base_model() {
        let root = tempfile::tempdir().expect("temp root");
        let spec = spec_with(pinned_one(root.path()));
        assert_eq!(spec.good_memory_bytes, 16 * GIB);
        for memory in [Some(8 * GIB), Some(16 * GIB - 1), None] {
            assert!(verified_adapters_for_memory(root.path(), spec, memory).is_empty());
            assert_eq!(
                installed_adapter_count_for_memory(root.path(), spec, memory),
                None
            );
        }
        if adapters_supported() {
            assert_eq!(
                verified_adapters_for_memory(root.path(), spec, Some(16 * GIB)).len(),
                1
            );
        }
    }
}
