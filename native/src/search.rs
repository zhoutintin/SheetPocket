use std::collections::{HashMap, HashSet};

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
}
