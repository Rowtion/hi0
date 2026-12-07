use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Component, Path, PathBuf};

/// 24-byte SFX trailer appended after `[stub.exe][payload.zip]`:
///   - bytes 0..8  : payload_offset (u64 little-endian, also equals stub_len)
///   - bytes 8..16 : payload_len    (u64 little-endian)
///   - bytes 16..24: magic b"HI0SFX01"
pub const SFX_MAGIC: &[u8; 8] = b"HI0SFX01";
pub const SFX_TRAILER_LEN: u64 = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PayloadMeta {
    pub offset: u64,
    pub len: u64,
}

/// Maximum trailing bytes scanned backwards to locate `HI0SFX01` even after an
/// Authenticode / SignPath PKCS#7 certificate table (typically 8-16 KB) is appended to the PE file.
pub const SFX_TAIL_SCAN_LIMIT: u64 = 65_536;

pub fn read_payload_meta(exe_path: &Path) -> io::Result<PayloadMeta> {
    let mut file = File::open(exe_path)?;
    let total_len = file.metadata()?.len();
    if total_len < SFX_TRAILER_LEN {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Installer binary is too small to contain payload trailer",
        ));
    }
    let scan_len = total_len.min(SFX_TAIL_SCAN_LIMIT);
    let scan_start = total_len - scan_len;
    file.seek(SeekFrom::Start(scan_start))?;
    let mut tail = vec![0u8; scan_len as usize];
    file.read_exact(&mut tail)?;

    // Scan backwards so the rightmost valid HI0SFX01 trailer wins even when
    // Authenticode signing appends a certificate table after the trailer.
    let mut idx = tail.len().saturating_sub(SFX_MAGIC.len());
    loop {
        if &tail[idx..idx + SFX_MAGIC.len()] == SFX_MAGIC && idx >= 16 {
            let trailer_start = idx - 16;
            let trailer_file_pos = scan_start + trailer_start as u64;
            let offset = u64::from_le_bytes(tail[trailer_start..trailer_start + 8].try_into().unwrap());
            let len = u64::from_le_bytes(tail[trailer_start + 8..trailer_start + 16].try_into().unwrap());
            if offset > 0
                && len > 0
                && offset.checked_add(len).map_or(false, |end| end == trailer_file_pos)
            {
                return Ok(PayloadMeta { offset, len });
            }
        }
        if idx == 0 {
            break;
        }
        idx -= 1;
    }

    Err(io::Error::new(
        io::ErrorKind::InvalidData,
        "No embedded Hi0 installer payload found",
    ))
}

struct SectionReader {
    file: File,
    start: u64,
    len: u64,
    pos: u64,
}

impl SectionReader {
    fn new(mut file: File, start: u64, len: u64) -> io::Result<Self> {
        file.seek(SeekFrom::Start(start))?;
        Ok(Self {
            file,
            start,
            len,
            pos: 0,
        })
    }
}

impl Read for SectionReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if self.pos >= self.len {
            return Ok(0);
        }
        let remaining = (self.len - self.pos) as usize;
        let to_read = buf.len().min(remaining);
        let n = self.file.read(&mut buf[..to_read])?;
        self.pos += n as u64;
        Ok(n)
    }
}

impl Seek for SectionReader {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let next: i128 = match style {
            SeekFrom::Start(v) => v as i128,
            SeekFrom::End(delta) => (self.len as i128) + (delta as i128),
            SeekFrom::Current(delta) => (self.pos as i128) + (delta as i128),
        };
        if next < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Cannot seek before start of embedded payload",
            ));
        }
        let clamped = (next as u64).min(self.len);
        self.file.seek(SeekFrom::Start(self.start + clamped))?;
        self.pos = clamped;
        Ok(self.pos)
    }
}

/// Sanitize a ZIP entry path to prevent Zip-Slip traversal (`..` / drive prefixes).
pub fn safe_join_entry(dest_dir: &Path, raw_name: &str) -> Option<PathBuf> {
    let normalized = raw_name.replace('\\', "/");
    let trimmed = normalized.trim_start_matches("./").trim_start_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let mut out = dest_dir.to_path_buf();
    for comp in Path::new(trimmed).components() {
        match comp {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(out)
}

/// Extract embedded ZIP payload from `exe_path` into `dest_dir`, emitting progress in `start_pct..=end_pct`.
pub fn extract_payload<F>(
    exe_path: &Path,
    meta: PayloadMeta,
    dest_dir: &Path,
    start_pct: u8,
    end_pct: u8,
    mut on_percent: F,
) -> io::Result<()>
where
    F: FnMut(u8),
{
    fs::create_dir_all(dest_dir)?;
    let file = File::open(exe_path)?;
    let reader = SectionReader::new(file, meta.offset, meta.len)?;
    let mut archive = zip::ZipArchive::new(reader)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, format!("Invalid ZIP payload: {e}")))?;

    let total = archive.len().max(1);
    let span = end_pct.saturating_sub(start_pct) as usize;
    let mut last_pct = start_pct;
    on_percent(start_pct);

    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, format!("ZIP entry error: {e}")))?;
        let name = entry.name().to_string();
        let Some(target) = safe_join_entry(dest_dir, &name) else {
            continue;
        };
        if entry.is_dir() || name.ends_with('/') || name.ends_with('\\') {
            fs::create_dir_all(&target)?;
        } else {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }
            let mut out = File::create(&target)?;
            io::copy(&mut entry, &mut out)?;
        }

        let pct = start_pct + (((i + 1) * span) / total) as u8;
        if pct != last_pct {
            last_pct = pct;
            on_percent(pct);
        }
    }
    on_percent(end_pct);
    Ok(())
}

/// Copy ONLY the stub installer binary `[0 .. stub_len]` (without the embedded payload)
/// to `dest_uninstaller` so `Uninstall.exe` stays tiny (~2.5 MB).
pub fn copy_stub_uninstaller(
    exe_path: &Path,
    dest_uninstaller: &Path,
    stub_len: u64,
) -> io::Result<()> {
    if let Some(parent) = dest_uninstaller.parent() {
        fs::create_dir_all(parent)?;
    }
    let src = File::open(exe_path)?;
    let mut limited = src.take(stub_len);
    let mut dst = File::create(dest_uninstaller)?;
    io::copy(&mut limited, &mut dst)?;
    dst.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;

    #[test]
    fn rejects_zip_slip_paths() {
        let base = Path::new("/tmp/hi0-test");
        assert!(safe_join_entry(base, "../evil.exe").is_none());
        assert!(safe_join_entry(base, "runtime/../../evil.exe").is_none());
        assert_eq!(
            safe_join_entry(base, "./runtime/node.exe"),
            Some(base.join("runtime").join("node.exe"))
        );
    }

    #[test]
    fn round_trips_sfx_payload_and_stub_copy() {
        let dir = std::env::temp_dir().join(format!("hi0-sfx-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let fake_stub = b"MZ_FAKE_STUB_BINARY_CONTENT_1234567890";
        let zip_buf = {
            let mut cursor = io::Cursor::new(Vec::<u8>::new());
            {
                let mut zw = zip::ZipWriter::new(&mut cursor);
                let opts = SimpleFileOptions::default();
                zw.start_file("./Hi0.exe", opts).unwrap();
                zw.write_all(b"HI0_EXE_DATA").unwrap();
                zw.start_file("./runtime/app.txt", opts).unwrap();
                zw.write_all(b"HELLO_HI0").unwrap();
                zw.finish().unwrap();
            }
            cursor.into_inner()
        };

        let sfx_path = dir.join("Hi0Setup.exe");
        {
            let mut f = File::create(&sfx_path).unwrap();
            f.write_all(fake_stub).unwrap();
            f.write_all(&zip_buf).unwrap();
            f.write_all(&(fake_stub.len() as u64).to_le_bytes()).unwrap();
            f.write_all(&(zip_buf.len() as u64).to_le_bytes()).unwrap();
            f.write_all(SFX_MAGIC).unwrap();
        }

        let meta = read_payload_meta(&sfx_path).unwrap();
        assert_eq!(meta.offset, fake_stub.len() as u64);
        assert_eq!(meta.len, zip_buf.len() as u64);

        // Appending a simulated 12 KB Authenticode / SignPath signature block after HI0SFX01
        // must still locate and extract the exact embedded ZIP payload cleanly.
        let signed_sfx_path = dir.join("Hi0Setup-signed.exe");
        fs::copy(&sfx_path, &signed_sfx_path).unwrap();
        {
            let mut f = fs::OpenOptions::new().append(true).open(&signed_sfx_path).unwrap();
            f.write_all(&vec![0x30u8; 12_288]).unwrap();
        }
        let signed_meta = read_payload_meta(&signed_sfx_path).unwrap();
        assert_eq!(signed_meta, meta);

        let extract_dir = dir.join("installed");
        let mut seen = Vec::new();
        extract_payload(&sfx_path, meta, &extract_dir, 10, 60, |p| seen.push(p)).unwrap();
        assert_eq!(fs::read(extract_dir.join("Hi0.exe")).unwrap(), b"HI0_EXE_DATA");
        assert_eq!(
            fs::read(extract_dir.join("runtime").join("app.txt")).unwrap(),
            b"HELLO_HI0"
        );
        assert_eq!(*seen.last().unwrap(), 60);

        let uninst = extract_dir.join("Uninstall.exe");
        copy_stub_uninstaller(&sfx_path, &uninst, meta.offset).unwrap();
        assert_eq!(fs::read(&uninst).unwrap(), fake_stub);

        let _ = fs::remove_dir_all(&dir);
    }
}
