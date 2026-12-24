//! SheetPocket native core: Excel parsing, window previews and content index.

mod excel;
mod normalize;
mod search;

use napi_derive::napi;

#[napi]
pub fn native_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

pub use excel::{parse_workbook, WorkbookPreview};
pub use search::SearchIndex;
