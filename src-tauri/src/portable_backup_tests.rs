use super::*;

#[test]
fn package_manifest_rejects_traversal_duplicates_and_unreferenced_files() {
    let content = r#"{"formatVersion":2,"data":{"notes":[],"archive":[{"id":"a","file":{"path":"C:/a.pdf"}}]}}"#;
    let good = Manifest {
        format_version: 1,
        files: vec![PackedFile {
            entry: "files/0".into(),
            source: "archive:a".into(),
        }],
        skipped_sources: vec![],
    };
    assert!(validate_archive(
        content,
        &good,
        &[
            "records.json".into(),
            "manifest.json".into(),
            "files/0".into()
        ]
    )
    .is_ok());
    let mut bad = good.clone();
    bad.files[0].entry = "../a".into();
    assert!(validate_archive(content, &bad, &[]).is_err());
    bad = good.clone();
    bad.files.push(bad.files[0].clone());
    assert!(validate_archive(content, &bad, &[]).is_err());
    bad = good;
    bad.files[0].source = "archive:missing".into();
    assert!(validate_archive(content, &bad, &[]).is_err());
    assert!(!safe_name("../a.pdf"));
    assert!(!allowed_file(Path::new("credentials.json")));
    assert!(!allowed_file(Path::new("run.exe")));
}

#[test]
fn zip_moves_archive_and_note_media_to_new_paths_without_overwriting_originals() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let root = std::env::temp_dir().join(format!("ackdeck-portable-test-{}", token().unwrap()));
    fs::create_dir_all(&root).unwrap();
    let original = root.join("original.pdf");
    fs::write(&original, b"%PDF-test-content").unwrap();
    let media = crate::phone_media::Media {
        id: "old-media".into(),
        name: "note.txt".into(),
        mime: "text/plain".into(),
        size: 9,
        base64: STANDARD.encode(b"Note text"),
    };
    let content = serde_json::json!({"formatVersion":2,"data":{"notes":[{"id":"n","attachments":[{"id":media.id,"name":media.name,"mime":media.mime,"size":media.size}]}],"archive":[{"id":"a","file":{"path":original.to_string_lossy(),"fileName":"original.pdf"},"attachments":[{"id":media.id,"name":media.name,"mime":media.mime,"size":media.size}]}]}}).to_string();
    let package = root.join("backup.zip");
    assert_eq!(
        write_zip(&content, &package, |_| Ok(media.clone())).unwrap(),
        2
    );
    let (_, content, manifest) = open_archive(&package).unwrap();
    let selected = Selected {
        token: token().unwrap(),
        path: package,
        content,
        manifest,
        restored: None,
    };
    let target = root.join("new-computer");
    let restored: Value = serde_json::from_str(&extract(&selected, &target).unwrap()).unwrap();
    let new_id = restored["data"]["notes"][0]["attachments"][0]["id"]
        .as_str()
        .unwrap();
    assert_ne!(new_id, "old-media");
    assert_eq!(
        restored["data"]["archive"][0]["attachments"][0]["id"],
        new_id
    );
    let new_media: crate::phone_media::Media = serde_json::from_slice(
        &fs::read(target.join("media").join(format!("{new_id}.json"))).unwrap(),
    )
    .unwrap();
    assert!(crate::phone_media::valid_media(&new_media));
    assert_eq!(new_media.base64, media.base64);
    assert_eq!(
        fs::read(
            restored["data"]["archive"][0]["file"]["path"]
                .as_str()
                .unwrap()
        )
        .unwrap(),
        b"%PDF-test-content"
    );
    assert_eq!(fs::read(&original).unwrap(), b"%PDF-test-content");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn missing_files_and_secret_media_never_publish_a_partial_backup() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let root = std::env::temp_dir().join(format!("ackdeck-portable-test-{}", token().unwrap()));
    fs::create_dir_all(&root).unwrap();
    let content = serde_json::json!({"formatVersion":2,"data":{"notes":[],"archive":[{"id":"a","file":{"path":root.join("missing.pdf").to_string_lossy(),"fileName":"missing.pdf"}}]}}).to_string();
    let package = root.join("backup.zip");
    assert!(write_zip(&content, &package, |_| Err(error())).is_err());
    assert!(!package.exists());
    assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
    fs::write(&package, b"previous complete backup").unwrap();
    assert!(write_zip(&content, &package, |_| Err(error())).is_err());
    assert_eq!(fs::read(&package).unwrap(), b"previous complete backup");
    fs::remove_file(&package).unwrap();
    let secret = ["AI", "za", &"x".repeat(35)].concat();
    let media = crate::phone_media::Media {
        id: "m".into(),
        name: "note.txt".into(),
        mime: "text/plain".into(),
        size: secret.len(),
        base64: STANDARD.encode(secret),
    };
    let content = serde_json::json!({"formatVersion":2,"data":{"notes":[{"attachments":[{"id":"m"}]}],"archive":[]}}).to_string();
    assert!(write_zip(&content, &package, |_| Ok(media.clone())).is_err());
    assert!(!package.exists());
    fs::remove_dir_all(root).unwrap();
}

struct TempDirGuard(PathBuf);
impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn auto_backup_skips_missing_and_disallowed_sources_but_never_skips_secrets() {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let guard = TempDirGuard(
        std::env::temp_dir().join(format!("ackdeck-auto-portable-test-{}", token().unwrap())),
    );
    let root = &guard.0;
    fs::create_dir_all(root).unwrap();
    let valid_pdf = root.join("valid.pdf");
    fs::write(&valid_pdf, b"%PDF-auto-valid").unwrap();
    let missing_pdf = root.join("missing.pdf");
    let disallowed_exe = root.join("tool.exe");
    fs::write(&disallowed_exe, b"MZfake").unwrap();

    let content = serde_json::json!({
        "formatVersion": 2,
        "data": {
            "notes": [
                { "id": "n1", "attachments": [{ "id": "uncached-media", "name": "a.txt", "mime": "text/plain", "size": 3 }] }
            ],
            "archive": [
                { "id": "valid", "file": { "path": valid_pdf.to_string_lossy(), "fileName": "valid.pdf" } },
                { "id": "missing", "file": { "path": missing_pdf.to_string_lossy(), "fileName": "missing.pdf" } },
                { "id": "bad_ext", "file": { "path": disallowed_exe.to_string_lossy(), "fileName": "tool.exe" } }
            ]
        }
    })
    .to_string();

    let package = root.join("auto-backup.zip");
    let packed_count =
        write_zip_with_mode(&content, &package, true, |_| Err("uncached".into())).unwrap();
    assert_eq!(packed_count, 1);

    let (_, loaded_content, manifest) = open_archive(&package).unwrap();
    assert_eq!(manifest.files.len(), 1);
    assert_eq!(manifest.files[0].entry, "files/0");
    assert_eq!(manifest.files[0].source, "archive:valid");
    assert_eq!(
        manifest.skipped_sources,
        vec![
            "archive:bad_ext".to_string(),
            "archive:missing".to_string(),
            "media:uncached-media".to_string()
        ]
    );

    let selected = Selected {
        token: token().unwrap(),
        path: package.clone(),
        content: loaded_content,
        manifest: manifest.clone(),
        restored: None,
    };
    let restore_target = root.join("restored");
    let restored: Value =
        serde_json::from_str(&extract(&selected, &restore_target).unwrap()).unwrap();
    assert_eq!(
        fs::read(
            restored["data"]["archive"][0]["file"]["path"]
                .as_str()
                .unwrap()
        )
        .unwrap(),
        b"%PDF-auto-valid"
    );

    // validate_archive must reject overlapping or duplicate skipped_sources
    let mut overlapping = manifest;
    overlapping.skipped_sources.push("archive:valid".into());
    assert!(validate_archive(
        &content,
        &overlapping,
        &["records.json".into(), "manifest.json".into(), "files/0".into()]
    )
    .is_err());

    // Secret-scan invariant: tolerant mode MUST STILL FAIL if a readable attachment or media holds credentials
    let secret = ["AI", "za", &"x".repeat(35)].concat();
    let secret_txt = root.join("notes.txt");
    fs::write(&secret_txt, secret.as_bytes()).unwrap();
    let secret_archive_json = serde_json::json!({
        "formatVersion": 2,
        "data": {
            "notes": [],
            "archive": [
                { "id": "sec", "file": { "path": secret_txt.to_string_lossy(), "fileName": "notes.txt" } }
            ]
        }
    })
    .to_string();
    let secret_pkg = root.join("secret.zip");
    assert!(write_zip_with_mode(&secret_archive_json, &secret_pkg, true, |_| Err(error())).is_err());
    assert!(!secret_pkg.exists());

    let secret_media = crate::phone_media::Media {
        id: "m-sec".into(),
        name: "note.txt".into(),
        mime: "text/plain".into(),
        size: secret.len(),
        base64: STANDARD.encode(secret),
    };
    let secret_media_json = serde_json::json!({
        "formatVersion": 2,
        "data": { "notes": [{ "attachments": [{ "id": "m-sec" }] }], "archive": [] }
    })
    .to_string();
    assert!(write_zip_with_mode(&secret_media_json, &secret_pkg, true, |_| Ok(secret_media.clone())).is_err());
    assert!(!secret_pkg.exists());
}
