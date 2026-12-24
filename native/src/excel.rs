use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::BufReader;

use calamine::{
    open_workbook_auto, Data, ExcelDateTime, Range, Reader, SheetType, SheetVisible, Sheets,
};
use napi::bindgen_prelude::*;
use napi_derive::napi;

#[napi(object)]
#[derive(Clone)]
pub struct JsSheetSummary {
    pub index: u32,
    pub name: String,
    pub visibility: String,
    pub kind: String,
    pub row_count: u32,
    pub col_count: u32,
    pub first_row: u32,
    pub first_col: u32,
    pub preview: Option<String>,
}

#[napi(object)]
#[derive(Clone)]
pub struct JsSearchDoc {
    pub sheet_index: u32,
    pub row: u32,
    pub col: u32,
    pub field: String,
    pub text: String,
}

#[napi(object)]
pub struct JsParsedWorkbook {
    pub sheets: Vec<JsSheetSummary>,
    pub docs: Vec<JsSearchDoc>,
}

#[napi(object)]
pub struct JsPreviewCell {
    pub row: u32,
    pub col: u32,
    pub address: String,
    pub text: String,
    pub value_type: String,
    pub formula: Option<String>,
}

#[napi(object)]
pub struct JsSheetWindow {
    pub cells: Vec<JsPreviewCell>,
    pub start_row: u32,
    pub start_col: u32,
    pub total_rows: u32,
    pub total_cols: u32,
}

#[derive(Clone)]
struct ExtractedCell {
    row: u32,
    col: u32,
    text: String,
    value_type: String,
    formula: Option<String>,
}

struct ExtractedSheet {
    summary: JsSheetSummary,
    cells: Vec<ExtractedCell>,
}

fn kind_name(typ: SheetType) -> &'static str {
    match typ {
        SheetType::WorkSheet => "worksheet",
        SheetType::ChartSheet => "chartsheet",
        _ => "unknown",
    }
}

fn visibility_name(visibility: SheetVisible) -> &'static str {
    match visibility {
        SheetVisible::Visible => "visible",
        SheetVisible::Hidden => "hidden",
        SheetVisible::VeryHidden => "veryHidden",
    }
}

fn column_label(mut column: u32) -> String {
    if column == 0 {
        return String::new();
    }
    let mut chars = Vec::new();
    while column > 0 {
        column -= 1;
        chars.push((b'A' + (column % 26) as u8) as char);
        column /= 26;
    }
    chars.iter().rev().collect()
}

fn cell_address(row: u32, col: u32) -> String {
    format!("{}{}", column_label(col), row)
}

fn format_float(value: f64) -> String {
    if value.is_finite() && value.fract() == 0.0 && value.abs() < 1e15 {
        format!("{}", value as i64)
    } else {
        value.to_string()
    }
}

fn format_excel_datetime(dt: &ExcelDateTime) -> String {
    if dt.is_duration() {
        let total = (dt.as_f64() * 86_400.0).round().max(0.0) as u64;
        let hours = total / 3600;
        let minutes = (total % 3600) / 60;
        let seconds = total % 60;
        return format!("{hours:02}:{minutes:02}:{seconds:02}");
    }
    let (year, month, day, hour, minute, second, milli) = dt.to_ymd_hms_milli();
    if hour == 0 && minute == 0 && second == 0 && milli == 0 {
        format!("{year:04}-{month:02}-{day:02}")
    } else if milli == 0 {
        format!("{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}")
    } else {
        format!("{year:04}-{month:02}-{day:02} {hour:02}:{minute:02}:{second:02}.{milli:03}")
    }
}

/// Display text and a coarse type used by the read-only grid.
fn display_value(data: &Data) -> Option<(String, &'static str)> {
    match data {
        Data::Empty => None,
        Data::String(value) => {
            if value.trim().is_empty() {
                None
            } else {
                Some((value.clone(), "string"))
            }
        }
        Data::Int(value) => Some((value.to_string(), "number")),
        Data::Float(value) => Some((format_float(*value), "number")),
        Data::Bool(value) => Some((if *value { "TRUE" } else { "FALSE" }.to_string(), "boolean")),
        Data::DateTime(value) => Some((format_excel_datetime(value), "date")),
        Data::DateTimeIso(value) => Some((value.clone(), "date")),
        Data::DurationIso(value) => Some((value.clone(), "duration")),
        Data::Error(value) => Some((value.to_string(), "error")),
    }
}

fn normalize_formula(formula: &str) -> String {
    let trimmed = formula.trim();
    if trimmed.is_empty() {
        String::new()
    } else if trimmed.starts_with('=') {
        trimmed.to_string()
    } else {
        format!("={trimmed}")
    }
}

fn tidy_preview(text: &str) -> String {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = collapsed.chars();
    let short: String = chars.by_ref().take(96).collect();
    if chars.next().is_some() {
        format!("{short}…")
    } else {
        short
    }
}

fn formula_cells(range: Range<String>) -> HashMap<(u32, u32), String> {
    let mut map = HashMap::new();
    let Some((start_row, start_col)) = range.start() else {
        return map;
    };
    for (row_offset, row) in range.rows().enumerate() {
        for (col_offset, formula) in row.iter().enumerate() {
            if formula.trim().is_empty() {
                continue;
            }
            let normalized = normalize_formula(formula);
            if !normalized.is_empty() {
                map.insert(
                    (start_row + row_offset as u32, start_col + col_offset as u32),
                    normalized,
                );
            }
        }
    }
    map
}

struct SheetExtraction {
    summary: JsSheetSummary,
    cells: Vec<ExtractedCell>,
    docs: Vec<JsSearchDoc>,
}

fn extract_sheet(
    workbook: &mut Sheets<BufReader<File>>,
    metadata: &calamine::Sheet,
    sheet_index: u32,
) -> Result<SheetExtraction> {
    let kind = kind_name(metadata.typ);
    let visibility = visibility_name(metadata.visible);

    let mut formula_map: HashMap<(u32, u32), String> = HashMap::new();
    let mut data_cells: Vec<(u32, u32, String, String)> = Vec::new();

    // Chart sheets and VBA modules have no tabular cells. For all other types
    // attempt to read the sheet; calamine may still return an empty range.
    if metadata.typ != SheetType::ChartSheet && metadata.typ != SheetType::Vba {
        if let Ok(formulas) = workbook.worksheet_formula(&metadata.name) {
            formula_map = formula_cells(formulas);
        }
        match workbook.worksheet_range(&metadata.name) {
            Ok(range) => {
                if let Some((start_row, start_col)) = range.start() {
                    for (row_offset, row) in range.rows().enumerate() {
                        for (col_offset, value) in row.iter().enumerate() {
                            if let Some((text, value_type)) = display_value(value) {
                                data_cells.push((
                                    start_row + row_offset as u32,
                                    start_col + col_offset as u32,
                                    text,
                                    value_type.to_string(),
                                ));
                            }
                        }
                    }
                }
            }
            Err(error) if metadata.typ == SheetType::WorkSheet => {
                // A malformed/unsupported worksheet should not make us silently
                // present an empty sheet. Propagate the reader's message.
                return Err(Error::from_reason(format!(
                    "Could not read sheet \"{}\": {error}",
                    metadata.name
                )));
            }
            Err(_) => {}
        }
    }

    let mut seen: HashSet<(u32, u32)> = HashSet::new();
    let mut cells: Vec<ExtractedCell> = Vec::new();
    let mut docs: Vec<JsSearchDoc> = Vec::new();
    let mut min_row = u32::MAX;
    let mut min_col = u32::MAX;
    let mut max_row = 0u32;
    let mut max_col = 0u32;
    let data_coords: HashSet<(u32, u32)> = data_cells
        .iter()
        .map(|(row, col, _, _)| (*row, *col))
        .collect();

    let mut push_cell = |row: u32,
                         col: u32,
                         text: String,
                         value_type: String,
                         formula: Option<String>| {
        let zero_row = row - 1;
        let zero_col = col - 1;
        if !seen.insert((zero_row, zero_col)) {
            return;
        }
        min_row = min_row.min(row);
        min_col = min_col.min(col);
        max_row = max_row.max(row);
        max_col = max_col.max(col);

        if !text.trim().is_empty() {
            docs.push(JsSearchDoc {
                sheet_index,
                row,
                col,
                field: "value".to_string(),
                text: text.clone(),
            });
        }
        if let Some(ref formula_text) = formula {
            docs.push(JsSearchDoc {
                sheet_index,
                row,
                col,
                field: "formula".to_string(),
                text: formula_text.clone(),
            });
        }
        let shown_text = if text.is_empty() {
            formula.clone().unwrap_or_default()
        } else {
            text
        };
        let final_type = if formula.is_some() && value_type == "empty" {
            "formula".to_string()
        } else {
            value_type
        };
        cells.push(ExtractedCell {
            row,
            col,
            text: shown_text,
            value_type: final_type,
            formula,
        });
    };

    for (zero_row, zero_col, text, value_type) in data_cells {
        let row = zero_row + 1;
        let col = zero_col + 1;
        let formula = formula_map.get(&(zero_row, zero_col)).cloned();
        push_cell(row, col, text, value_type, formula);
    }

    // Formula cells without a cached value (or outside the cached value range).
    let mut formula_only: Vec<_> = formula_map
        .iter()
        .filter(|(coords, _)| !data_coords.contains(*coords))
        .map(|(coords, formula)| (*coords, formula.clone()))
        .collect();
    formula_only.sort_by_key(|(coords, _)| *coords);
    for ((zero_row, zero_col), formula) in formula_only {
        push_cell(
            zero_row + 1,
            zero_col + 1,
            String::new(),
            "empty".to_string(),
            Some(formula),
        );
    }

    cells.sort_by_key(|cell| (cell.row, cell.col));
    docs.sort_by_key(|doc| (doc.row, doc.col, if doc.field == "value" { 0 } else { 1 }));

    let (row_count, col_count, first_row, first_col) = if cells.is_empty() {
        (0, 0, 0, 0)
    } else {
        (max_row, max_col, min_row, min_col)
    };
    let preview = cells
        .iter()
        .find(|cell| !cell.text.trim().is_empty())
        .map(|cell| tidy_preview(&cell.text));

    Ok(SheetExtraction {
        summary: JsSheetSummary {
            index: sheet_index,
            name: metadata.name.clone(),
            visibility: visibility.to_string(),
            kind: kind.to_string(),
            row_count,
            col_count,
            first_row,
            first_col,
            preview,
        },
        cells,
        docs,
    })
}

fn extract_workbook(path: &str) -> Result<Vec<SheetExtraction>> {
    let mut workbook = open_workbook_auto(path)
        .map_err(|error| Error::from_reason(format!("Could not open workbook: {error}")))?;
    let metadata = workbook.sheets_metadata().to_vec();
    let mut sheets = Vec::with_capacity(metadata.len());

    for (index, sheet) in metadata.iter().enumerate() {
        sheets.push(extract_sheet(&mut workbook, sheet, index as u32)?);
    }
    Ok(sheets)
}

#[napi]
pub fn parse_workbook(path: String) -> Result<JsParsedWorkbook> {
    let extracted = extract_workbook(&path)?;
    let mut summaries = Vec::with_capacity(extracted.len());
    let mut docs = Vec::new();
    for sheet in extracted {
        summaries.push(sheet.summary);
        docs.extend(sheet.docs);
    }
    Ok(JsParsedWorkbook {
        sheets: summaries,
        docs,
    })
}

/// Owns the extracted cells for one workbook and serves bounded preview windows.
#[napi]
pub struct WorkbookPreview {
    sheets: Vec<ExtractedSheet>,
}

#[napi]
impl WorkbookPreview {
    #[napi(constructor)]
    pub fn new(path: String) -> Result<Self> {
        let extracted = extract_workbook(&path)?;
        Ok(Self {
            sheets: extracted
                .into_iter()
                .map(|sheet| ExtractedSheet {
                    summary: sheet.summary,
                    cells: sheet.cells,
                })
                .collect(),
        })
    }

    #[napi]
    pub fn sheet_count(&self) -> u32 {
        self.sheets.len() as u32
    }

    #[napi]
    pub fn window(
        &self,
        sheet_index: u32,
        start_row: u32,
        start_col: u32,
        row_count: u32,
        col_count: u32,
    ) -> Result<JsSheetWindow> {
        let sheet = self
            .sheets
            .get(sheet_index as usize)
            .ok_or_else(|| Error::from_reason("Sheet not found".to_string()))?;
        let start_row = start_row.max(1);
        let start_col = start_col.max(1);
        let row_count = row_count.clamp(1, 1_000);
        let col_count = col_count.clamp(1, 200);
        let end_row = start_row.saturating_add(row_count - 1);
        let end_col = start_col.saturating_add(col_count - 1);

        let mut cells = Vec::new();
        for cell in &sheet.cells {
            if cell.row < start_row || cell.row > end_row || cell.col < start_col || cell.col > end_col {
                continue;
            }
            cells.push(JsPreviewCell {
                row: cell.row,
                col: cell.col,
                address: cell_address(cell.row, cell.col),
                text: cell.text.clone(),
                value_type: cell.value_type.clone(),
                formula: cell.formula.clone(),
            });
        }

        Ok(JsSheetWindow {
            cells,
            start_row,
            start_col,
            total_rows: sheet.summary.row_count,
            total_cols: sheet.summary.col_count,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_match_excel() {
        assert_eq!(column_label(1), "A");
        assert_eq!(column_label(26), "Z");
        assert_eq!(column_label(27), "AA");
        assert_eq!(column_label(702), "ZZ");
        assert_eq!(column_label(703), "AAA");
    }

    #[test]
    fn basic_display_values() {
        assert_eq!(display_value(&Data::Float(2.0)), Some(("2".to_string(), "number")));
        assert_eq!(display_value(&Data::Bool(true)), Some(("TRUE".to_string(), "boolean")));
        assert_eq!(display_value(&Data::Empty), None);
    }
}
