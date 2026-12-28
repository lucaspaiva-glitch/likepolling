use std::{
    collections::{BTreeMap, BTreeSet},
    io::Cursor,
    path::{Path, PathBuf},
    sync::LazyLock,
};

use calamine::{Data, DataType, Reader, open_workbook_auto_from_rs};
use regex::Regex;
use rust_xlsxwriter::{Format, Workbook, Worksheet};

pub use crate::export::{ExportError, Output};
use crate::{
    brand_book::BrandFact,
    deliverables,
    export::{self, Style},
};

const HEADINGS: [&str; 7] = [
    "Date",
    "Description",
    "Currency",
    "Amount",
    "Use",
    "Reference",
    "Flags",
];
const TOTALS: [&str; 8] = [
    "Month",
    "Currency",
    "Use",
    "Revenue",
    "Expenses",
    "Net",
    "Net margin",
    "Break-even revenue",
];
const MAX_ROWS: usize = 50_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Use {
    Business,
    Personal,
    Review,
}

impl Use {
    fn label(self) -> &'static str {
        match self {
            Self::Business => "Business",
            Self::Personal => "Personal",
            Self::Review => "Review",
        }
    }
}

#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
struct Transaction {
    date: String,
    time: String,
    description: String,
    currency: String,
    cents: i64,
    usage: Use,
    reference: String,
}

#[derive(Default)]
struct Totals {
    revenue: i64,
    expenses: i64,
}

impl Totals {
    fn add(&mut self, cents: i64) -> Result<(), ExportError> {
        if cents < 0 {
            self.expenses = self
                .expenses
                .checked_sub(cents)
                .ok_or(ExportError::TooLarge)?;
        } else {
            self.revenue = self
                .revenue
                .checked_add(cents)
                .ok_or(ExportError::TooLarge)?;
        }
        Ok(())
    }
}

pub fn supports(path: &Path) -> bool {
    matches!(
        export::extension(path).as_str(),
        "csv" | "xlsx" | "xls" | "ods" | "pdf"
    )
}

fn canonical(value: &str) -> String {
    value
        .trim_start_matches('\u{feff}')
        .to_lowercase()
        .chars()
        .filter_map(|c| match c {
            'á' | 'ã' | 'à' | 'â' => Some('a'),
            'é' | 'ê' => Some('e'),
            'í' => Some('i'),
            'ó' | 'ô' | 'õ' => Some('o'),
            'ú' => Some('u'),
            'ç' => Some('c'),
            c if c.is_ascii_alphanumeric() => Some(c),
            _ => None,
        })
        .collect()
}

fn date_order<'a>(dates: impl Iterator<Item = &'a str>) -> Option<bool> {
    let mut day_first = false;
    let mut month_first = false;
    for value in dates {
        let parts: Vec<_> = value
            .trim()
            .split(['T', ' '])
            .next()?
            .split(['-', '/', '.'])
            .collect();
        if let [a, b, c] = parts.as_slice()
            && c.len() == 4
            && a.len() < 4
            && let (Ok(a), Ok(b)) = (a.parse::<u32>(), b.parse::<u32>())
        {
            day_first |= a > 12 && b <= 12;
            month_first |= b > 12 && a <= 12;
        }
    }
    match (day_first, month_first) {
        (true, false) => Some(true),
        (false, true) => Some(false),
        _ => None,
    }
}

fn date(value: &str, day_first: Option<bool>) -> Option<(String, String)> {
    let (value, time) = value
        .trim()
        .split_once(['T', ' '])
        .unwrap_or((value.trim(), ""));
    let parts: Vec<_> = value.split(['-', '/', '.']).collect();
    let [a, b, c] = parts.as_slice() else {
        return None;
    };
    let (a_num, b_num, c_num) = (
        a.parse::<u32>().ok()?,
        b.parse::<u32>().ok()?,
        c.parse::<u32>().ok()?,
    );
    let (year, month, day) = if a.len() == 4 {
        (a_num, b_num, c_num)
    } else if c.len() == 4 && a_num > 12 {
        (c_num, b_num, a_num)
    } else if c.len() == 4 && (b_num > 12 || a_num == b_num) {
        (c_num, a_num, b_num)
    } else if c.len() == 4 {
        if day_first? {
            (c_num, b_num, a_num)
        } else {
            (c_num, a_num, b_num)
        }
    } else {
        return None;
    };
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        2 if leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return None,
    };
    (year >= 1900 && (1..=days).contains(&day))
        .then(|| (format!("{year:04}-{month:02}-{day:02}"), time.trim().into()))
}

fn amount(value: &str) -> Option<i64> {
    let simplified = value
        .trim()
        .replace([' ', '\u{a0}', '\u{202f}', '\'', '$', '€', '£'], "")
        .replace('−', "-");
    let negative = simplified.starts_with(['-', '(']);
    let value = simplified
        .strip_prefix('-')
        .or_else(|| simplified.strip_prefix('+'))
        .unwrap_or(&simplified);
    let value = if value.starts_with('(') {
        value.strip_prefix('(')?.strip_suffix(')')?
    } else {
        value
    };
    let decimal = value.rfind(['.', ',']).filter(|i| value.len() - i <= 3);
    let (whole, fraction) = decimal.map_or((value, ""), |i| (&value[..i], &value[i + 1..]));
    if decimal.is_some() && fraction.is_empty() {
        return None;
    }
    let groups: Vec<_> = whole.split(['.', ',']).collect();
    if groups.len() > 1
        && (groups[0].is_empty() || groups[0].len() > 3 || groups[1..].iter().any(|g| g.len() != 3))
    {
        return None;
    }
    let whole = groups.concat();
    let whole = if whole.is_empty() && !fraction.is_empty() {
        0
    } else {
        whole.parse::<u64>().ok()?
    };
    let fraction = if fraction.is_empty() {
        0
    } else {
        fraction.parse::<u64>().ok()? * if fraction.len() == 1 { 10 } else { 1 }
    };
    let cents = whole.checked_mul(100)?.checked_add(fraction)?;
    (cents <= 1_000_000_000_000_00).then(|| {
        if negative {
            -(cents as i64)
        } else {
            cents as i64
        }
    })
}

fn currency(code: &str, source: &str) -> Option<String> {
    let code = code.trim().to_ascii_uppercase();
    if code.len() == 3 && code.bytes().all(|b| b.is_ascii_uppercase()) {
        return Some(code);
    }
    if !code.is_empty() {
        return None;
    }
    Some(
        if source.contains('€') {
            "EUR"
        } else if source.contains('£') {
            "GBP"
        } else {
            "—"
        }
        .into(),
    )
}

fn cell_text(data: &Data) -> String {
    match data {
        Data::DateTime(_) => data
            .as_datetime()
            .map(|date| date.to_string())
            .unwrap_or_default(),
        data => data.to_string(),
    }
}

fn cell_amount(data: &Data) -> Option<i64> {
    const MAX_CENTS: i64 = 1_000_000_000_000_00;
    match data {
        Data::Int(value) => value
            .checked_mul(100)
            .filter(|value| value.unsigned_abs() <= MAX_CENTS as u64),
        Data::Float(value) => {
            let cents = (value * 100.0).round();
            (cents.is_finite() && cents.abs() <= MAX_CENTS as f64).then_some(cents as i64)
        }
        Data::String(value) => amount(value),
        _ => None,
    }
}

struct Schema {
    date: usize,
    description: usize,
    primary: Option<usize>,
    debit: Option<usize>,
    credit: Option<usize>,
    currency: Option<usize>,
    spend_currency: Option<String>,
    usage: Option<usize>,
    reference: Option<usize>,
    kind: Option<usize>,
    fee: Option<usize>,
    business: bool,
    spend: bool,
}

fn col(headers: &[String], names: &[&str]) -> Option<usize> {
    names
        .iter()
        .find_map(|name| headers.iter().position(|header| header == name))
}

impl Schema {
    fn new(row: &[Data]) -> Option<Self> {
        let h = row
            .iter()
            .map(|s| canonical(&cell_text(s)))
            .collect::<Vec<_>>();
        let has = |values| col(&h, values);
        let date = has(&[
            "date",
            "transactiondate",
            "postingdate",
            "valuedate",
            "createdatutc",
            "createdutc",
            "createddateutc",
            "createdat",
            "saledate",
            "salecreatedat",
            "saletimestamp",
            "day",
            "reportingstarts",
            "reportingstartsdate",
            "data",
            "fecha",
        ])?;
        let description = has(&[
            "description",
            "memo",
            "merchant",
            "productname",
            "itemname",
            "product",
            "campaignname",
            "campaign",
            "statementdescriptor",
            "transactiondescription",
            "name",
            "descricao",
            "descripcion",
        ])?;
        let spend_currency = h.iter().enumerate().find_map(|(i, key)| {
            let suffix = key.strip_prefix("amountspent")?;
            (suffix.len() == 3 && suffix.bytes().all(|b| b.is_ascii_lowercase()))
                .then(|| (i, suffix.to_ascii_uppercase()))
        });
        let spend = spend_currency
            .as_ref()
            .map(|(i, _)| *i)
            .or_else(|| has(&["amountspent", "amountspend", "spend", "cost"]));
        let primary = spend.or_else(|| {
            has(&[
                "amount",
                "transactionamount",
                "gross",
                "saleprice",
                "price",
                "saleamount",
                "total",
                "net",
                "netamount",
                "valor",
                "importe",
            ])
        });
        let debit = has(&[
            "debit",
            "debitamount",
            "withdrawal",
            "debits",
            "debito",
            "cargo",
        ]);
        let credit = has(&[
            "credit",
            "creditamount",
            "deposit",
            "credits",
            "credito",
            "abono",
        ]);
        if primary.is_none() && debit.is_none() && credit.is_none() {
            return None;
        }
        Some(Self {
            date,
            description,
            primary,
            debit,
            credit,
            currency: has(&[
                "currency",
                "currencycode",
                "salecurrency",
                "settlementcurrency",
                "moeda",
                "moneda",
            ]),
            spend_currency: spend_currency.map(|(_, code)| code),
            usage: has(&[
                "use",
                "category",
                "classification",
                "businesspersonal",
                "typeclassification",
                "purpose",
                "categoria",
            ]),
            reference: has(&[
                "transactionid",
                "saleid",
                "chargeid",
                "id",
                "reference",
                "referencia",
            ]),
            kind: has(&[
                "direction",
                "transactiontype",
                "type",
                "tipodetransacao",
                "tipo",
            ]),
            fee: primary
                .filter(|i| !h[*i].starts_with("net"))
                .and_then(|_| has(&["fee", "fees", "gumroadfee", "stripefee", "processingfee"])),
            business: spend.is_some()
                || has(&[
                    "saleid",
                    "productname",
                    "gumroadfee",
                    "stripefee",
                    "chargeid",
                ])
                .is_some(),
            spend: spend.is_some(),
        })
    }

    fn read(&self, row: &[Data], day_first: Option<bool>) -> Option<Vec<Transaction>> {
        let cell = |index: Option<usize>| index.and_then(|idx| row.get(idx));
        let get = |index| {
            cell(index)
                .map_or_else(String::new, cell_text)
                .trim()
                .to_owned()
        };
        let (date, time) = date(&cell_text(row.get(self.date)?), day_first)?;
        let description = get(Some(self.description));
        if description.is_empty() {
            return None;
        }
        let kind = canonical(&get(self.kind));
        let raw = get(self.primary);
        let debit = get(self.debit);
        let credit = get(self.credit);
        let code = get(self.currency);
        let code = if code.is_empty() {
            self.spend_currency.as_deref().unwrap_or("")
        } else {
            &code
        };
        let currency = currency(code, &format!("{raw}{debit}{credit}"))?;
        let mut cents = if self.primary.is_some() {
            cell_amount(cell(self.primary)?)?
        } else {
            let optional = |index, value: &str| {
                if value.is_empty() {
                    Some(0)
                } else {
                    cell_amount(cell(index)?)
                }
            };
            if debit.is_empty() && credit.is_empty() {
                return None;
            }
            optional(self.credit, &credit)?
                .abs()
                .checked_sub(optional(self.debit, &debit)?.abs())?
        };
        if self.primary.is_some()
            && (self.spend
                || matches!(
                    kind.as_str(),
                    "debit"
                        | "expense"
                        | "withdrawal"
                        | "refund"
                        | "chargeback"
                        | "fee"
                        | "debito"
                        | "cargo"
                        | "despesa"
                ))
        {
            cents = -cents.abs();
        }
        let usage = match canonical(&get(self.usage)).as_str() {
            "business" | "work" | "professional" | "empresa" | "profissional" | "negocio" => {
                Use::Business
            }
            "personal" | "private" | "pessoal" => Use::Personal,
            _ if self.business => Use::Business,
            _ => Use::Review,
        };
        let reference = get(self.reference);
        let txn = |description: String, cents| Transaction {
            date: date.clone(),
            time: time.clone(),
            description,
            cents,
            currency: currency.clone(),
            usage,
            reference: reference.clone(),
        };
        let mut result = vec![txn(description.clone(), cents)];
        let fee = get(self.fee);
        if !fee.is_empty()
            && let Some(fee) = cell(self.fee).and_then(cell_amount)
        {
            if fee != 0 {
                result.push(txn(format!("{description} / fee"), -fee.abs()));
            }
        } else if !fee.is_empty() {
            return None;
        }
        Some(result)
    }
}

fn tabular(rows: &[Vec<Data>]) -> Result<Vec<Transaction>, ExportError> {
    let (i, schema) = rows
        .iter()
        .take(25)
        .enumerate()
        .find_map(|(i, row)| Schema::new(row).map(|s| (i, s)))
        .ok_or(ExportError::Invalid)?;
    let mut result = vec![];
    let dates: Vec<_> = rows[i + 1..]
        .iter()
        .filter_map(|row| row.get(schema.date))
        .map(cell_text)
        .collect();
    let day_first = date_order(dates.iter().map(String::as_str));
    for row in &rows[i + 1..] {
        if row.iter().all(|cell| match cell {
            Data::Empty => true,
            Data::String(text) => text.trim().is_empty(),
            _ => false,
        }) {
            continue;
        }
        if result.len() >= MAX_ROWS {
            return Err(ExportError::TooLarge);
        }
        result.extend(schema.read(row, day_first).ok_or(ExportError::Invalid)?);
        if result.len() > MAX_ROWS {
            return Err(ExportError::TooLarge);
        }
    }
    Ok(result)
}

fn csv_rows(bytes: &[u8]) -> Result<Vec<Transaction>, ExportError> {
    for delimiter in [b',', b';', b'\t'] {
        let mut reader = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .trim(csv::Trim::All)
            .has_headers(false)
            .flexible(true)
            .from_reader(bytes);
        let mut rows = vec![];
        for row in reader.records().take(MAX_ROWS + 26) {
            rows.push(
                row.map_err(|_| ExportError::Invalid)?
                    .iter()
                    .map(|value| Data::String(value.into()))
                    .collect::<Vec<_>>(),
            );
        }
        if rows.iter().take(25).any(|row| Schema::new(row).is_some()) {
            return tabular(&rows);
        }
    }
    Err(ExportError::Invalid)
}

fn sheet_rows(bytes: Vec<u8>) -> Result<Vec<Transaction>, ExportError> {
    let mut workbook =
        open_workbook_auto_from_rs(Cursor::new(bytes)).map_err(|_| ExportError::Invalid)?;
    let mut result = vec![];
    let mut recognized = false;
    for name in workbook.sheet_names() {
        let sheet = workbook
            .worksheet_range(&name)
            .map_err(|_| ExportError::Invalid)?;
        if sheet.height() > MAX_ROWS + 25 || sheet.width() > 500 {
            return Err(ExportError::TooLarge);
        }
        let rows = sheet.rows().map(<[Data]>::to_vec).collect::<Vec<_>>();
        if rows.iter().take(25).any(|row| Schema::new(row).is_some()) {
            recognized = true;
            result.extend(tabular(&rows)?);
            if result.len() > MAX_ROWS {
                return Err(ExportError::TooLarge);
            }
        }
    }
    if recognized {
        Ok(result)
    } else {
        Err(ExportError::Invalid)
    }
}

static PDF_ROW: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"^\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})\s+(.+?)\s+([+−\-(]?[€£$]?\d[\d,.]*(?:\))?)(?:\s+([A-Z]{3}))?\s*$"
).unwrap()
});
static DATE_START: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\s*\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}\s").unwrap());

fn pdf_rows(bytes: &[u8]) -> Result<Vec<Transaction>, ExportError> {
    let document = lopdf::Document::load_mem(bytes).map_err(|_| ExportError::Invalid)?;
    if document.is_encrypted() {
        return Err(ExportError::Invalid);
    }
    let pages: Vec<_> = document.get_pages().into_keys().collect();
    if pages.len() > 200 {
        return Err(ExportError::TooLarge);
    }
    let mut result = vec![];
    for page in pages {
        let lines = document
            .extract_text_with_limit(&[page], 2 * 1024 * 1024)
            .map_err(|_| ExportError::Invalid)?;
        let start = result.len();
        for line in lines.lines() {
            if let Some(parts) = PDF_ROW.captures(line) {
                if parts[2]
                    .split_whitespace()
                    .next_back()
                    .is_some_and(|word| amount(word).is_some())
                {
                    return Err(ExportError::Invalid);
                }
                result.push(Transaction {
                    date: parts[1].into(),
                    time: String::new(),
                    description: parts[2].into(),
                    currency: currency(parts.get(4).map_or("", |m| m.as_str()), &parts[3])
                        .ok_or(ExportError::Invalid)?,
                    cents: amount(&parts[3]).ok_or(ExportError::Invalid)?,
                    usage: Use::Review,
                    reference: String::new(),
                });
            } else if DATE_START.is_match(line) {
                return Err(ExportError::Invalid);
            }
        }
        if result.len() == start {
            return Err(ExportError::Invalid);
        }
        if result.len() > MAX_ROWS {
            return Err(ExportError::TooLarge);
        }
    }
    if result.is_empty() {
        Err(ExportError::Invalid)
    } else {
        let day_first = date_order(result.iter().map(|row| row.date.as_str()));
        for row in &mut result {
            (row.date, row.time) = date(&row.date, day_first).ok_or(ExportError::Invalid)?;
        }
        Ok(result)
    }
}

fn format_money(cents: i64) -> String {
    format!(
        "{}{}.{:02}",
        if cents < 0 { "-" } else { "" },
        cents.unsigned_abs() / 100,
        cents.unsigned_abs() % 100
    )
}

fn write_error<T>(_: T) -> ExportError {
    ExportError::Write
}

fn header(sheet: &mut Worksheet, columns: &[&str], style: &Format) -> Result<(), ExportError> {
    for (col, name) in columns.iter().enumerate() {
        sheet
            .write_string_with_format(0, col as u16, *name, style)
            .map_err(write_error)?;
        sheet
            .set_column_width(col as u16, if col == 1 { 32 } else { 22 })
            .map_err(write_error)?;
    }
    sheet.set_freeze_panes(1, 0).map_err(write_error)?;
    Ok(())
}

pub fn prepare(
    files: &[PathBuf],
    root: &Path,
    memory: &[BrandFact],
) -> Result<Output, ExportError> {
    let mut unique = BTreeMap::<Transaction, usize>::new();
    let mut input_rows = 0;
    for path in files.iter().filter(|p| supports(p)) {
        let bytes = export::read(path)?;
        let rows = match export::extension(path).as_str() {
            "csv" => csv_rows(&bytes)?,
            "pdf" => pdf_rows(&bytes)?,
            _ => sheet_rows(bytes)?,
        };
        input_rows += rows.len();
        if input_rows > MAX_ROWS {
            return Err(ExportError::TooLarge);
        }
        for txn in rows {
            *unique.entry(txn).or_default() += 1;
        }
    }
    if unique.is_empty() {
        return Err(ExportError::Empty);
    }
    let style = Style::new(memory);
    let mut monthly = BTreeMap::<(String, String, Use), Totals>::new();
    let mut overall = BTreeMap::<(String, Use), Totals>::new();
    let mut charges = BTreeMap::<String, Vec<i64>>::new();
    let mut seen = BTreeSet::new();
    let mut similar = BTreeSet::new();
    for txn in unique.keys() {
        if txn.currency != "—" {
            monthly
                .entry((txn.date[..7].into(), txn.currency.clone(), txn.usage))
                .or_default()
                .add(txn.cents)?;
            overall
                .entry((txn.currency.clone(), txn.usage))
                .or_default()
                .add(txn.cents)?;
        }
        if txn.cents < 0 {
            if txn.currency != "—" {
                charges
                    .entry(txn.currency.clone())
                    .or_default()
                    .push(-txn.cents);
            }
            let key = (
                &txn.date,
                txn.description.to_lowercase(),
                &txn.currency,
                txn.cents,
            );
            if !seen.insert(key.clone()) {
                similar.insert(key);
            }
        }
    }
    let medians: BTreeMap<_, _> = charges
        .into_iter()
        .filter_map(|(currency, mut expenses)| {
            if expenses.len() < 3 {
                return None;
            }
            expenses.sort_unstable();
            Some((currency, expenses[(expenses.len() - 1) / 2]))
        })
        .collect();
    let mut csv = csv::Writer::from_writer(vec![]);
    csv.write_record(HEADINGS).map_err(write_error)?;
    let mut book = Workbook::new();
    let body = style.body();
    let money = style.body().set_num_format("#,##0.00");
    let percent = style.body().set_num_format("0.0%");
    let rows = book.add_worksheet();
    rows.set_name("Transactions").map_err(write_error)?;
    header(rows, &HEADINGS, &style.heading())?;
    let mut unusual = 0;
    let mut needs_review = 0;
    for (i, (txn, duplicates)) in unique.iter().enumerate() {
        let mut flags = vec![];
        if *duplicates > 1 {
            flags.push(format!("{} duplicate(s) removed", duplicates - 1));
        }
        if similar.contains(&(
            &txn.date,
            txn.description.to_lowercase(),
            &txn.currency,
            txn.cents,
        )) {
            flags.push("Possible duplicate charge".into());
        }
        if txn.cents < 0
            && medians
                .get(&txn.currency)
                .is_some_and(|median| -txn.cents > median * 3)
        {
            flags.push("Unusually large charge".into());
            unusual += 1;
        }
        if txn.usage == Use::Review {
            needs_review += 1;
        }
        if txn.currency == "—" {
            flags.push("Unknown currency; excluded from totals".into());
        }
        let flags = flags.join("; ");
        csv.write_record([
            txn.date.clone(),
            export::csv_cell(&txn.description),
            txn.currency.clone(),
            format_money(txn.cents),
            txn.usage.label().into(),
            export::csv_cell(&txn.reference),
            flags.clone(),
        ])
        .map_err(write_error)?;
        let row = (i + 1) as u32;
        for (col, text) in [
            (0, txn.date.as_str()),
            (1, &txn.description),
            (2, &txn.currency),
            (4, txn.usage.label()),
            (5, &txn.reference),
            (6, &flags),
        ] {
            rows.write_string_with_format(row, col, text, &body)
                .map_err(write_error)?;
        }
        rows.write_number_with_format(row, 3, txn.cents as f64 / 100.0, &money)
            .map_err(write_error)?;
    }
    rows.autofilter(0, 0, unique.len() as u32, 6)
        .map_err(write_error)?;
    let summary = book.add_worksheet();
    summary.set_name("Monthly").map_err(write_error)?;
    header(summary, &TOTALS, &style.heading())?;
    for (i, ((month, currency, usage), totals)) in monthly.iter().enumerate() {
        let row = (i + 1) as u32;
        for (col, text) in [(0, month.as_str()), (1, currency), (2, usage.label())] {
            summary
                .write_string_with_format(row, col, text, &body)
                .map_err(write_error)?;
        }
        let net = totals.revenue - totals.expenses;
        for (col, cents) in [
            (3, totals.revenue),
            (4, totals.expenses),
            (5, net),
            (7, totals.expenses),
        ] {
            summary
                .write_number_with_format(row, col, cents as f64 / 100.0, &money)
                .map_err(write_error)?;
        }
        if totals.revenue != 0 {
            summary
                .write_number_with_format(row, 6, net as f64 / totals.revenue as f64, &percent)
                .map_err(write_error)?;
        }
    }
    let mut report = vec![
        format!(
            "Transactions: {} | Duplicates removed: {}",
            unique.len(),
            input_rows - unique.len()
        ),
        format!("Unusual charges: {unusual} | Unclassified transactions: {needs_review}"),
        "Unknown currencies (—) are excluded from totals.".into(),
        "Break-even revenue equals recorded expenses for the period.".into(),
        "See the workbook for every monthly total and transaction flag.".into(),
    ];
    if overall.len() > 8 {
        report.push("The PDF shows the first eight currency and use groups.".into());
    }
    for ((currency, usage), totals) in overall.iter().take(8) {
        let net = totals.revenue - totals.expenses;
        let margin = if totals.revenue == 0 {
            "—".into()
        } else {
            format!("{:.1}%", 100.0 * net as f64 / totals.revenue as f64)
        };
        report.push(format!(
            "{} / {currency}: Revenue {} | Expenses {}",
            usage.label(),
            format_money(totals.revenue),
            format_money(totals.expenses)
        ));
        report.push(format!(
            "Net {} | Net margin {margin} | Break-even {}",
            format_money(net),
            format_money(totals.expenses)
        ));
    }
    let mut output = Output::new(export::unused_directory(root, "money")?);
    output.bytes("monthly.xlsx", book.save_to_buffer().map_err(write_error)?);
    output.bytes("tax.csv", csv.into_inner().map_err(write_error)?);
    output.bytes(
        "summary.pdf",
        deliverables::pdf(&style, "Statement summary", &report, 40)?,
    );
    Ok(output)
}
