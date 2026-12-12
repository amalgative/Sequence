// §12.7's typeface, from the fonts the machine already has.
//
// ⚠⚠ WHY THIS AND NOT A BUNDLED FACE. `spec.md` §12.7 lets a template name a
// font family, and a brand typeface is one the user has already installed in
// order to use it. Shipping faces instead does not scale: Noto Sans CJK alone is
// ~19 MB PER WEIGHT against `bundle-audit`'s 25 MB ceiling on a `dist/` that
// currently holds 2.8 MB. And storing font bytes as workspace data would walk
// into `plan.md` A8/D13 — `src/output/image.ts` records that ruling, and
// MAX_IMAGE_BYTES (512 KB) is the same boundary made checkable. Reading the OS's
// own files means Sequence stores no font bytes at all.
//
// ⚠ NO NEW CRATE. `fontconfig` and `font-kit` would each pull a dependency tree
// into a binary whose attribution list just went from 16 entries to 465, and all
// that is needed is one table out of a header. The `name` table is ~40 lines.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// One installed family and the files for the styles this pipeline can embed.
#[derive(serde::Serialize, Default, Clone)]
pub struct SystemFont {
    pub family: String,
    pub regular: Option<String>,
    pub bold: Option<String>,
    pub italic: Option<String>,
    pub bold_italic: Option<String>,
}

/// What an enumeration found, INCLUDING what it refused.
///
/// ⚠⚠ `skipped` is not diagnostics — it is the honest half of the answer. Every
/// CJK font on a typical Linux box is a `ttcf` collection of `OTTO` (CFF)
/// fonts, and this pipeline reads neither: `src/output/font.ts` parses TrueType
/// `glyf`, and `src/output/pdf.ts` writes `/FontFile2` with `CIDFontType2`,
/// which CFF cannot use. Reporting a count of what was passed over is what stops
/// "my font is not in the list" reading as a bug in the scan.
#[derive(serde::Serialize, Default)]
pub struct FontScan {
    pub families: Vec<SystemFont>,
    pub skipped_collections: usize,
    pub skipped_cff: usize,
    pub unreadable: usize,
    pub roots: Vec<String>,
}

fn font_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = Vec::new();
    #[cfg(target_os = "linux")]
    {
        roots.push(PathBuf::from("/usr/share/fonts"));
        roots.push(PathBuf::from("/usr/local/share/fonts"));
        if let Some(home) = dirs_home() {
            roots.push(home.join(".local/share/fonts"));
            roots.push(home.join(".fonts"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        roots.push(PathBuf::from("/System/Library/Fonts"));
        roots.push(PathBuf::from("/Library/Fonts"));
        if let Some(home) = dirs_home() {
            roots.push(home.join("Library/Fonts"));
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Ok(win) = std::env::var("WINDIR") {
            roots.push(PathBuf::from(win).join("Fonts"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            roots.push(PathBuf::from(local).join("Microsoft/Windows/Fonts"));
        }
    }
    roots.retain(|r| r.is_dir());
    roots
}

fn dirs_home() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

fn be16(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(at)?, *b.get(at + 1)?]))
}
fn be32(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes([
        *b.get(at)?,
        *b.get(at + 1)?,
        *b.get(at + 2)?,
        *b.get(at + 3)?,
    ]))
}

/// What the `head`/`name` tables say about one font file.
struct FontHead {
    family: String,
    bold: bool,
    italic: bool,
}

/// Read the family name and style bits, or `None` when this file is not a
/// single TrueType font this pipeline can embed.
///
/// ⚠ The refusals are deliberate and each has a reason:
/// - `ttcf` — a collection holds several fonts and the reader below addresses
///   one sfnt. Picking "the first" would name a family and hand back a file the
///   TypeScript parser then reads differently.
/// - `OTTO` — CFF outlines. `pdf.ts` embeds `/FontFile2`; CFF needs
///   `/FontFile3` and `CIDFontType0`, which is a different emitter.
fn read_head(bytes: &[u8]) -> Result<FontHead, &'static str> {
    match bytes.get(0..4) {
        Some(b"ttcf") => return Err("collection"),
        Some(b"OTTO") => return Err("cff"),
        Some(&[0x00, 0x01, 0x00, 0x00]) | Some(b"true") => {}
        _ => return Err("unreadable"),
    }
    let num_tables = be16(bytes, 4).ok_or("unreadable")? as usize;
    let mut name_at = None;
    let mut head_at = None;
    for i in 0..num_tables {
        let rec = 12 + i * 16;
        let tag = bytes.get(rec..rec + 4).ok_or("unreadable")?;
        let off = be32(bytes, rec + 8).ok_or("unreadable")? as usize;
        if tag == b"name" {
            name_at = Some(off);
        } else if tag == b"head" {
            head_at = Some(off);
        }
    }
    let name_at = name_at.ok_or("unreadable")?;

    // `head.macStyle` — bit 0 bold, bit 1 italic. The `name` table's subfamily
    // string says the same thing in words, but not in a fixed vocabulary.
    let (mut bold, mut italic) = (false, false);
    if let Some(h) = head_at {
        if let Some(mac) = be16(bytes, h + 44) {
            bold = mac & 1 != 0;
            italic = mac & 2 != 0;
        }
    }

    // name table: count, stringOffset, then 12-byte records.
    let count = be16(bytes, name_at + 2).ok_or("unreadable")? as usize;
    let storage = name_at + be16(bytes, name_at + 4).ok_or("unreadable")? as usize;
    let mut best: Option<String> = None;
    for i in 0..count {
        let rec = name_at + 6 + i * 12;
        let platform = be16(bytes, rec).ok_or("unreadable")?;
        let name_id = be16(bytes, rec + 6).ok_or("unreadable")?;
        // ⚠ 16 is the TYPOGRAPHIC family and 1 the legacy one. 16 is preferred
        // where present: for a family with more than four styles, id 1 splits it
        // ("Roboto Condensed Light" as its own family) and id 16 does not.
        if name_id != 1 && name_id != 16 {
            continue;
        }
        let len = be16(bytes, rec + 8).ok_or("unreadable")? as usize;
        let off = storage + be16(bytes, rec + 10).ok_or("unreadable")? as usize;
        let raw = bytes.get(off..off + len).ok_or("unreadable")?;
        // Platform 3 (Windows) and 0 (Unicode) are UTF-16BE; platform 1 (Mac) is
        // a byte encoding that is ASCII for every name worth reading here.
        let text = if platform == 1 {
            raw.iter().map(|&c| c as char).collect::<String>()
        } else {
            let units: Vec<u16> = raw.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
            String::from_utf16_lossy(&units)
        };
        let text = text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        if name_id == 16 {
            best = Some(text);
            break;
        }
        if best.is_none() {
            best = Some(text);
        }
    }
    let family = best.ok_or("unreadable")?;
    Ok(FontHead { family, bold, italic })
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>, depth: usize) {
    if depth > 6 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for e in entries.flatten() {
        let p = e.path();
        if p.is_dir() {
            walk(&p, out, depth + 1);
        } else if let Some(ext) = p.extension().and_then(|s| s.to_str()) {
            let ext = ext.to_ascii_lowercase();
            // ⚠ `.ttc`/`.otf` are collected too, so they can be COUNTED as
            // skipped rather than silently never seen.
            if matches!(ext.as_str(), "ttf" | "ttc" | "otf") {
                out.push(p);
            }
        }
    }
}

/// A family the OS keeps for itself: a name starting with `.`.
///
/// ⚠ macOS ships these in `/System/Library/Fonts` (`.SF NS`, `.New York`,
/// `.Keyboard`, the `.SF <script>` set) — 16 of the 175 families this scan found on
/// the Mac, measured 2026-09-30. Font Book and every font menu hide them, and the
/// webview refuses the name in CSS, so a template naming one would preview in a
/// fallback font. Reading the directories ourselves means the filter is ours too.
/// (Same rule as Redline's `src-tauri/src/fonts.rs`, owner report 2026-09-30.)
fn is_private_family(family: &str) -> bool {
    family.starts_with('.')
}

/// Every installed family this pipeline can actually embed.
#[tauri::command]
pub fn fonts_list() -> Result<FontScan, String> {
    let roots = font_roots();
    let mut files = Vec::new();
    for r in &roots {
        walk(r, &mut files, 0);
    }

    let mut scan = FontScan {
        roots: roots.iter().map(|r| r.display().to_string()).collect(),
        ..Default::default()
    };
    let mut by_family: BTreeMap<String, SystemFont> = BTreeMap::new();

    for path in files {
        match read_font_file(&path) {
            Err("collection") => scan.skipped_collections += 1,
            Err("cff") => scan.skipped_cff += 1,
            Err(_) => scan.unreadable += 1,
            Ok(head) if is_private_family(&head.family) => {}
            Ok(head) => {
                let entry = by_family.entry(head.family.clone()).or_insert_with(|| SystemFont {
                    family: head.family.clone(),
                    ..Default::default()
                });
                let slot = match (head.bold, head.italic) {
                    (false, false) => &mut entry.regular,
                    (true, false) => &mut entry.bold,
                    (false, true) => &mut entry.italic,
                    (true, true) => &mut entry.bold_italic,
                };
                // ⚠ First file wins. A machine may carry the same face twice
                // (system and user), and letting the later one win would make
                // directory order decide which file a family means.
                if slot.is_none() {
                    *slot = Some(path.display().to_string());
                }
            }
        }
    }

    // ⚠ A family with no REGULAR is dropped. `pdf.ts`'s fallback chain ends at
    // regular, so a family offering only a bold would resolve and then fail to
    // set most of the text on the page.
    scan.families = by_family.into_values().filter(|f| f.regular.is_some()).collect();
    Ok(scan)
}

fn read_prefix(path: &Path, max: usize) -> std::io::Result<Vec<u8>> {
    use std::io::Read;
    let mut f = std::fs::File::open(path)?;
    let mut buf = vec![0u8; max];
    let n = f.read(&mut buf)?;
    buf.truncate(n);
    Ok(buf)
}

/// Read exactly as much of a font as its `name` and `head` tables occupy.
///
/// ⚠⚠ **A fixed prefix is NOT enough, and a probe against this machine is what
/// showed it.** Reading the first 64 KB reported 307 files unreadable and left
/// Liberation Sans — installed, 410 KB — out of the list entirely: a table
/// directory points anywhere in the file, and `name` normally sits AFTER `glyf`,
/// which is most of the font. The directory is in the first few kilobytes; where
/// it points is not.
///
/// ⚠ So the directory is read first and then exactly as far as the two tables
/// reach — not the whole file, which across a font directory is hundreds of
/// megabytes of I/O to answer a question about names.
fn read_font_file(path: &Path) -> Result<FontHead, &'static str> {
    let head = read_prefix(path, 4096).map_err(|_| "unreadable")?;
    match head.get(0..4) {
        Some(b"ttcf") => return Err("collection"),
        Some(b"OTTO") => return Err("cff"),
        Some(&[0x00, 0x01, 0x00, 0x00]) | Some(b"true") => {}
        _ => return Err("unreadable"),
    }
    let num_tables = be16(&head, 4).ok_or("unreadable")? as usize;
    let mut needed = 12 + num_tables * 16;
    for i in 0..num_tables {
        let rec = 12 + i * 16;
        let tag = head.get(rec..rec + 4).ok_or("unreadable")?;
        if tag == b"name" || tag == b"head" {
            let off = be32(&head, rec + 8).ok_or("unreadable")? as usize;
            let len = be32(&head, rec + 12).ok_or("unreadable")? as usize;
            needed = needed.max(off.saturating_add(len));
        }
    }
    // ⚠ A sanity ceiling. A corrupt directory can claim a gigabyte, and this
    // runs over every file the machine has.
    if needed > 8 * 1024 * 1024 {
        return Err("unreadable");
    }
    let bytes = read_prefix(path, needed).map_err(|_| "unreadable")?;
    read_head(&bytes)
}

/// The bytes of one font file, base64-encoded.
///
/// ⚠ Base64 to match `write_file_bytes`, which already crosses this boundary
/// that way — the webview's IPC is JSON, so bytes travel as text either way and
/// a second convention would be a second thing to get wrong.
///
/// ⚠⚠ Restricted to files under a known font root and to the extensions above.
/// This command takes a PATH from the webview, and without the check it is a
/// "read any file on the disk and hand it back" primitive dressed as a font
/// loader.
#[tauri::command]
pub fn font_read(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let canonical = p.canonicalize().map_err(|e| e.to_string())?;
    let allowed = font_roots()
        .iter()
        .filter_map(|r| r.canonicalize().ok())
        .any(|root| canonical.starts_with(&root));
    if !allowed {
        return Err(format!("not under a font directory: {path}"));
    }
    match canonical.extension().and_then(|s| s.to_str()).map(|s| s.to_ascii_lowercase()) {
        Some(ext) if matches!(ext.as_str(), "ttf" | "ttc" | "otf") => {}
        _ => return Err(format!("not a font file: {path}")),
    }
    let bytes = std::fs::read(&canonical).map_err(|e| e.to_string())?;
    Ok(base64_encode(&bytes))
}

/// ⚠ Hand-written, like `write_file_bytes`'s decoder — no crate for 20 lines.
fn base64_encode(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if chunk.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minimal single-font TrueType header carrying `name` and `head`.
    fn tiny(family: &str, mac_style: u16, magic: [u8; 4]) -> Vec<u8> {
        let name_str = family.encode_utf16().flat_map(|u| u.to_be_bytes()).collect::<Vec<u8>>();
        // name table: header(6) + one record(12) + storage
        let mut name = Vec::new();
        name.extend_from_slice(&0u16.to_be_bytes()); // format
        name.extend_from_slice(&1u16.to_be_bytes()); // count
        name.extend_from_slice(&18u16.to_be_bytes()); // stringOffset
        name.extend_from_slice(&3u16.to_be_bytes()); // platform 3
        name.extend_from_slice(&1u16.to_be_bytes()); // encoding
        name.extend_from_slice(&0x0409u16.to_be_bytes()); // language
        name.extend_from_slice(&1u16.to_be_bytes()); // nameID 1
        name.extend_from_slice(&(name_str.len() as u16).to_be_bytes());
        name.extend_from_slice(&0u16.to_be_bytes()); // offset
        name.extend_from_slice(&name_str);

        let mut head = vec![0u8; 54];
        head[44..46].copy_from_slice(&mac_style.to_be_bytes());

        let mut out = Vec::new();
        out.extend_from_slice(&magic);
        out.extend_from_slice(&2u16.to_be_bytes()); // numTables
        out.extend_from_slice(&[0; 6]);
        let dir_len = 12 + 2 * 16;
        let head_off = dir_len;
        let name_off = head_off + head.len();
        for (tag, off, len) in [(b"head", head_off, head.len()), (b"name", name_off, name.len())] {
            out.extend_from_slice(tag);
            out.extend_from_slice(&0u32.to_be_bytes());
            out.extend_from_slice(&(off as u32).to_be_bytes());
            out.extend_from_slice(&(len as u32).to_be_bytes());
        }
        out.extend_from_slice(&head);
        out.extend_from_slice(&name);
        out
    }

    #[test]
    fn reads_a_family_name_and_its_style_bits() {
        let f = read_head(&tiny("Acme Grotesk", 0, [0, 1, 0, 0])).unwrap();
        assert_eq!(f.family, "Acme Grotesk");
        assert!(!f.bold && !f.italic);

        let b = read_head(&tiny("Acme Grotesk", 1, [0, 1, 0, 0])).unwrap();
        assert!(b.bold && !b.italic, "macStyle bit 0 is bold");
        let i = read_head(&tiny("Acme Grotesk", 3, [0, 1, 0, 0])).unwrap();
        assert!(i.bold && i.italic, "bits 0 and 1 together are bold italic");
    }

    /// ⚠⚠ The refusals are the point: every CJK font on a typical Linux box is a
    /// `ttcf` of `OTTO`, and this pipeline reads neither. A scan that accepted
    /// them would name families whose files the TypeScript parser then rejects.
    #[test]
    fn refuses_collections_and_cff_by_their_own_names() {
        let mut ttc = tiny("Anything", 0, [0, 1, 0, 0]);
        ttc[0..4].copy_from_slice(b"ttcf");
        assert!(matches!(read_head(&ttc), Err("collection")), "a TTC was not refused as a collection");

        let mut otto = tiny("Anything", 0, [0, 1, 0, 0]);
        otto[0..4].copy_from_slice(b"OTTO");
        assert!(matches!(read_head(&otto), Err("cff")), "a CFF font was not refused as CFF");
    }

    #[test]
    fn refuses_a_file_that_is_not_a_font_at_all() {
        assert!(read_head(b"not a font").is_err());
        assert!(read_head(&[]).is_err());
    }

    /// ⚠ Without this the command is "read any file and hand it back".
    #[test]
    fn font_read_refuses_a_path_outside_the_font_directories() {
        let err = font_read("/etc/passwd".to_string()).unwrap_err();
        assert!(
            err.contains("not under a font directory") || err.contains("No such file"),
            "an arbitrary path was not refused: {err}"
        );
    }

    /// A PROBE, not a gate — `#[ignore]` because it reads the machine's own font
    /// directories and a build box may have none. Run it deliberately:
    ///
    /// ```sh
    /// cargo test -- --ignored --nocapture fonts_probe
    /// ```
    ///
    /// ⚠ It is here rather than in a scratch file because the thing worth
    /// checking — that real files parse and that the SKIP counts are non-zero on
    /// a normal Linux box — is not something the unit tests above can see.
    #[test]
    #[ignore]
    fn fonts_probe() {
        let scan = fonts_list().expect("the scan itself failed");
        println!("roots: {:?}", scan.roots);
        println!(
            "families={} skipped_collections={} skipped_cff={} unreadable={}",
            scan.families.len(),
            scan.skipped_collections,
            scan.skipped_cff,
            scan.unreadable
        );
        for f in scan.families.iter() {
            println!(
                "  {:<34} regular={} bold={} italic={}",
                f.family,
                f.regular.is_some(),
                f.bold.is_some(),
                f.italic.is_some()
            );
        }
    }

    #[test]
    fn a_dot_family_is_the_os_s_own() {
        assert!(is_private_family(".SF NS"));
        assert!(is_private_family(".New York"));
        assert!(!is_private_family("New York"));
        assert!(!is_private_family("Arial.Narrow"), "only a LEADING dot marks it");
    }

    /// The real scan, on whatever machine runs it. ⚠ On a box with no fonts this
    /// has nothing to check; on a Mac it had 16 to refuse (2026-09-30).
    #[test]
    fn the_scan_does_not_offer_the_os_s_own_families() {
        let scan = fonts_list().expect("the scan itself failed");
        let private: Vec<_> = scan.families.iter().filter(|f| f.family.starts_with('.')).map(|f| f.family.as_str()).collect();
        assert!(private.is_empty(), "the OS's hidden families are listed: {private:?}");
    }

    #[test]
    fn base64_matches_the_known_vectors() {
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }
}
