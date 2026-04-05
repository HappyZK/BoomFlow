use std::{
    collections::BTreeMap,
    fmt::Write as _,
    fs,
    path::{Path, PathBuf},
};

use serde::Deserialize;

use crate::error::{CommandError, CommandResult};

const PIN_SPACING: i32 = 20;
const PIN_STUB: i32 = 20;
const CHAR_WIDTH: i32 = 12;
const MIN_BODY_SIZE: i32 = 40;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSymbolPayload {
    pub part_name: String,
    pub output_path: String,
    #[serde(default)]
    pub package_type: String,
    #[serde(default)]
    pub pins: Vec<CreateSymbolPin>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSymbolPin {
    pub pin_number: String,
    #[serde(default)]
    pub pin_name: String,
    #[serde(default)]
    pub side: String,
}

#[derive(Debug, Clone)]
struct WorkingPin {
    pin_number: String,
    pin_name: String,
    original_name: String,
    side: String,
}

#[derive(Debug, Clone)]
pub struct GeneratedEdif {
    pub edf_path: String,
}

pub fn generate_edif(payload: CreateSymbolPayload) -> CommandResult<GeneratedEdif> {
    let output_dir = PathBuf::from(payload.output_path.trim());
    fs::create_dir_all(&output_dir).map_err(|error| {
        CommandError::new(
            "CREATE_SYMBOL_OUTPUT_DIR_FAILED",
            "Failed to create symbol output directory.",
            error.to_string(),
        )
    })?;

    let unique_pins = dedupe_pin_names(&payload.pins);
    let layout = classify_pins(unique_pins);
    let dimensions = compute_symbol_dimensions(&layout);
    let part_name = sanitize_edif_text(&payload.part_name);
    let package_type = sanitize_edif_text(&payload.package_type);
    let designator = designator_from_package(&package_type);

    let edf_path = output_dir.join(format!("{}.edf", payload.part_name.trim()));
    let cfg_path = output_dir.join("EDI2CAP.CFG");

    let mut edf = String::new();
    let part_ident = edif_identifier(&payload.part_name);
    let timestamp = chrono_like_timestamp();

    let _ = writeln!(edf);
    let _ = writeln!(edf, "(EDIF");
    let _ = writeln!(edf, "  (rename {} \"{}\")", part_ident, part_name);
    let _ = writeln!(edf, "  (EDIFVersion 2 0 0)");
    let _ = writeln!(edf, "  (EDIFLevel 0)");
    let _ = writeln!(edf, "  (keywordMap (keywordLevel 0))");
    let _ = writeln!(edf, "  (status");
    let _ = writeln!(edf, "    (written");
    let _ = writeln!(
        edf,
        "      (timestamp {} {} {} {} {} {})",
        timestamp.0, timestamp.1, timestamp.2, timestamp.3, timestamp.4, timestamp.5
    );
    let _ = writeln!(edf, "      (program \"BoomFlow\"");
    let _ = writeln!(edf, "        (version \"1.0\"))))");
    let _ = writeln!(edf, "  (library");
    let _ = writeln!(edf, "  (rename {} \"{}\")", part_ident, part_name);
    let _ = writeln!(edf, "    (EDIFLevel 0)");
    let _ = writeln!(edf, "    (technology");
    let _ = writeln!(
        edf,
        "      (numberDefinition (scale 1 (e 254 -6) (unit DISTANCE)))"
    );
    let _ = writeln!(edf, "      (userData GRIDRESOLUTION (integer 50 50))");
    let _ = writeln!(
        edf,
        "      (figureGroup DEFAULT (pathWidth 1) (textHeight 10))"
    );
    let _ = writeln!(
        edf,
        "      (figureGroup PROPERTY (pathWidth 1) (textHeight 9))"
    );
    let _ = writeln!(
        edf,
        "      (figureGroup PINNUMBER (pathWidth 1) (textHeight 9))"
    );
    let _ = writeln!(
        edf,
        "      (figureGroup PINNAME (pathWidth 1) (textHeight 9))"
    );
    let _ = writeln!(
        edf,
        "      (figureGroup COMMENT (pathWidth 1) (textHeight 9))"
    );
    let _ = writeln!(edf, "      (figureGroup PIN (pathWidth 1) (textHeight 9))");
    let _ = writeln!(
        edf,
        "      (figureGroup GRAPHIC (pathWidth 1) (textHeight 10))"
    );
    let _ = writeln!(edf, "    )");
    let _ = writeln!(edf, "    (cell");
    let _ = writeln!(edf, "      (rename {} \"{}\")", part_ident, part_name);
    let _ = writeln!(edf, "      (cellType GENERIC)");
    let _ = writeln!(edf, "      (view");
    let _ = writeln!(edf, "        (rename NORMAL \"Normal\")");
    let _ = writeln!(edf, "        (viewType SCHEMATIC)");
    let _ = writeln!(edf, "        (interface");
    let _ = writeln!(edf, "          (designator \"{}\")", designator);
    let _ = writeln!(
        edf,
        "          (property (rename PACKAGENAME \"PackageName\") (string \"{}\"))",
        part_name
    );
    let _ = writeln!(
        edf,
        "          (property (rename ISHETEROGENEOUS \"IsHeterogeneous\") (string \"False\"))"
    );
    let _ = writeln!(
        edf,
        "          (property (rename DEVICESINVIEW \"DevicesInView\") (string \"1\"))"
    );
    let _ = writeln!(
        edf,
        "          (property (rename DEVICESINPACKAGE \"DevicesInPackage\") (string \"1\"))"
    );
    let _ = writeln!(
        edf,
        "          (property (rename DEVICEDESIGNATOR \"DeviceDesignator\") (string \"A\"))"
    );
    let _ = writeln!(
        edf,
        "          (property (rename DEVICENUMBERING \"DeviceNumbering\") (string \"Alpha\"))"
    );
    let _ = writeln!(
        edf,
        "          (property (rename VALUE \"Value\") (string \"Value\"))"
    );

    for (index, pin) in layout.all_pins.iter().enumerate() {
        let pin_ident = edif_identifier(&pin.pin_name);
        let pin_name = sanitize_edif_text(&pin.pin_name);
        let pin_number = sanitize_edif_text(&pin.pin_number);
        let _ = writeln!(edf, "          (port");
        let _ = writeln!(edf, "            (rename {} \"{}\")", pin_ident, pin_name);
        let _ = writeln!(edf, "            (designator \"{}\")", pin_number);
        let _ = writeln!(
            edf,
            "            (property (rename ORDER \"Order\") (string \"{}\") (owner \"OrCAD\"))",
            index
        );
        let _ = writeln!(edf, "          )");
    }

    let _ = writeln!(edf, "          (symbol");

    let left_total_span = span_for_count(layout.left_pins.len());
    let right_total_span = span_for_count(layout.right_pins.len());
    let top_total_span = span_for_count(layout.top_pins.len());
    let bottom_total_span = span_for_count(layout.bottom_pins.len());

    let left_start_y = -((dimensions.body_height - left_total_span) / 2);
    let right_start_y = -((dimensions.body_height - right_total_span) / 2);
    let top_start_x = (dimensions.body_width - top_total_span) / 2;
    let bottom_start_x = (dimensions.body_width - bottom_total_span) / 2;

    let mut y_pos = left_start_y;
    for pin in &layout.left_pins {
        let pin_ident = edif_identifier(&pin.pin_name);
        let _ = writeln!(edf, "            (portImplementation");
        let _ = writeln!(edf, "              (name {} (display PINNAME))", pin_ident);
        let _ = writeln!(
            edf,
            "              (keywordDisplay DESIGNATOR (display PINNUMBER))"
        );
        let _ = writeln!(
            edf,
            "              (figure PIN (path (pointList (pt {} {}) (pt 0 {}))))",
            -PIN_STUB, y_pos, y_pos
        );
        let _ = writeln!(
            edf,
            "              (connectLocation (figure GRAPHIC (dot (pt {} {}))))",
            -PIN_STUB, y_pos
        );
        let _ = writeln!(edf, "            )");
        y_pos -= PIN_SPACING;
    }

    y_pos = right_start_y - right_total_span;
    for pin in &layout.right_pins {
        let pin_ident = edif_identifier(&pin.pin_name);
        let right_edge = dimensions.body_width;
        let right_connect = dimensions.body_width + PIN_STUB;
        let _ = writeln!(edf, "            (portImplementation");
        let _ = writeln!(edf, "              (name {} (display PINNAME))", pin_ident);
        let _ = writeln!(
            edf,
            "              (keywordDisplay DESIGNATOR (display PINNUMBER))"
        );
        let _ = writeln!(
            edf,
            "              (figure PIN (path (pointList (pt {} {}) (pt {} {}))))",
            right_edge, y_pos, right_connect, y_pos
        );
        let _ = writeln!(
            edf,
            "              (connectLocation (figure GRAPHIC (dot (pt {} {}))))",
            right_connect, y_pos
        );
        let _ = writeln!(edf, "            )");
        y_pos += PIN_SPACING;
    }

    let mut x_pos = top_start_x + top_total_span;
    for pin in &layout.top_pins {
        let pin_ident = edif_identifier(&pin.pin_name);
        let _ = writeln!(edf, "            (portImplementation");
        let _ = writeln!(edf, "              (name {} (display PINNAME))", pin_ident);
        let _ = writeln!(
            edf,
            "              (keywordDisplay DESIGNATOR (display PINNUMBER))"
        );
        let _ = writeln!(
            edf,
            "              (figure PIN (path (pointList (pt {} {}) (pt {} 0))))",
            x_pos, PIN_STUB, x_pos
        );
        let _ = writeln!(
            edf,
            "              (connectLocation (figure GRAPHIC (dot (pt {} {}))))",
            x_pos, PIN_STUB
        );
        let _ = writeln!(edf, "            )");
        x_pos -= PIN_SPACING;
    }

    x_pos = bottom_start_x;
    for pin in &layout.bottom_pins {
        let pin_ident = edif_identifier(&pin.pin_name);
        let bottom_edge = -dimensions.body_height;
        let bottom_connect = -(dimensions.body_height + PIN_STUB);
        let _ = writeln!(edf, "            (portImplementation");
        let _ = writeln!(edf, "              (name {} (display PINNAME))", pin_ident);
        let _ = writeln!(
            edf,
            "              (keywordDisplay DESIGNATOR (display PINNUMBER))"
        );
        let _ = writeln!(
            edf,
            "              (figure PIN (path (pointList (pt {} {}) (pt {} {}))))",
            x_pos, bottom_connect, x_pos, bottom_edge
        );
        let _ = writeln!(
            edf,
            "              (connectLocation (figure GRAPHIC (dot (pt {} {}))))",
            x_pos, bottom_connect
        );
        let _ = writeln!(edf, "            )");
        x_pos += PIN_SPACING;
    }

    let body_bottom = -dimensions.body_height;
    let _ = writeln!(edf, "            (figure GRAPHIC");
    let _ = writeln!(edf, "              (path");
    let _ = writeln!(edf, "                (pointList");
    let _ = writeln!(edf, "                  (pt 0 0)");
    let _ = writeln!(edf, "                  (pt {} 0)", dimensions.body_width);
    let _ = writeln!(
        edf,
        "                  (pt {} {})",
        dimensions.body_width, body_bottom
    );
    let _ = writeln!(edf, "                  (pt 0 {})", body_bottom);
    let _ = writeln!(edf, "                  (pt 0 0)");
    let _ = writeln!(edf, "                )");
    let _ = writeln!(edf, "              )");
    let _ = writeln!(edf, "            )");

    let label_x = dimensions.body_width + 2;
    let _ = writeln!(
        edf,
        "            (keywordDisplay DESIGNATOR (display PROPERTY (justify LOWERLEFT) (orientation R0) (origin (pt {} 2))))",
        label_x
    );
    let _ = writeln!(
        edf,
        "            (propertyDisplay &VALUE (display PROPERTY (justify LOWERLEFT) (orientation R0) (origin (pt {} -8))))",
        label_x
    );

    let _ = writeln!(edf, "          )");
    let _ = writeln!(edf, "        )");
    let _ = writeln!(edf, "      )");
    let _ = writeln!(edf, "    )");
    let _ = writeln!(edf, "  )");
    let _ = writeln!(edf, ")");

    fs::write(&edf_path, edf).map_err(|error| {
        CommandError::new(
            "CREATE_SYMBOL_WRITE_FAILED",
            "Failed to write EDIF symbol file.",
            error.to_string(),
        )
    })?;

    fs::write(&cfg_path, edi2cap_config()).map_err(|error| {
        CommandError::new(
            "CREATE_SYMBOL_CONFIG_WRITE_FAILED",
            "Failed to write EDI2CAP configuration file.",
            error.to_string(),
        )
    })?;

    Ok(GeneratedEdif {
        edf_path: normalize_output_path(&edf_path),
    })
}

#[derive(Debug, Clone)]
struct PinLayout {
    all_pins: Vec<WorkingPin>,
    left_pins: Vec<WorkingPin>,
    right_pins: Vec<WorkingPin>,
    top_pins: Vec<WorkingPin>,
    bottom_pins: Vec<WorkingPin>,
}

#[derive(Debug, Clone)]
struct SymbolDimensions {
    body_width: i32,
    body_height: i32,
}

fn dedupe_pin_names(pins: &[CreateSymbolPin]) -> Vec<WorkingPin> {
    let mut counts = BTreeMap::<String, usize>::new();
    let mut working = Vec::with_capacity(pins.len());

    for pin in pins {
        let original_name = fallback_pin_name(pin);
        *counts.entry(original_name.clone()).or_default() += 1;
        working.push(WorkingPin {
            pin_number: pin.pin_number.trim().to_string(),
            pin_name: original_name.clone(),
            original_name,
            side: normalize_side(&pin.side).to_string(),
        });
    }

    let mut indices = BTreeMap::<String, usize>::new();
    for pin in &mut working {
        if counts.get(&pin.original_name).copied().unwrap_or_default() > 1 {
            let next = indices.entry(pin.original_name.clone()).or_default();
            *next += 1;
            pin.pin_name = format!("{}_{}", pin.original_name, *next);
        }
    }

    working
}

fn classify_pins(mut pins: Vec<WorkingPin>) -> PinLayout {
    let has_four_sides = pins.iter().any(|pin| pin.side == "top")
        && pins.iter().any(|pin| pin.side == "bottom")
        && pins.iter().any(|pin| pin.side == "left")
        && pins.iter().any(|pin| pin.side == "right");

    let mut left_pins = Vec::new();
    let mut right_pins = Vec::new();
    let mut top_pins = Vec::new();
    let mut bottom_pins = Vec::new();

    if has_four_sides {
        pins.sort_by_key(|pin| pin.pin_number.parse::<i32>().unwrap_or_default());
        let total = pins.len();
        let per_side = total / 4;
        let remainder = total.saturating_sub(per_side * 4);
        let left_count = per_side + usize::from(remainder > 0);
        let bottom_count = per_side + usize::from(remainder > 1);
        let right_count = per_side + usize::from(remainder > 2);
        let top_count = per_side;

        for (index, mut pin) in pins.iter().cloned().enumerate() {
            if index < left_count {
                pin.side = "left".to_string();
                left_pins.push(pin);
            } else if index < left_count + bottom_count {
                pin.side = "bottom".to_string();
                bottom_pins.push(pin);
            } else if index < left_count + bottom_count + right_count {
                pin.side = "right".to_string();
                right_pins.push(pin);
            } else if index < left_count + bottom_count + right_count + top_count {
                pin.side = "top".to_string();
                top_pins.push(pin);
            }
        }
    } else {
        for pin in &pins {
            match pin.side.as_str() {
                "right" => right_pins.push(pin.clone()),
                "top" => top_pins.push(pin.clone()),
                "bottom" => bottom_pins.push(pin.clone()),
                _ => left_pins.push(pin.clone()),
            }
        }
    }

    PinLayout {
        all_pins: pins,
        left_pins,
        right_pins,
        top_pins,
        bottom_pins,
    }
}

fn compute_symbol_dimensions(layout: &PinLayout) -> SymbolDimensions {
    let max_vertical = layout.left_pins.len().max(layout.right_pins.len()) as i32;
    let max_horizontal = layout.top_pins.len().max(layout.bottom_pins.len()) as i32;
    let is_quad = !layout.top_pins.is_empty() || !layout.bottom_pins.is_empty();

    let max_left_name = max_name_length(&layout.left_pins);
    let max_right_name = max_name_length(&layout.right_pins);
    let max_top_name = max_name_length(&layout.top_pins);
    let max_bottom_name = max_name_length(&layout.bottom_pins);

    let name_based_width = if !layout.left_pins.is_empty() && !layout.right_pins.is_empty() {
        (max_left_name + max_right_name + 4) * CHAR_WIDTH
    } else if !layout.left_pins.is_empty() {
        (max_left_name + 2) * CHAR_WIDTH
    } else if !layout.right_pins.is_empty() {
        (max_right_name + 2) * CHAR_WIDTH
    } else {
        0
    };

    let horizontal_pin_span = (max_horizontal + 1) * PIN_SPACING;
    let top_bottom_name_height = if is_quad {
        max_top_name.max(max_bottom_name) * CHAR_WIDTH
    } else {
        0
    };
    let vertical_pin_span = (max_vertical + 1) * PIN_SPACING;

    let mut body_width = horizontal_pin_span.max(name_based_width).max(MIN_BODY_SIZE);
    let mut body_height = vertical_pin_span.max(MIN_BODY_SIZE);

    if is_quad {
        body_height = body_height.max(vertical_pin_span + top_bottom_name_height * 2);
        let max_dim = body_width.max(body_height);
        body_width = max_dim;
        body_height = max_dim;
    }

    SymbolDimensions {
        body_width: round_up_grid(body_width, PIN_SPACING),
        body_height: round_up_grid(body_height, PIN_SPACING),
    }
}

fn fallback_pin_name(pin: &CreateSymbolPin) -> String {
    let name = pin.pin_name.trim();
    if !name.is_empty() {
        return name.to_string();
    }
    let number = pin.pin_number.trim();
    if !number.is_empty() {
        return number.to_string();
    }
    "P".to_string()
}

fn normalize_side(side: &str) -> &'static str {
    match side.trim().to_ascii_lowercase().as_str() {
        "right" => "right",
        "top" => "top",
        "bottom" => "bottom",
        _ => "left",
    }
}

fn max_name_length(pins: &[WorkingPin]) -> i32 {
    pins.iter()
        .map(|pin| pin.pin_name.chars().count() as i32)
        .max()
        .unwrap_or_default()
}

fn span_for_count(count: usize) -> i32 {
    count.saturating_sub(1) as i32 * PIN_SPACING
}

fn round_up_grid(value: i32, grid: i32) -> i32 {
    ((value + grid - 1) / grid) * grid
}

fn edif_identifier(name: &str) -> String {
    let mut safe = String::from("&");
    for ch in name.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' {
            safe.push(ch);
        } else {
            safe.push('M');
        }
    }
    if safe.len() == 1 {
        safe.push('P');
    }
    safe
}

fn sanitize_edif_text(value: &str) -> String {
    value.trim().replace(['\r', '\n'], " ").replace('"', "'")
}

fn designator_from_package(package_type: &str) -> &'static str {
    let upper = package_type.trim().to_ascii_uppercase();
    if upper.starts_with("RES") {
        "R"
    } else if upper.starts_with("CAP") {
        "C"
    } else if upper.starts_with("IND") {
        "L"
    } else if upper.starts_with("DIO") || upper.starts_with("LED") {
        "D"
    } else if upper.starts_with("TRAN") || upper.starts_with("FET") || upper.starts_with("MOS") {
        "Q"
    } else if upper.starts_with("CON") {
        "J"
    } else {
        "IC"
    }
}

fn normalize_output_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn edi2cap_config() -> &'static str {
    ";>------- Configuration parameters: -------<\n\
;>------Check EDIF2CAP.PDF for details ----<\n\
\n\
[OrCAD Writer]\n\
\n\
SuppressWarnings = 0\n\
ConvertOnlyLibs = 0\n\
UnitMeasurement = default\n\
PinToPin = 0\n\
Grid = 0\n\
EnableOffgridObjects = 0\n\
GenerateIniFile = 1\n\
OrcadConventions = 1\n\
UseDesignatorsForPackaging = 1\n\
DesignatorsEndOnLetters = 0\n\
DesignatorsSameInHierarchy = 1\n\
GeneratePinNumbers = 0\n\
GeneratePortSymbols = 1\n\
GenerateOffPageConnectors = 0\n\
GenerationVisible = 1\n\
CaptureLibsWithUserPackages = \"\"\n\
SystemNetNamePrefix = \"\"\n\
BackgroundTextScale = 0.8\n\
DefaultNetNameScale = 0.3\n\
StandardPageSize = 0\n\
EliminatePageText = 0\n\
SmashTitleBlock = 0\n\
PinDisplayStyle = orcad\n\
TopView = \"\"\n\
ComponentsMode = 0\n\
ReplacePartWithNoPinsWithTitleBlock = 0\n\
ChangeBusBaseThatEndsOnDigit = 0\n\
ProcessBackAnnotation = 1\n\
\n\
[Mapper]\n"
}

fn chrono_like_timestamp() -> (u32, u32, u32, u32, u32, u32) {
    use std::time::{SystemTime, UNIX_EPOCH};

    fn is_leap(year: i32) -> bool {
        (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
    }

    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let seconds_in_day = 24 * 60 * 60;
    let mut days = now.div_euclid(seconds_in_day);
    let mut remainder = now.rem_euclid(seconds_in_day);

    let hour = (remainder / 3600) as u32;
    remainder %= 3600;
    let minute = (remainder / 60) as u32;
    let second = (remainder % 60) as u32;

    let mut year = 1970;
    loop {
        let year_days = if is_leap(year) { 366 } else { 365 };
        if days < year_days {
            break;
        }
        days -= year_days;
        year += 1;
    }

    let month_lengths = if is_leap(year) {
        [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    } else {
        [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    };

    let mut month = 1;
    for month_days in month_lengths {
        if days < month_days {
            break;
        }
        days -= month_days;
        month += 1;
    }

    (
        year as u32,
        month as u32,
        (days + 1) as u32,
        hour,
        minute,
        second,
    )
}
