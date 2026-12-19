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
/// ⚠ `skipped_*` counts files that could not be safely parsed (for example,
/// a malformed/empty `ttcf` collection or an `OTTO` file missing its `CFF `
/// table). Valid standalone `OTTO` (OpenType CFF) and `ttcf` collections (such
/// as system CJK fonts) are now accepted because `src/output/font.ts` and
/// `src/output/pdf.ts` embed CFF outlines via `/FontFile3` (`CIDFontType0C`).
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

/// Locate the sfnt header offset for TrueType (`00 01 00 00` / `true`),
/// OpenType CFF (`OTTO`), or collection face 0 (`ttcf`).
///
/// Returns `(sfnt_offset, is_collection, is_otto)`.
/// Table offsets inside a `ttcf` directory are file-absolute (from byte 0).
fn sfnt_header_offset(bytes: &[u8]) -> Result<(usize, bool, bool), &'static str> {
    match bytes.get(0..4) {
        Some(b"ttcf") => {
            let num_fonts = be32(bytes, 8).ok_or("collection")?;
            if num_fonts == 0 {
                return Err("collection");
            }
            let face0_off = be32(bytes, 12).ok_or("collection")? as usize;
            let face0_end = face0_off.checked_add(12).ok_or("collection")?;
            if face0_end > bytes.len() {
                return Err("collection");
            }
            match bytes.get(face0_off..face0_off + 4) {
                Some(&[0x00, 0x01, 0x00, 0x00]) | Some(b"true") => Ok((face0_off, true, false)),
                Some(b"OTTO") => Ok((face0_off, true, true)),
                _ => Err("collection"),
            }
        }
        Some(b"OTTO") => Ok((0, false, true)),
        Some(&[0x00, 0x01, 0x00, 0x00]) | Some(b"true") => Ok((0, false, false)),
        _ => Err("unreadable"),
    }
}

/// Parse `name` and optional `head` tables to extract family name and style bits.
fn parse_name_and_head(head_table: Option<&[u8]>, name_table: &[u8]) -> Result<FontHead, &'static str> {
    // `head.macStyle` — bit 0 bold, bit 1 italic. The `name` table's subfamily
    // string says the same thing in words, but not in a fixed vocabulary.
    let (mut bold, mut italic) = (false, false);
    if let Some(h) = head_table {
        if let Some(mac) = be16(h, 44) {
            bold = mac & 1 != 0;
            italic = mac & 2 != 0;
        }
    }

    // name table: count, stringOffset, then 12-byte records.
    let count = be16(name_table, 2).ok_or("unreadable")? as usize;
    let storage = be16(name_table, 4).ok_or("unreadable")? as usize;
    let mut best: Option<String> = None;
    for i in 0..count {
        let rec = 6usize
            .checked_add(i.checked_mul(12).ok_or("unreadable")?)
            .ok_or("unreadable")?;
        let platform = be16(name_table, rec).ok_or("unreadable")?;
        let name_id = be16(name_table, rec.checked_add(6).ok_or("unreadable")?).ok_or("unreadable")?;
        // ⚠ 16 is the TYPOGRAPHIC family and 1 the legacy one. 16 is preferred
        // where present: for a family with more than four styles, id 1 splits it
        // ("Roboto Condensed Light" as its own family) and id 16 does not.
        if name_id != 1 && name_id != 16 {
            continue;
        }
        let len = be16(name_table, rec.checked_add(8).ok_or("unreadable")?).ok_or("unreadable")? as usize;
        let str_off = storage
            .checked_add(be16(name_table, rec.checked_add(10).ok_or("unreadable")?).ok_or("unreadable")? as usize)
            .ok_or("unreadable")?;
        let str_end = str_off.checked_add(len).ok_or("unreadable")?;
        let raw = name_table.get(str_off..str_end).ok_or("unreadable")?;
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

/// Read the family name and style bits from a TrueType font, standalone `OTTO`
/// OpenType CFF font (with a `CFF ` table), or face 0 of a `ttcf` collection.
fn read_head(bytes: &[u8]) -> Result<FontHead, &'static str> {
    let (sfnt_off, is_collection, is_otto) = sfnt_header_offset(bytes)?;
    let err_kind = if is_collection {
        "collection"
    } else if is_otto {
        "cff"
    } else {
        "unreadable"
    };
    let num_tables = be16(bytes, sfnt_off.checked_add(4).ok_or(err_kind)?).ok_or(err_kind)? as usize;
    let mut name_range: Option<(usize, usize)> = None;
    let mut head_range: Option<(usize, usize)> = None;
    let mut has_cff = false;
    for i in 0..num_tables {
        let off_in_dir = 12usize
            .checked_add(i.checked_mul(16).ok_or(err_kind)?)
            .ok_or(err_kind)?;
        let rec = sfnt_off.checked_add(off_in_dir).ok_or(err_kind)?;
        let tag = bytes.get(rec..rec.checked_add(4).ok_or(err_kind)?).ok_or(err_kind)?;
        let off = be32(bytes, rec.checked_add(8).ok_or(err_kind)?).ok_or(err_kind)? as usize;
        let len = be32(bytes, rec.checked_add(12).ok_or(err_kind)?).ok_or(err_kind)? as usize;
        if tag == b"name" {
            name_range = Some((off, len));
        } else if tag == b"head" {
            head_range = Some((off, len));
        } else if tag == b"CFF " {
            has_cff = true;
        }
    }
    if is_otto && !has_cff {
        return Err(err_kind);
    }
    let (name_off, name_len) = name_range.ok_or("unreadable")?;
    let name_end = name_off.checked_add(name_len).ok_or("unreadable")?;
    let name_table = bytes.get(name_off..name_end).ok_or("unreadable")?;
    let head_table = head_range.and_then(|(off, len)| {
        let end = off.checked_add(len)?;
        bytes.get(off..end)
    });
    parse_name_and_head(head_table, name_table)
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

fn read_range(f: &mut std::fs::File, off: usize, len: usize) -> std::io::Result<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    f.seek(SeekFrom::Start(off as u64))?;
    let mut buf = vec![0u8; len];
    f.read_exact(&mut buf)?;
    Ok(buf)
}

/// Seek directly to the `head` and `name` tables of a font file.
///
/// ⚠ Seeking instead of reading a prefix up to `max(off + len)` matters for
/// large CJK `.ttc` collections (19–35 MB) where `name` often sits well past
/// 8 MB. Reading only the 4 KB directory plus the two target tables keeps font
/// discovery fast and bounded regardless of glyph table size.
fn read_font_file(path: &Path) -> Result<FontHead, &'static str> {
    use std::io::Read;
    let mut f = std::fs::File::open(path).map_err(|_| "unreadable")?;
    let mut dir = vec![0u8; 4096];
    let n = f.read(&mut dir).map_err(|_| "unreadable")?;
    dir.truncate(n);

    let (sfnt_off, is_collection, is_otto) = sfnt_header_offset(&dir)?;
    let err_kind = if is_collection {
        "collection"
    } else if is_otto {
        "cff"
    } else {
        "unreadable"
    };
    let num_tables = be16(&dir, sfnt_off.checked_add(4).ok_or(err_kind)?).ok_or(err_kind)? as usize;
    let mut name_range: Option<(usize, usize)> = None;
    let mut head_range: Option<(usize, usize)> = None;
    let mut has_cff = false;
    for i in 0..num_tables {
        let off_in_dir = 12usize
            .checked_add(i.checked_mul(16).ok_or(err_kind)?)
            .ok_or(err_kind)?;
        let rec = sfnt_off.checked_add(off_in_dir).ok_or(err_kind)?;
        let tag = dir.get(rec..rec.checked_add(4).ok_or(err_kind)?).ok_or(err_kind)?;
        if tag == b"CFF " {
            has_cff = true;
        } else if tag == b"name" {
            let off = be32(&dir, rec.checked_add(8).ok_or(err_kind)?).ok_or(err_kind)? as usize;
            let len = be32(&dir, rec.checked_add(12).ok_or(err_kind)?).ok_or(err_kind)? as usize;
            name_range = Some((off, len));
        } else if tag == b"head" {
            let off = be32(&dir, rec.checked_add(8).ok_or(err_kind)?).ok_or(err_kind)? as usize;
            let len = be32(&dir, rec.checked_add(12).ok_or(err_kind)?).ok_or(err_kind)? as usize;
            head_range = Some((off, len));
        }
    }
    if is_otto && !has_cff {
        return Err(err_kind);
    }
    let (name_off, name_len) = name_range.ok_or("unreadable")?;
    // ⚠ Sanity ceiling on the `name` table itself (2 MB is huge for strings).
    if name_len > 2 * 1024 * 1024 {
        return Err("unreadable");
    }
    let name_table = read_range(&mut f, name_off, name_len).map_err(|_| "unreadable")?;
    let head_table = head_range.and_then(|(off, len)| {
        let read_len = len.min(64);
        read_range(&mut f, off, read_len).ok()
    });
    parse_name_and_head(head_table.as_deref(), &name_table)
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

    /// Build a minimal single-font sfnt with `head`, `name`, and optional `CFF ` table.
    fn tiny_with_cff(family: &str, mac_style: u16, magic: [u8; 4], include_cff: bool, base_offset: usize) -> Vec<u8> {
        let name_str = family.encode_utf16().flat_map(|u| u.to_be_bytes()).collect::<Vec<u8>>();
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
        let cff: Vec<u8> = if include_cff { vec![1, 0, 4, 1] } else { Vec::new() };

        let num_tables: u16 = if include_cff { 3 } else { 2 };
        let dir_len = 12 + (num_tables as usize) * 16;
        let head_off = base_offset + dir_len;
        let name_off = head_off + head.len();
        let cff_off = name_off + name.len();

        let mut out = Vec::new();
        out.extend_from_slice(&magic);
        out.extend_from_slice(&num_tables.to_be_bytes());
        out.extend_from_slice(&[0; 6]);
        let mut entries: Vec<(&[u8; 4], usize, usize)> = vec![
            (b"head", head_off, head.len()),
            (b"name", name_off, name.len()),
        ];
        if include_cff {
            entries.push((b"CFF ", cff_off, cff.len()));
        }
        for (tag, off, len) in entries {
            out.extend_from_slice(tag);
            out.extend_from_slice(&0u32.to_be_bytes());
            out.extend_from_slice(&(off as u32).to_be_bytes());
            out.extend_from_slice(&(len as u32).to_be_bytes());
        }
        out.extend_from_slice(&head);
        out.extend_from_slice(&name);
        if include_cff {
            out.extend_from_slice(&cff);
        }
        out
    }

    /// Valid `OTTO` (with `CFF `) and `ttcf` collections are accepted for desktop
    /// CJK font discovery; invalid `OTTO` (no `CFF `) and malformed `ttcf` headers
    /// remain rejected under their own error names.
    #[test]
    fn refuses_collections_and_cff_by_their_own_names() {
        let mut bad_ttc = tiny("Anything", 0, [0, 1, 0, 0]);
        bad_ttc[0..4].copy_from_slice(b"ttcf");
        assert!(matches!(read_head(&bad_ttc), Err("collection")), "an invalid TTC was not refused as a collection");

        let mut bad_otto = tiny("Anything", 0, [0, 1, 0, 0]);
        bad_otto[0..4].copy_from_slice(b"OTTO");
        assert!(matches!(read_head(&bad_otto), Err("cff")), "an OTTO font without CFF table was not refused as CFF");

        let valid_otto = tiny_with_cff("CJK Sans", 0, *b"OTTO", true, 0);
        let otto_head = read_head(&valid_otto).expect("valid OTTO with CFF table should be accepted");
        assert_eq!(otto_head.family, "CJK Sans");

        let face0_off: usize = 16;
        let face0 = tiny_with_cff("CJK Collection", 1, *b"OTTO", true, face0_off);
        let mut ttc = Vec::new();
        ttc.extend_from_slice(b"ttcf");
        ttc.extend_from_slice(&1u16.to_be_bytes()); // major
        ttc.extend_from_slice(&0u16.to_be_bytes()); // minor
        ttc.extend_from_slice(&1u32.to_be_bytes()); // numFonts
        ttc.extend_from_slice(&(face0_off as u32).to_be_bytes()); // offset[0]
        ttc.extend_from_slice(&face0);
        let ttc_head = read_head(&ttc).expect("valid ttcf wrapping OTTO+CFF face 0 should be accepted");
        assert_eq!(ttc_head.family, "CJK Collection");
        assert!(ttc_head.bold && !ttc_head.italic);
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
