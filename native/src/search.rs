use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::excel::JsSearchDoc;
use crate::normalize::{normalize_text, normalize_with_origins};

#[napi(object)]
pub struct JsSearchStats {
    pub workbook_count: u32,
    pub doc_count: u32,
}

#[napi(object)]
pub struct JsSearchHit {
    pub workbook_id: String,
    pub sheet_index: u32,
    pub row: u32,
    pub col: u32,
    pub field: String,
    pub before: String,
    pub matched: String,
    pub after: String,
}

#[napi(object)]
pub struct JsSearchResponse {
    pub query: String,
    pub hits: Vec<JsSearchHit>,
    pub total: u32,
    pub truncated: bool,
    pub indexed_docs: u32,
    pub indexed_workbooks: u32,
}

#[derive(Clone)]
struct IndexedDoc {
    sheet_index: u32,
    row: u32,
    col: u32,
    field: &'static str,
    text: String,
    normalized: String,
    normalized_chars: Vec<char>,
}

struct WorkbookIndex {
    docs: Vec<IndexedDoc>,
    unigrams: HashMap<char, Vec<u32>>,
    bigrams: HashMap<u64, Vec<u32>>,
}

impl WorkbookIndex {
    fn new() -> Self {
        Self {
            docs: Vec::new(),
            unigrams: HashMap::new(),
            bigrams: HashMap::new(),
        }
    }

    fn doc_count(&self) -> u32 {
        self.docs.len() as u32
    }
}

fn pair_key(first: char, second: char) -> u64 {
    ((first as u64) << 32) | second as u64
}

fn sort_docs(docs: &mut [IndexedDoc]) {
    docs.sort_by(|a, b| {
        a.sheet_index
            .cmp(&b.sheet_index)
            .then_with(|| a.row.cmp(&b.row))
            .then_with(|| a.col.cmp(&b.col))
            .then_with(|| field_rank(a.field).cmp(&field_rank(b.field)))
    });
}

fn field_rank(field: &str) -> u8 {
    if field == "value" {
        0
    } else {
        1
    }
}

#[napi]
pub struct SearchIndex {
    workbooks: HashMap<String, WorkbookIndex>,
}

#[napi]
impl SearchIndex {
    #[napi(constructor)]
    pub fn new() -> Self {
        Self {
            workbooks: HashMap::new(),
        }
    }

    /// Replaces any existing index for this workbook with freshly parsed docs.
    #[napi]
    pub fn add_workbook(&mut self, workbook_id: String, docs: Vec<JsSearchDoc>) {
        let mut indexed: Vec<IndexedDoc> = Vec::with_capacity(docs.len());
        for doc in docs {
            if doc.text.trim().is_empty() {
                continue;
            }
            let normalized = normalize_text(&doc.text);
            if normalized.is_empty() {
                continue;
            }
            let field = if doc.field == "formula" {
                "formula"
            } else {
                "value"
            };
            let normalized_chars: Vec<char> = normalized.chars().collect();
            indexed.push(IndexedDoc {
                sheet_index: doc.sheet_index,
                row: doc.row,
                col: doc.col,
                field,
                text: doc.text,
                normalized,
                normalized_chars,
            });
        }
        sort_docs(&mut indexed);

        let mut workbook_index = WorkbookIndex::new();
        for (doc_index, doc) in indexed.iter().enumerate() {
            let doc_id = doc_index as u32;
            let mut seen_unigrams: HashSet<char> = HashSet::new();
            for c in doc.normalized_chars.iter().copied() {
                if seen_unigrams.insert(c) {
                    workbook_index
                        .unigrams
                        .entry(c)
                        .or_default()
                        .push(doc_id);
                }
            }
            let mut seen_bigrams: HashSet<u64> = HashSet::new();
            for pair in doc.normalized_chars.windows(2) {
                let key = pair_key(pair[0], pair[1]);
                if seen_bigrams.insert(key) {
                    workbook_index.bigrams.entry(key).or_default().push(doc_id);
                }
            }
        }
        workbook_index.docs = indexed;
        self.workbooks.insert(workbook_id, workbook_index);
    }

    /// Writes one workbook's inverted index so the next open can load it directly.
    #[napi]
    pub fn save_workbook(&self, workbook_id: String, path: String) -> Result<()> {
        let workbook = self
            .workbooks
            .get(&workbook_id)
            .ok_or_else(|| Error::from_reason(format!("Workbook {workbook_id} is not indexed")))?;
        if let Some(parent) = Path::new(&path).parent() {
            fs::create_dir_all(parent).map_err(|error| Error::from_reason(error.to_string()))?;
        }
        let temporary = format!("{path}.{}.tmp", std::process::id());
        {
            let file = File::create(&temporary).map_err(|error| Error::from_reason(error.to_string()))?;
            let mut writer = BufWriter::new(file);
            write_workbook_index(&mut writer, &workbook_id, workbook)
                .map_err(|error| Error::from_reason(error.to_string()))?;
            writer
                .flush()
                .map_err(|error| Error::from_reason(error.to_string()))?;
        }
        fs::rename(&temporary, &path).map_err(|error| {
            let _ = fs::remove_file(&temporary);
            Error::from_reason(error.to_string())
        })?;
        Ok(())
    }

    /// Loads a previously saved workbook index without rebuilding postings.
    #[napi]
    pub fn load_workbook(&mut self, workbook_id: String, path: String) -> Result<()> {
        let file = File::open(&path).map_err(|error| Error::from_reason(error.to_string()))?;
        let mut reader = BufReader::new(file);
        let workbook = read_workbook_index(&mut reader, &workbook_id)
            .map_err(|error| Error::from_reason(error.to_string()))?;
        self.workbooks.insert(workbook_id, workbook);
        Ok(())
    }

    #[napi]
    pub fn remove_workbook(&mut self, workbook_id: String) {
        self.workbooks.remove(&workbook_id);
    }

    #[napi]
    pub fn clear(&mut self) {
        self.workbooks.clear();
    }

    #[napi]
    pub fn stats(&self) -> JsSearchStats {
        let docs: u32 = self.workbooks.values().map(|index| index.doc_count()).sum();
        JsSearchStats {
            workbook_count: self.workbooks.len() as u32,
            doc_count: docs,
        }
    }

    #[napi]
    pub fn search(&self, query: String, max_results: Option<u32>) -> JsSearchResponse {
        let max_results = max_results.unwrap_or(5_000).clamp(1, 20_000) as usize;
        let query_trimmed = query.trim();
        let normalized_query = normalize_text(query_trimmed);
        let query_chars: Vec<char> = normalized_query.chars().collect();
        let mut hits: Vec<JsSearchHit> = Vec::new();
        let mut total: u32 = 0;
        let mut total_docs: u32 = 0;

        if query_chars.is_empty() {
            return JsSearchResponse {
                query: query_trimmed.to_string(),
                hits,
                total: 0,
                truncated: false,
                indexed_docs: self.workbooks.values().map(WorkbookIndex::doc_count).sum(),
                indexed_workbooks: self.workbooks.len() as u32,
            };
        }

        let mut workbook_ids: Vec<&String> = self.workbooks.keys().collect();
        workbook_ids.sort();

        for workbook_id in workbook_ids {
            let workbook = &self.workbooks[workbook_id];
            total_docs += workbook.doc_count();
            let candidate_ids = candidate_docs(workbook, &query_chars);
            let Some(mut candidate_ids) = candidate_ids else {
                continue;
            };
            candidate_ids.sort_unstable();
            for doc_id in candidate_ids {
                let Some(doc) = workbook.docs.get(doc_id as usize) else {
                    continue;
                };
                if !doc.normalized.contains(&normalized_query) {
                    continue;
                }
                total = total.saturating_add(1);
                if hits.len() >= max_results {
                    continue;
                }
                if let Some(snippet) = build_snippet(&doc.text, &query_chars) {
                    hits.push(JsSearchHit {
                        workbook_id: workbook_id.clone(),
                        sheet_index: doc.sheet_index,
                        row: doc.row,
                        col: doc.col,
                        field: doc.field.to_string(),
                        before: snippet.before,
                        matched: snippet.matched,
                        after: snippet.after,
                    });
                }
            }
        }

        JsSearchResponse {
            query: query_trimmed.to_string(),
            hits,
            total,
            truncated: total as usize > max_results,
            indexed_docs: total_docs,
            indexed_workbooks: self.workbooks.len() as u32,
        }
    }
}

/// Returns candidate doc ids from the rarest required token, or None when a
/// required token is absent. Full substring verification happens afterwards.
fn candidate_docs(workbook: &WorkbookIndex, query_chars: &[char]) -> Option<Vec<u32>> {
    if query_chars.len() == 1 {
        return workbook.unigrams.get(&query_chars[0]).cloned();
    }
    let mut postings: Option<&Vec<u32>> = None;
    for pair in query_chars.windows(2) {
        let key = pair_key(pair[0], pair[1]);
        let Some(current) = workbook.bigrams.get(&key) else {
            return None;
        };
        if postings.map_or(true, |best| current.len() < best.len()) {
            postings = Some(current);
        }
    }
    postings.cloned()
}

struct Snippet {
    before: String,
    matched: String,
    after: String,
}

fn tidy_inline(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn build_snippet(raw: &str, query_chars: &[char]) -> Option<Snippet> {
    if query_chars.is_empty() {
        return None;
    }
    let (normalized_here, origins_here) = normalize_with_origins(raw);
    if origins_here.is_empty() {
        return None;
    }
    let found_char = normalized_here.chars().collect::<Vec<_>>();

    let mut start_char = 0usize;
    let needle_len = query_chars.len();
    let mut found = None;
    while start_char + needle_len <= found_char.len() {
        if found_char[start_char..start_char + needle_len] == query_chars[..] {
            found = Some(start_char);
            break;
        }
        start_char += 1;
    }
    let start_char = found?;
    let end_char = start_char + needle_len - 1;
    let (raw_start, _) = *origins_here.get(start_char)?;
    let (_, raw_end) = *origins_here.get(end_char)?;
    if raw_start > raw_end || raw_end > raw.len() {
        return None;
    }

    let before_start = raw[..raw_start]
        .char_indices()
        .rev()
        .nth(47)
        .map(|(index, _)| index)
        .unwrap_or(0);
    let after_end = raw[raw_end..]
        .char_indices()
        .nth(48)
        .map(|(index, _)| raw_end + index)
        .unwrap_or(raw.len());

    let mut before = tidy_inline(&raw[before_start..raw_start]);
    if before_start > 0 {
        before.insert(0, '…');
    }
    let matched = tidy_inline(&raw[raw_start..raw_end]);
    let mut after = tidy_inline(&raw[raw_end..after_end]);
    if after_end < raw.len() {
        after.push('…');
    }

    Some(Snippet {
        before,
        matched,
        after,
    })
}

const INDEX_MAGIC: &[u8; 4] = b"SPKI";
const INDEX_FORMAT_VERSION: u32 = 1;

fn write_u32(writer: &mut impl Write, value: u32) -> std::io::Result<()> {
    writer.write_all(&value.to_le_bytes())
}

fn write_u64(writer: &mut impl Write, value: u64) -> std::io::Result<()> {
    writer.write_all(&value.to_le_bytes())
}

fn write_bytes(writer: &mut impl Write, bytes: &[u8]) -> std::io::Result<()> {
    write_u32(writer, bytes.len() as u32)?;
    writer.write_all(bytes)
}

fn read_u32(reader: &mut impl Read) -> std::io::Result<u32> {
    let mut buf = [0u8; 4];
    reader.read_exact(&mut buf)?;
    Ok(u32::from_le_bytes(buf))
}

fn read_u64(reader: &mut impl Read) -> std::io::Result<u64> {
    let mut buf = [0u8; 8];
    reader.read_exact(&mut buf)?;
    Ok(u64::from_le_bytes(buf))
}

fn read_bytes(reader: &mut impl Read) -> std::io::Result<Vec<u8>> {
    let len = read_u32(reader)? as usize;
    let mut buf = vec![0u8; len];
    reader.read_exact(&mut buf)?;
    Ok(buf)
}

fn read_string(reader: &mut impl Read) -> std::io::Result<String> {
    String::from_utf8(read_bytes(reader)?).map_err(|error| {
        std::io::Error::new(std::io::ErrorKind::InvalidData, error.to_string())
    })
}

fn write_workbook_index(
    writer: &mut impl Write,
    workbook_id: &str,
    workbook: &WorkbookIndex,
) -> std::io::Result<()> {
    writer.write_all(INDEX_MAGIC)?;
    write_u32(writer, INDEX_FORMAT_VERSION)?;
    write_bytes(writer, workbook_id.as_bytes())?;
    write_u32(writer, workbook.docs.len() as u32)?;
    for doc in &workbook.docs {
        write_u32(writer, doc.sheet_index)?;
        write_u32(writer, doc.row)?;
        write_u32(writer, doc.col)?;
        writer.write_all(&[if doc.field == "formula" { 1 } else { 0 }])?;
        write_bytes(writer, doc.text.as_bytes())?;
        write_bytes(writer, doc.normalized.as_bytes())?;
    }
    write_u32(writer, workbook.unigrams.len() as u32)?;
    for (token, postings) in &workbook.unigrams {
        write_u32(writer, *token as u32)?;
        write_u32(writer, postings.len() as u32)?;
        for doc_id in postings {
            write_u32(writer, *doc_id)?;
        }
    }
    write_u32(writer, workbook.bigrams.len() as u32)?;
    for (token, postings) in &workbook.bigrams {
        write_u64(writer, *token)?;
        write_u32(writer, postings.len() as u32)?;
        for doc_id in postings {
            write_u32(writer, *doc_id)?;
        }
    }
    Ok(())
}

fn read_postings(reader: &mut impl Read, doc_count: u32) -> std::io::Result<Vec<u32>> {
    let count = read_u32(reader)? as usize;
    let mut postings = Vec::with_capacity(count);
    for _ in 0..count {
        let doc_id = read_u32(reader)?;
        if doc_id >= doc_count {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "posting refers to a missing document",
            ));
        }
        postings.push(doc_id);
    }
    Ok(postings)
}

fn read_workbook_index(reader: &mut impl Read, workbook_id: &str) -> std::io::Result<WorkbookIndex> {
    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic)?;
    if &magic != INDEX_MAGIC {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "index magic mismatch",
        ));
    }
    let version = read_u32(reader)?;
    if version != INDEX_FORMAT_VERSION {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "unsupported index format",
        ));
    }
    let stored_id = read_string(reader)?;
    if stored_id != workbook_id {
        return Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "index workbook id mismatch",
        ));
    }
    let doc_count = read_u32(reader)?;
    let mut docs = Vec::with_capacity(doc_count as usize);
    for _ in 0..doc_count {
        let sheet_index = read_u32(reader)?;
        let row = read_u32(reader)?;
        let col = read_u32(reader)?;
        let mut field_byte = [0u8; 1];
        reader.read_exact(&mut field_byte)?;
        let field = if field_byte[0] == 1 { "formula" } else { "value" };
        let text = read_string(reader)?;
        let normalized = read_string(reader)?;
        docs.push(IndexedDoc {
            sheet_index,
            row,
            col,
            field,
            text,
            normalized_chars: normalized.chars().collect(),
            normalized,
        });
    }
    let mut unigrams = HashMap::new();
    let unigram_count = read_u32(reader)?;
    for _ in 0..unigram_count {
        let token = char::from_u32(read_u32(reader)?).ok_or_else(|| {
            std::io::Error::new(std::io::ErrorKind::InvalidData, "invalid unigram")
        })?;
        unigrams.insert(token, read_postings(reader, doc_count)?);
    }
    let mut bigrams = HashMap::new();
    let bigram_count = read_u32(reader)?;
    for _ in 0..bigram_count {
        let token = read_u64(reader)?;
        bigrams.insert(token, read_postings(reader, doc_count)?);
    }
    Ok(WorkbookIndex {
        docs,
        unigrams,
        bigrams,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc(sheet: u32, row: u32, col: u32, field: &str, text: &str) -> JsSearchDoc {
        JsSearchDoc {
            sheet_index: sheet,
            row,
            col,
            field: field.to_string(),
            text: text.to_string(),
        }
    }

    #[test]
    fn finds_cjk_and_normalized_latin() {
        let mut index = SearchIndex::new();
        index.add_workbook(
            "wb1".to_string(),
            vec![
                doc(0, 1, 1, "value", "年度销售报表"),
                doc(0, 2, 1, "value", "Ｆｉｎａｌ Report"),
                doc(1, 4, 3, "formula", "=SUM(B2:B9)"),
            ],
        );
        let response = index.search("销售".to_string(), Some(20));
        assert_eq!(response.total, 1);
        assert_eq!(response.hits[0].row, 1);
        assert_eq!(response.hits[0].matched, "销售");

        let response = index.search("final".to_string(), Some(20));
        assert_eq!(response.total, 1);
        assert_eq!(response.hits[0].matched, "Ｆｉｎａｌ");

        let response = index.search("sum(".to_string(), Some(20));
        assert_eq!(response.total, 1);
        assert_eq!(response.hits[0].field, "formula");
    }

    #[test]
    fn removes_and_replaces_workbooks() {
        let mut index = SearchIndex::new();
        index.add_workbook("wb1".to_string(), vec![doc(0, 1, 1, "value", "旧内容")]);
        assert_eq!(index.search("旧".to_string(), None).total, 1);
        index.add_workbook("wb1".to_string(), vec![doc(0, 1, 1, "value", "新内容")]);
        assert_eq!(index.search("旧".to_string(), None).total, 0);
        assert_eq!(index.search("新".to_string(), None).total, 1);
        index.remove_workbook("wb1".to_string());
        assert_eq!(index.search("新".to_string(), None).total, 0);
        assert_eq!(index.stats().workbook_count, 0);
    }

    #[test]
    fn snippets_keep_original_text_and_ellipsis() {
        let raw = format!("{}关键词{}", "前".repeat(60), "后".repeat(60));
        let query: Vec<char> = normalize_text("关键词").chars().collect();
        let snippet = build_snippet(&raw, &query).unwrap();
        assert!(snippet.before.starts_with('…'));
        assert!(snippet.after.ends_with('…'));
        assert!(raw.contains(&snippet.matched));
    }

    #[test]
    fn empty_query_is_safe() {
        let index = SearchIndex::new();
        let response = index.search("   ".to_string(), None);
        assert_eq!(response.total, 0);
        assert!(!response.truncated);
    }

    #[test]
    fn saves_and_loads_workbook_index() {
        let mut index = SearchIndex::new();
        index.add_workbook(
            "wb1".to_string(),
            vec![
                doc(0, 1, 1, "value", "年度销售报表"),
                doc(0, 2, 1, "formula", "=SUM(B2:B9)"),
            ],
        );
        let path = std::env::temp_dir().join("sheetpocket-index-roundtrip.idx");
        index
            .save_workbook("wb1".to_string(), path.to_string_lossy().into_owned())
            .unwrap();

        let mut loaded = SearchIndex::new();
        loaded
            .load_workbook("wb1".to_string(), path.to_string_lossy().into_owned())
            .unwrap();
        let response = loaded.search("销售".to_string(), Some(20));
        assert_eq!(response.total, 1);
        assert_eq!(response.hits[0].matched, "销售");
        let formula = loaded.search("sum(".to_string(), Some(20));
        assert_eq!(formula.total, 1);
        let _ = std::fs::remove_file(path);
    }
}
