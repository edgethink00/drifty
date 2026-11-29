use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use tauri::{async_runtime, AppHandle, Manager};

/// A year of dense records is a few hundred megabytes at most; anything larger
/// is not an export the renderer built.
const MAX_RECORDS_EXPORT_BYTES: usize = 512 * 1024 * 1024;
const MAX_NAME_ATTEMPTS: u32 = 100;
const FALLBACK_FILE_NAME: &str = "drifty-records.csv";

/// Save an export of the person's own records into Downloads under a name that
/// never replaces an earlier file, and return where it went. The renderer builds
/// the CSV or JSON from local timeline reads; this command only writes it.
#[tauri::command]
pub async fn records_export_save(
    app: AppHandle,
    file_name: String,
    contents: String,
) -> Result<String, String> {
    if contents.len() > MAX_RECORDS_EXPORT_BYTES {
        return Err("The export is too large to save.".to_string());
    }
    let name = sanitize_export_file_name(&file_name);
    let directory = app
        .path()
        .download_dir()
        .map_err(|error| format!("Could not find the Downloads folder: {error}"))?;
    let saved = async_runtime::spawn_blocking(move || {
        write_new_export_file(&directory, &name, contents.as_bytes())
    })
    .await
    .map_err(|error| error.to_string())??;
    Ok(saved.to_string_lossy().into_owned())
}

/// Keep a plain file name with a .csv or .json extension.
fn sanitize_export_file_name(file_name: &str) -> String {
    let cleaned: String = file_name
        .chars()
        .filter(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | '.')
        })
        .collect();
    let cleaned = cleaned.trim_start_matches('.');
    let has_extension = cleaned.ends_with(".csv") || cleaned.ends_with(".json");
    if cleaned.len() > 5 && has_extension && cleaned.len() <= 128 {
        cleaned.to_string()
    } else {
        FALLBACK_FILE_NAME.to_string()
    }
}

fn write_new_export_file(
    directory: &Path,
    file_name: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    std::fs::create_dir_all(directory)
        .map_err(|error| format!("Could not save the export: {error}"))?;
    let (stem, extension) = file_name.rsplit_once('.').unwrap_or((file_name, "csv"));
    for attempt in 1..=MAX_NAME_ATTEMPTS {
        let candidate = if attempt == 1 {
            directory.join(file_name)
        } else {
            directory.join(format!("{stem} ({attempt}).{extension}"))
        };
        let mut file = match OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => file,
            Err(error) if error.kind() == ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("Could not save the export: {error}")),
        };
        if let Err(error) = file.write_all(bytes) {
            drop(file);
            let _ = std::fs::remove_file(&candidate);
            return Err(format!("Could not save the export: {error}"));
        }
        return Ok(candidate);
    }
    Err("Could not find an unused file name in the Downloads folder.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_plain_csv_and_json_names_only() {
        assert_eq!(
            sanitize_export_file_name("drifty-records-2026-11-01-to-2026-11-30.csv"),
            "drifty-records-2026-11-01-to-2026-11-30.csv"
        );
        assert_eq!(
            sanitize_export_file_name("drifty-records-until-2026-11-30.json"),
            "drifty-records-until-2026-11-30.json"
        );
        assert_eq!(
            sanitize_export_file_name("../../etc/passwd"),
            FALLBACK_FILE_NAME
        );
        assert_eq!(sanitize_export_file_name("records.exe"), FALLBACK_FILE_NAME);
        assert_eq!(sanitize_export_file_name("../secret.csv"), "secret.csv");
    }

    #[test]
    fn never_replaces_an_earlier_export() {
        let directory = tempfile::tempdir().unwrap();
        let first =
            write_new_export_file(directory.path(), "drifty-records-2026-11-30.csv", b"a").unwrap();
        let second =
            write_new_export_file(directory.path(), "drifty-records-2026-11-30.csv", b"b").unwrap();
        assert_eq!(first.file_name().unwrap(), "drifty-records-2026-11-30.csv");
        assert_eq!(
            second.file_name().unwrap(),
            "drifty-records-2026-11-30 (2).csv"
        );
        assert_eq!(std::fs::read(first).unwrap(), b"a");
        assert_eq!(std::fs::read(second).unwrap(), b"b");
    }
}
