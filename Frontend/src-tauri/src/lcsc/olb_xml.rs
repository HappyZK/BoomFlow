use std::fmt::Write as _;

use super::ir::{LcscComponentIr, SymbolGraphic, SymbolPinIr, SymbolUnitIr};

/// Renders one or more LCSC components into an OrCAD Capture Library XML document
/// strictly compliant with `<CDSROOT>/tools/capture/tclscripts/capDB/olb.xsd`.
pub fn generate_olb_xml(
    lib_name_attr: &str,
    xsd_path: &str,
    components: &[&LcscComponentIr],
) -> String {
    let mut xml = String::with_capacity(components.len() * 4096 + 2048);

    let _ = writeln!(xml, r#"<?xml version="1.0" encoding="UTF-8" standalone="no" ?>"#);
    if xsd_path.trim().is_empty() {
        let _ = writeln!(
            xml,
            r#"<Lib xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">"#
        );
    } else {
        let _ = writeln!(
            xml,
            r#"<Lib xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="{}">"#,
            xml_escape(xsd_path)
        );
    }

    let _ = writeln!(xml, r#"  <Defn name="{}"/>"#, xml_escape(lib_name_attr));
    write_default_values(&mut xml);

    let now_ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(1_700_000_000);

    for comp in components {
        write_package(&mut xml, comp, now_ts);
    }

    let _ = writeln!(xml, "</Lib>");
    xml
}

fn write_default_values(xml: &mut String) {
    let _ = writeln!(xml, "  <DefaultValues>");
    let _ = writeln!(xml, "    <Defn/>");
    for idx in 0..24 {
        let (height, width) = if idx == 3 || idx == 4 || idx >= 17 {
            (8, 0)
        } else {
            (-9, 4)
        };
        let _ = writeln!(xml, "    <DefaultFont>");
        let _ = writeln!(
            xml,
            r#"      <Defn charset="0" escapement="0" height="{height}" index="{idx}" italic="0" name="Arial" orientation="0" weight="400" width="{width}"/>"#
        );
        let _ = writeln!(xml, "    </DefaultFont>");
    }
    let _ = writeln!(xml, "    <DefaultPageRec>");
    let _ = writeln!(
        xml,
        r#"      <Defn ANSIGridRefs="1" BorderDisplayed="1" BorderPrinted="1" GridRefDisplayed="1" GridRefPrinted="1" HorizontalLabelCount="5" HorizontalLabelIsAscending="1" HorizontalLabelIsChar="1" HorizontalLabelWidth="100" IsMetric="0" PinToPin="100" TitleBlockDisplayed="1" TitleBlockPrinted="1" VerticalLabelCount="4" VerticalLabelIsAscending="0" VerticalLabelIsChar="0" VerticalLabelWidth="100"/>"#
    );
    let _ = writeln!(xml, "    </DefaultPageRec>");
    let _ = writeln!(xml, "    <DefaultPlacedInstIsPrimitive><Defn val=\"0\"/></DefaultPlacedInstIsPrimitive>");
    let _ = writeln!(xml, "    <DefaultDrawnInstIsPrimitive><Defn val=\"0\"/></DefaultDrawnInstIsPrimitive>");
    for i in 1..=8 {
        let _ = writeln!(
            xml,
            r#"    <DefaultPartFieldMapping><Defn index="{i}" val="{i}TH PART FIELD"/></DefaultPartFieldMapping>"#
        );
    }
    let _ = writeln!(xml, "  </DefaultValues>");
}

fn write_package(xml: &mut String, comp: &LcscComponentIr, timestamp: u64) {
    let is_homogeneous = if comp.symbol.units.len() <= 1 { 1 } else { 0 };
    let pkg_name = xml_escape(&comp.symbol_name);
    let fp_name = xml_escape(&comp.footprint_name);
    let refdes = xml_escape(&comp.refdes_prefix);

    let _ = writeln!(xml, "  <Package>");
    let _ = writeln!(
        xml,
        r#"    <Defn alphabeticNumbering="2" isHomogeneous="{is_homogeneous}" name="{pkg_name}" pcbFootprint="{fp_name}" pcbLib="" refdesPrefix="{refdes}" timestamp="{timestamp}" timezone="0"/>"#
    );

    let unit_count = comp.symbol.units.len();
    for unit in &comp.symbol.units {
        let cell_name = if unit_count <= 1 {
            comp.symbol_name.clone()
        } else {
            format!("{}_{}", comp.symbol_name, unit.unit_label)
        };
        write_lib_part(xml, comp, unit, &cell_name);
    }

    let _ = writeln!(xml, "  </Package>");
}

fn write_lib_part(
    xml: &mut String,
    comp: &LcscComponentIr,
    unit: &SymbolUnitIr,
    cell_name: &str,
) {
    let [bx1, by1, bx2, by2] = unit.bbox_mil10;
    let ref_y = by1 - 15;
    let val_y = by2 + 15;

    let _ = writeln!(xml, "    <LibPart>");
    let _ = writeln!(xml, r#"      <Defn CellName="{}"/>"#, xml_escape(cell_name));
    let _ = writeln!(xml, "      <NormalView>");
    let _ = writeln!(xml, r#"        <Defn suffix=".Normal"/>"#);

    write_display_prop(xml, "Part Reference", bx1, ref_y, 1);
    write_display_prop(xml, "Value", bx1, val_y, 1);

    // Rich component metadata properties for Capture BOM & CIS workflows
    write_user_prop(xml, "LCSC", &comp.lcsc_code);
    write_user_prop(xml, "MPN", &comp.mpn);
    write_user_prop(xml, "Manufacturer", &comp.manufacturer);
    write_user_prop(xml, "PCB Footprint", &comp.footprint_name);
    write_user_prop(xml, "Datasheet", &comp.datasheet_url);
    write_user_prop(xml, "Description", &comp.description);
    write_user_prop(xml, "Source", "JLCEDA/EasyEDA");

    let _ = writeln!(xml, r#"        <SymbolColor><Defn val="48"/></SymbolColor>"#);
    let _ = writeln!(
        xml,
        r#"        <SymbolBBox><Defn x1="{bx1}" x2="{bx2}" y1="{by1}" y2="{by2}"/></SymbolBBox>"#
    );
    let _ = writeln!(xml, r#"        <IsPinNumbersVisible><Defn val="1"/></IsPinNumbersVisible>"#);
    let _ = writeln!(xml, r#"        <IsPinNamesRotated><Defn val="1"/></IsPinNamesRotated>"#);
    let _ = writeln!(xml, r#"        <IsPinNamesVisible><Defn val="1"/></IsPinNamesVisible>"#);
    let _ = writeln!(xml, r#"        <ContentsLibName><Defn name=""/></ContentsLibName>"#);
    let _ = writeln!(xml, r#"        <ContentsViewName><Defn name=""/></ContentsViewName>"#);
    let _ = writeln!(xml, r#"        <ContentsViewType><Defn type="0"/></ContentsViewType>"#);
    let _ = writeln!(
        xml,
        r#"        <PartValue><Defn name="{}"/></PartValue>"#,
        xml_escape(&comp.mpn)
    );
    let _ = writeln!(
        xml,
        r#"        <Reference><Defn name="{}"/></Reference>"#,
        xml_escape(&comp.refdes_prefix)
    );

    // Vector body graphics
    for graphic in &unit.graphics {
        write_symbol_graphic(xml, graphic);
    }

    // Pins
    for (pos, pin) in unit.pins.iter().enumerate() {
        write_symbol_pin(xml, pin, pos);
    }

    let _ = writeln!(xml, "      </NormalView>");

    // PhysicalPart pin number mapping
    let _ = writeln!(xml, "      <PhysicalPart>");
    let _ = writeln!(xml, "        <Defn/>");
    for (pos, pin) in unit.pins.iter().enumerate() {
        let _ = writeln!(
            xml,
            r#"        <PinNumber><Defn number="{}" position="{pos}"/></PinNumber>"#,
            xml_escape(&pin.number)
        );
    }
    let _ = writeln!(xml, "      </PhysicalPart>");
    let _ = writeln!(xml, "    </LibPart>");
}

fn write_display_prop(xml: &mut String, name: &str, x: i32, y: i32, disp_val: i32) {
    let _ = writeln!(xml, "        <SymbolDisplayProp>");
    let _ = writeln!(
        xml,
        r#"          <Defn locX="{x}" locY="{y}" name="{}" rotation="0" textJustification="0"/>"#,
        xml_escape(name)
    );
    let _ = writeln!(
        xml,
        r#"          <PropFont><Defn charset="0" escapement="0" height="-9" italic="0" name="Arial" orientation="0" weight="400" width="4"/></PropFont>"#
    );
    let _ = writeln!(xml, r#"          <PropColor><Defn val="48"/></PropColor>"#);
    let _ = writeln!(
        xml,
        r#"          <PropDispType><Defn ValueIfValueExist="0" val="{disp_val}"/></PropDispType>"#
    );
    let _ = writeln!(xml, "        </SymbolDisplayProp>");
}

fn write_user_prop(xml: &mut String, name: &str, val: &str) {
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return;
    }
    let _ = writeln!(
        xml,
        r#"        <SymbolUserProp><Defn name="{}" val="{}"/></SymbolUserProp>"#,
        xml_escape(name),
        xml_escape(trimmed)
    );
}

fn write_symbol_graphic(xml: &mut String, graphic: &SymbolGraphic) {
    match graphic {
        SymbolGraphic::Rect {
            x1,
            y1,
            x2,
            y2,
            filled: _,
        } => {
            // OrCAD Capture olb.xsd DboGraphicObject::FillStyleT: 0 = Solid, 1 = None (Hollow).
            // Always keep schematic body rectangles hollow (None) so dark-blue solid fill never obscures pin names.
            let _ = writeln!(
                xml,
                r#"        <Rect><Defn fillStyle="1" hatchStyle="0" lineStyle="0" lineWidth="0" x1="{x1}" x2="{x2}" y1="{y1}" y2="{y2}"/></Rect>"#
            );
        }
        SymbolGraphic::Line { x1, y1, x2, y2 } => {
            let _ = writeln!(
                xml,
                r#"        <Line><Defn lineStyle="0" lineWidth="0" x1="{x1}" x2="{x2}" y1="{y1}" y2="{y2}"/></Line>"#
            );
        }
        SymbolGraphic::Polyline { points } => {
            if points.len() < 2 {
                return;
            }
            let _ = writeln!(xml, "        <Polyline>");
            let _ = writeln!(xml, r#"          <Defn lineStyle="0" lineWidth="0"/>"#);
            for p in points {
                let _ = writeln!(
                    xml,
                    r#"          <PolylinePoint><Defn x="{}" y="{}"/></PolylinePoint>"#,
                    p[0], p[1]
                );
            }
            let _ = writeln!(xml, "        </Polyline>");
        }
        SymbolGraphic::Polygon { points, filled } => {
            if points.len() < 3 {
                return;
            }
            // OrCAD Capture olb.xsd: 0 = Solid, 1 = None (Hollow)
            let fill_style = if *filled { 0 } else { 1 };
            let _ = writeln!(xml, "        <Polygon>");
            let _ = writeln!(
                xml,
                r#"          <Defn fillStyle="{fill_style}" hatchStyle="0" lineStyle="0" lineWidth="0"/>"#
            );
            for p in points {
                let _ = writeln!(
                    xml,
                    r#"          <PolygonPoint><Defn x="{}" y="{}"/></PolygonPoint>"#,
                    p[0], p[1]
                );
            }
            let _ = writeln!(xml, "        </Polygon>");
        }
        SymbolGraphic::Ellipse {
            x1,
            y1,
            x2,
            y2,
            filled,
        } => {
            // OrCAD Capture olb.xsd: 0 = Solid, 1 = None (Hollow)
            let fill_style = if *filled { 0 } else { 1 };
            let _ = writeln!(
                xml,
                r#"        <Ellipse><Defn fillStyle="{fill_style}" hatchStyle="0" lineStyle="0" lineWidth="0" x1="{x1}" x2="{x2}" y1="{y1}" y2="{y2}"/></Ellipse>"#
            );
        }
        SymbolGraphic::Text { x, y, text } => {
            let w = (text.chars().count() as i32 * 6).max(20);
            let _ = writeln!(xml, "        <CommentText>");
            let _ = writeln!(
                xml,
                r#"          <Defn locX="{x}" locY="{y}" name="{}" textJustification="0" x1="{x}" x2="{}" y1="{}" y2="{y}"/>"#,
                xml_escape(text),
                x + w,
                y - 10
            );
            let _ = writeln!(
                xml,
                r#"          <TextFont><Defn charset="0" escapement="0" height="-9" italic="0" name="Arial" orientation="0" weight="400" width="4"/></TextFont>"#
            );
            let _ = writeln!(xml, "        </CommentText>");
        }
    }
}

fn write_symbol_pin(xml: &mut String, pin: &SymbolPinIr, position: usize) {
    let dx = (pin.hot_x - pin.start_x).abs();
    let dy = (pin.hot_y - pin.start_y).abs();
    let is_long = if dx.max(dy) >= 25 { 1 } else { 0 };
    let vis = if pin.visible { 1 } else { 0 };
    let clk = if pin.is_clock { 1 } else { 0 };
    let dot = if pin.is_inverted { 1 } else { 0 };
    let num_vis = if pin.number_visible { 1 } else { 0 };

    let _ = writeln!(xml, "        <SymbolPinScalar>");
    let _ = writeln!(
        xml,
        r#"          <Defn hotptX="{}" hotptY="{}" name="{}" position="{position}" startX="{}" startY="{}" type="{}" visible="{vis}"/>"#,
        pin.hot_x,
        pin.hot_y,
        xml_escape(&pin.name),
        pin.start_x,
        pin.start_y,
        pin.electrical_type
    );
    let _ = writeln!(xml, r#"          <IsLong><Defn val="{is_long}"/></IsLong>"#);
    let _ = writeln!(xml, r#"          <IsClock><Defn val="{clk}"/></IsClock>"#);
    let _ = writeln!(xml, r#"          <IsDot><Defn val="{dot}"/></IsDot>"#);
    let _ = writeln!(xml, r#"          <IsLeftPointing><Defn val="0"/></IsLeftPointing>"#);
    let _ = writeln!(xml, r#"          <IsRightPointing><Defn val="0"/></IsRightPointing>"#);
    let _ = writeln!(xml, r#"          <IsNetStyle><Defn val="0"/></IsNetStyle>"#);
    let _ = writeln!(xml, r#"          <IsNoConnect><Defn val="0"/></IsNoConnect>"#);
    let _ = writeln!(xml, r#"          <IsGlobal><Defn val="0"/></IsGlobal>"#);
    let _ = writeln!(xml, r#"          <IsNumberVisible><Defn val="{num_vis}"/></IsNumberVisible>"#);
    let _ = writeln!(
        xml,
        r#"          <PinUserProp><Defn name="Order" val="{position}"/></PinUserProp>"#
    );
    let _ = writeln!(xml, "        </SymbolPinScalar>");
}

fn xml_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&apos;"),
            c if c.is_control() && c != '\t' => out.push(' '),
            c => out.push(c),
        }
    }
    out
}
