//! Brush/lasso constraints in normalized original image space. No model weights.
use crate::{
    correction::{self, Stroke},
    foreground,
    raster::ImageData,
};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

#[derive(Clone, Deserialize, Serialize)]
pub struct Mark {
    pub keep: bool,
    pub radius: f32,
    pub points: Vec<[f32; 2]>,
    #[serde(default)]
    pub lasso: bool,
}

fn validate(marks: &[Mark]) -> Result<(), String> {
    if marks.len() > 512 || marks.iter().map(|m| m.points.len()).sum::<usize>() > 50000 {
        return Err("主体标记过多，请撤销部分笔画".into());
    }
    for m in marks {
        correction::validate(&[Stroke {
            keep: m.keep,
            radius: m.radius,
            points: m.points.clone(),
        }])?;
        if m.lasso && m.points.len() < 3 {
            return Err("圈选至少需要三个点".into());
        }
    }
    Ok(())
}

/// Positive brush strokes pick one complete connected object, not the painted
/// pixels. Candidate coverage is pre-largest semantic coverage, or native alpha /
/// plain-background coverage. Colour never changes source pixels or final ink.
pub fn pick_subject(
    image: &ImageData,
    candidates: Option<&[u8]>,
    marks: &[Mark],
) -> Result<Vec<u8>, String> {
    let seeds = subject_seeds(image, marks)?;
    let n = image.w * image.h;
    if image.rgba.len() != n * 4 || candidates.is_some_and(|c| c.len() != n) {
        return Err("主体候选尺寸无效".into());
    }
    if !seeds.iter().any(|&v| v != 0) {
        return Err("请在目标物体内部画一笔".into());
    }
    let native;
    let candidates = if let Some(c) = candidates { c } else {
        native = crate::coverage::extract(
            image, &vec![0; n], &crate::raster::MaskOptions::default(),
        );
        &native
    };
    if let Some(selected) = pick_component(image, candidates, &seeds) {
        return Ok(selected);
    }
    // A saliency model may omit a smaller object entirely. User colour seeds
    // offer a bounded graph-cut fallback; never silently return the largest one.
    // Erasers affect only seed ink, never label source pixels as background.
    let labels: Vec<_> = seeds.iter().map(|&v| if v == 0 { 2 } else { 1 }).collect();
    let expanded = foreground::from_marks(image, &labels)?;
    pick_component(image, &expanded, &seeds)
        .ok_or_else(|| "未识别到标记物体，请在物体内部重新画一笔".into())
}

fn subject_seeds(image: &ImageData, marks: &[Mark]) -> Result<Vec<u8>, String> {
    validate(marks)?;
    crate::raster::validate_dimensions(image.w, image.h)?;
    if image.rgba.len() != image.w * image.h * 4 || marks.iter().any(|m| m.lasso || m.points.is_empty()) {
        return Err("请在目标物体内部画一笔".into());
    }
    let mut seeds = vec![0; image.w * image.h];
    for m in marks {
        correction::apply(&mut seeds, image.w, image.h, &[Stroke {
            keep: m.keep, radius: m.radius, points: m.points.clone(),
        }]);
    }
    for (seed, p) in seeds.iter_mut().zip(image.rgba.chunks_exact(4)) {
        if p[3] == 0 { *seed = 0; }
    }
    Ok(seeds)
}

pub fn has_subject_marks(image: &ImageData, marks: &[Mark]) -> Result<bool, String> {
    Ok(subject_seeds(image, marks)?.iter().any(|&v| v != 0))
}

pub fn pick_subject_excluding(image: &ImageData, candidates: Option<&[u8]>, marks: &[Mark], excluded: &[Mark]) -> Result<Vec<u8>, String> {
    let selected=pick_subject(image,candidates,marks)?;
    exclude_from_subject(image,selected,marks,excluded)
}

pub fn exclude_from_subject(image: &ImageData, selected: Vec<u8>, marks: &[Mark], excluded: &[Mark]) -> Result<Vec<u8>, String> {
    if excluded.is_empty() {return Ok(selected);}
    let seeds=subject_seeds(image,marks)?;
    let unwanted=subject_seeds(image,excluded)?;
    if !selected.iter().zip(&unwanted).any(|(&a,&b)|a!=0&&b!=0) {return Ok(selected);}
    let partition=crate::seed_partition::partition(image,&selected,&seeds,&unwanted)?;
    pick_component(image,&partition,&seeds).ok_or_else(||"排除后未找到目标，请调整主体或排除标记".into())
}

fn pick_component(image: &ImageData, candidates: &[u8], seeds: &[u8]) -> Option<Vec<u8>> {
    let (w, h) = (image.w, image.h);
    let mut seen = vec![false; w * h];
    let mut queue = Vec::<usize>::new();
    let mut selected = Vec::new();
    let mut best_hits = 0;
    for start in 0..seen.len() {
        if seen[start] || candidates[start] == 0 || image.rgba[start * 4 + 3] == 0 { continue; }
        queue.clear();queue.push(start);seen[start] = true;
        let mut cursor = 0;
        let mut hits = 0;
        while cursor < queue.len() {
            let i = queue[cursor];cursor += 1;
            hits += usize::from(seeds[i] != 0);
            let (x, y) = (i % w, i / w);
            for yy in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for xx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = yy * w + xx;
                    if !seen[j] && candidates[j] != 0 && image.rgba[j * 4 + 3] != 0 {
                        seen[j] = true;queue.push(j);
                    }
                }
            }
        }
        if hits > best_hits {
            best_hits = hits;
            selected.clone_from(&queue);
        }
    }
    if best_hits == 0 { return None; }
    let mut coverage = vec![0; w * h];
    for i in selected { coverage[i] = 1; }
    Some(coverage)
}

// Scanline fill has a bounded number of edges and visits only the polygon rows.
fn fill(mask: &mut [u8], w: usize, h: usize, points: &[[f32; 2]], value: u8) -> Result<(), String> {
    if h.saturating_mul(points.len()) > 30_000_000 {
        return Err("圈选边界过于复杂，请减少拐点".into());
    }
    let mut intersections = Vec::with_capacity(points.len());
    for y in 0..h {
        let py = (y as f64 + 0.5) / h as f64;
        intersections.clear();
        for i in 0..points.len() {
            let a = points[i];
            let b = points[(i + 1) % points.len()];
            let (ay, by) = (f64::from(a[1]), f64::from(b[1]));
            if (ay > py) != (by > py) {
                intersections.push(
                    (f64::from(a[0]) + (py - ay) / (by - ay) * f64::from(b[0] - a[0])) * w as f64,
                );
            }
        }
        intersections.sort_unstable_by(f64::total_cmp);
        for pair in intersections.chunks_exact(2) {
            let start = (pair[0] - 0.5).ceil().clamp(0., w as f64) as usize;
            let end = (pair[1] - 0.5).ceil().clamp(0., w as f64) as usize;
            mask[y * w + start..y * w + end].fill(value);
        }
    }
    Ok(())
}

/// Exact selection: positive strokes/closed lassos define the allowed pixels.
/// Negative marks erase; later marks win. With only negative marks the source
/// starts selected. No colour inference or connected-region expansion occurs.
pub fn extract(image: &ImageData, marks: &[Mark]) -> Result<Vec<u8>, String> {
    validate(marks)?;
    crate::raster::validate_dimensions(image.w, image.h)?;
    if image.rgba.len() != image.w * image.h * 4 {
        return Err("图片像素长度不正确".into());
    }
    let mut coverage = vec![u8::from(!marks.iter().any(|m| m.keep)); image.w * image.h];
    for m in marks {
        if m.lasso {
            fill(&mut coverage, image.w, image.h, &m.points, u8::from(m.keep))?;
        } else {
            correction::apply(
                &mut coverage,
                image.w,
                image.h,
                &[Stroke {
                    keep: m.keep,
                    radius: m.radius,
                    points: m.points.clone(),
                }],
            );
        }
    }
    for (value, pixel) in coverage.iter_mut().zip(image.rgba.chunks_exact(4)) {
        if pixel[3] == 0 {
            *value = 0;
        }
    }
    if !coverage.iter().any(|&v| v != 0) {
        return Err("标记区域为空，请涂抹要保留的区域或重新圈选".into());
    }
    Ok(coverage)
}

/// Optional automatic subject expansion. Brush marks are seeds, not a boundary;
/// similar connected content can be included. A positive lasso remains a limit.
pub fn expand_subject(image: &ImageData, marks: &[Mark]) -> Result<Vec<u8>, String> {
    validate(marks)?;
    let (w, h) = (image.w, image.h);
    let n = w * h;
    let has_lasso = marks.iter().any(|m| m.keep && m.lasso);
    let mut allowed = vec![u8::from(!has_lasso); n];
    for m in marks.iter().filter(|m| m.keep && m.lasso) {
        fill(&mut allowed, w, h, &m.points, 1)?;
    }
    let mut labels = vec![2; n];
    for m in marks {
        if m.lasso {
            if !m.keep {
                fill(&mut labels, w, h, &m.points, 0)?;
            }
        } else {
            correction::apply(
                &mut labels,
                w,
                h,
                &[Stroke {
                    keep: m.keep,
                    radius: m.radius,
                    points: m.points.clone(),
                }],
            );
        }
    }
    for i in 0..n {
        if allowed[i] == 0 || image.rgba[i * 4 + 3] == 0 {
            labels[i] = 0;
        }
    }
    let explicit = labels.iter().any(|&m| m == 1);
    let mut coverage = if explicit {
        foreground::from_marks(image, &labels)?
    } else {
        // A lasso supplies the area; automatic sparse seeds still remove its background.
        // Work in its own padded box so a tiny corner selection is not missed by
        // the automatic seed grid over the full image, and keep graph work bounded.
        let (mut left, mut top, mut right, mut bottom) = (w, h, 0, 0);
        for i in 0..n {
            if allowed[i] != 0 && labels[i] != 0 {
                left = left.min(i % w);
                right = right.max(i % w);
                top = top.min(i / w);
                bottom = bottom.max(i / w);
            }
        }
        if left == w {
            return Err("圈选区域为空，请重新圈选".into());
        }
        let (cw, ch) = (right - left + 3, bottom - top + 3);
        let mut rgba = vec![255; cw * ch * 4];
        for p in rgba.chunks_exact_mut(4) {
            p[3] = 0;
        }
        for y in top..=bottom {
            for x in left..=right {
                let i = y * w + x;
                let j = (y - top + 1) * cw + x - left + 1;
                if allowed[i] != 0 && labels[i] != 0 {
                    rgba[j * 4..j * 4 + 4].copy_from_slice(&image.rgba[i * 4..i * 4 + 4]);
                }
            }
        }
        let local = foreground::automatic(&ImageData::new(rgba, cw, ch, &image.name), &[])?;
        let mut result = vec![0; n];
        for y in top..=bottom {
            for x in left..=right {
                result[y * w + x] = local[(y - top + 1) * cw + x - left + 1];
            }
        }
        result
    };
    for i in 0..n {
        if allowed[i] == 0 || labels[i] == 0 {
            coverage[i] = 0;
        }
    }
    if explicit && !has_lasso {
        // Similar colours elsewhere must not select a second, unmarked object.
        let mut selected = vec![0; n];
        let mut queue = VecDeque::new();
        for i in 0..n {
            if labels[i] == 1 && coverage[i] != 0 {
                selected[i] = 1;
                queue.push_back(i);
            }
        }
        while let Some(i) = queue.pop_front() {
            let (x, y) = (i % w, i / w);
            for ny in y.saturating_sub(1)..=(y + 1).min(h - 1) {
                for nx in x.saturating_sub(1)..=(x + 1).min(w - 1) {
                    let j = ny * w + nx;
                    if coverage[j] != 0 && selected[j] == 0 {
                        selected[j] = 1;
                        queue.push_back(j);
                    }
                }
            }
        }
        coverage = selected;
    }
    if !coverage.iter().any(|&v| v != 0) {
        return Err("标记区域没有可识别主体，请补充主体笔或重新圈选".into());
    }
    Ok(coverage)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn stroke(x: f32, y: f32) -> Vec<Mark> {
        vec![Mark { keep: true, radius: 0.02, points: vec![[x, y], [x + 0.01, y]], lasso: false }]
    }
    #[test]
    fn object_pick_prefers_marked_smaller_object_and_preserves_multicolour_and_holes() {
        let mut image = fixture();
        let mut candidates = vec![0; image.w * image.h];
        for y in 15..65 {
            for x in 15..40 { candidates[y * 100 + x] = 1; }
        }
        for y in 30..55 {
            for x in 65..90 {
                candidates[y * 100 + x] = 1;
                if y > 40 { image.rgba[(y * 100 + x) * 4..(y * 100 + x) * 4 + 3].fill(240); }
            }
        }
        candidates[42 * 100 + 80] = 0;
        let mask = pick_subject(&image, Some(&candidates), &stroke(0.72, 0.43)).unwrap();
        assert_eq!(mask[40 * 100 + 25], 0, "larger unmarked object excluded");
        assert_eq!(mask[35 * 100 + 72], 1, "marked part retained");
        assert_eq!(mask[50 * 100 + 72], 1, "unpainted pale part of same object retained");
        assert_eq!(mask[42 * 100 + 80], 0, "real internal hole retained");
        assert_eq!(pick_subject(&image, Some(&candidates), &stroke(0.25, 0.5)).unwrap()[40 * 100 + 75], 0);
    }
    #[test]
    fn object_pick_uses_native_alpha_and_plain_background_without_a_model() {
        let image = fixture();
        let before = image.rgba.clone();
        let mask = pick_subject(&image, None, &stroke(0.75, 0.5)).unwrap();
        assert_eq!(mask[40 * 100 + 25], 0);
        assert_eq!(mask[40 * 100 + 75], 1);
        assert_eq!(mask[0], 0);
        assert_eq!(image.rgba, before);
        let mut transparent = image.clone();
        for (pixel, &v) in transparent.rgba.chunks_exact_mut(4).zip(&mask) {
            pixel[3] = if v == 0 { 0 } else { 255 };
        }
        assert_eq!(pick_subject(&transparent, None, &stroke(0.75, 0.5)).unwrap(), mask);
    }
    #[test]
    fn object_pick_falls_back_when_model_omits_marked_object_and_rejects_invalid_marks() {
        let image = fixture();
        let mask = pick_subject(&image, Some(&vec![0; 8000]), &stroke(0.75, 0.5)).unwrap();
        assert_eq!(mask[40 * 100 + 25], 0);
        assert_eq!(mask[40 * 100 + 75], 1);
        assert!(pick_subject(&image, Some(&[1]), &stroke(0.75, 0.5)).is_err());
        assert!(pick_subject(&image, None, &[]).is_err());
        assert!(pick_subject(&image, None, &stroke(f32::NAN, 0.5)).is_err());
    }
    #[test]
    fn eraser_removes_only_part_of_seed_ink_and_can_clear_it_entirely() {
        let image = fixture();
        let before = image.rgba.clone();
        let mut marks = stroke(0.70, 0.5);
        marks[0].points = vec![[0.70, 0.5], [0.85, 0.5]];
        let original = subject_seeds(&image, &marks).unwrap();
        marks.push(Mark { keep: false, radius: 0.04, points: vec![[0.75, 0.5]], lasso: false });
        let erased = subject_seeds(&image, &marks).unwrap();
        assert!(erased.iter().filter(|&&v| v != 0).count() < original.iter().filter(|&&v| v != 0).count());
        assert_eq!(erased[40 * 100 + 75], 0, "erased seed disappears");
        assert!(has_subject_marks(&image, &marks).unwrap());
        let selected = pick_subject(&image, None, &marks).unwrap();
        assert_eq!(selected[40 * 100 + 75], 1, "eraser must not punch a hole in the object");
        assert_eq!(selected[40 * 100 + 25], 0);
        marks.push(Mark { keep: false, radius: 0.1, points: vec![[0.68, 0.5], [0.9, 0.5]], lasso: false });
        assert!(!has_subject_marks(&image, &marks).unwrap());
        assert_eq!(image.rgba, before);
    }
    #[test]
    fn exclusion_separates_touching_objects_but_does_not_erase_positive_object() {
        let (w, h) = (240, 160);
        let mut image = ImageData::new([255;4].repeat(w*h), w, h, "touching objects");
        let mut candidates = vec![0; w*h];
        for y in 20..140 { for x in 20..220 {
            candidates[y*w+x] = 1;
            image.rgba[(y*w+x)*4..(y*w+x)*4+3].copy_from_slice(if x<120 {&[30,50,150]} else {&[170,40,25]});
        }}
        let positive = stroke(0.25, 0.5);
        let negative = stroke(0.75, 0.5);
        let selected = pick_subject_excluding(&image, Some(&candidates), &positive, &negative).unwrap();
        assert_eq!(selected[80*w+60],1);
        assert_eq!(selected[80*w+180],0,"a touching excluded object must not survive");
        assert!(selected[80*w+30..80*w+115].iter().all(|&v|v==1));
        assert!(selected[80*w+125..80*w+215].iter().all(|&v|v==0));
        let mut erased=negative.clone();erased.push(Mark{keep:false,radius:0.08,points:vec![[0.75,0.5]],lasso:false});
        assert_eq!(pick_subject_excluding(&image,Some(&candidates),&positive,&erased).unwrap(),candidates,"erasing exclusion is not permanent background");
    }
    #[test]
    fn exclusion_can_separate_similar_colours_at_a_narrow_contact() {
        let mut image=fixture();let mut candidates=crate::coverage::extract(&image,&vec![0;8000],&Default::default());
        for x in 40..65 {for y in 38..42 {candidates[y*100+x]=1;image.rgba[(y*100+x)*4..(y*100+x)*4+3].copy_from_slice(&[190,40,30]);}}
        let selected=pick_subject_excluding(&image,Some(&candidates),&stroke(0.25,0.5),&stroke(0.75,0.5)).unwrap();
        assert_eq!(selected[40*100+25],1);assert_eq!(selected[40*100+75],0);
        assert_eq!(selected[20*100+20],1);assert_eq!(selected[60*100+85],0);
    }
    #[test]
    fn exclusion_does_not_leave_a_remote_corner_of_a_contrasting_touching_object() {
        let (w,h)=(600,400);let mut image=ImageData::new([255;4].repeat(w*h),w,h,"asymmetric seeds");
        let mut candidates=vec![0;w*h];
        for y in 40..350 {for x in 30..520 {candidates[y*w+x]=1;image.rgba[(y*w+x)*4..(y*w+x)*4+3].copy_from_slice(if x<300 {&[35,68,160]}else{&[183,44,32]});}}
        let mut fg=stroke(0.20,0.45);fg.extend(stroke(0.28,0.65));
        let selected=pick_subject_excluding(&image,Some(&candidates),&fg,&stroke(0.73,0.40)).unwrap();
        for y in [50,180,340] {assert_eq!(selected[y*w+295],1);assert_eq!(selected[y*w+305],0);assert_eq!(selected[y*w+510],0);}
    }
    fn fixture() -> ImageData {
        let mut rgba = vec![255; 100 * 80 * 4];
        for (left, right) in [(15, 40), (65, 90)] {
            for y in 15..65 {
                for x in left..right {
                    rgba[(y * 100 + x) * 4..(y * 100 + x) * 4 + 3].copy_from_slice(&[190, 40, 30]);
                }
            }
        }
        ImageData::new(rgba, 100, 80, "two subjects")
    }
    #[test]
    fn brush_selects_only_the_marked_connected_subject() {
        let mask = expand_subject(
            &fixture(),
            &[Mark {
                keep: true,
                radius: 0.03,
                points: vec![[0.25, 0.5]],
                lasso: false,
            }],
        )
        .unwrap();
        assert_eq!(mask[40 * 100 + 25], 1);
        assert_eq!(mask[40 * 100 + 75], 0);
        assert_eq!(mask[0], 0);
    }
    #[test]
    fn lasso_removes_inside_background_and_never_leaks_outside() {
        let mask = expand_subject(
            &fixture(),
            &[Mark {
                keep: true,
                radius: 0.01,
                points: vec![[0.1, 0.1], [0.5, 0.1], [0.5, 0.9], [0.1, 0.9]],
                lasso: true,
            }],
        )
        .unwrap();
        assert_eq!(mask[40 * 100 + 25], 1);
        assert_eq!(mask[40 * 100 + 75], 0);
        assert_eq!(mask[10 * 100 + 45], 0);
    }
    #[test]
    fn background_lasso_excludes_part_of_a_selected_subject() {
        let mask = expand_subject(
            &fixture(),
            &[
                Mark {
                    keep: true,
                    radius: 0.03,
                    points: vec![[0.25, 0.3]],
                    lasso: false,
                },
                Mark {
                    keep: false,
                    radius: 0.01,
                    points: vec![[0.1, 0.6], [0.5, 0.6], [0.5, 0.9], [0.1, 0.9]],
                    lasso: true,
                },
            ],
        )
        .unwrap();
        assert_eq!(mask[25 * 100 + 25], 1);
        assert_eq!(mask[60 * 100 + 25], 0);
    }
    #[test]
    fn lasso_finds_small_subject_at_the_image_corner() {
        let mut rgba = vec![255; 200 * 160 * 4];
        for y in 3..12 {
            for x in 3..12 {
                rgba[(y * 200 + x) * 4..(y * 200 + x) * 4 + 3].fill(20);
            }
        }
        let image = ImageData::new(rgba, 200, 160, "corner");
        let mask = expand_subject(
            &image,
            &[Mark {
                keep: true,
                radius: 0.01,
                points: vec![[0., 0.], [0.08, 0.], [0.08, 0.1], [0., 0.1]],
                lasso: true,
            }],
        )
        .unwrap();
        assert_eq!(mask[7 * 200 + 7], 1);
        assert_eq!(mask[100 * 200 + 100], 0);
    }
}
