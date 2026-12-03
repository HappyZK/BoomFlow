//! Conservative, non-destructive review hints. No automatic deletion or repair.
use crate::geom::Shapes;

pub fn review(shapes: &Shapes, coverage: Option<&[u8]>, w: usize, h: usize) -> Vec<String> {
    let mut warnings = Vec::new();
    if let Some(mask) = coverage.filter(|m| m.len() == w * h && w > 0 && h > 0) {
        let area = mask.iter().filter(|&&v| v != 0).count();
        if area * 1000 < mask.len() * 2 {
            warnings.push("前景区域很小，请检查是否漏识别，可调整阈值或单色表达模式".into());
        } else if area * 100 > mask.len() * 98 {
            warnings.push("前景几乎覆盖整图，请检查背景是否残留，可调整阈值或反相".into());
        }
    }
    if shapes.len() > 500 {
        let total = shapes.iter().map(|p| p.area()).sum::<f64>();
        let tiny = shapes.iter().filter(|p| p.area() < total / 10000.).count();
        if tiny * 4 > shapes.len() * 3 {
            warnings.push("结果含较多细碎区域，建议放大预览检查，或降低细节强度".into());
        }
    }
    warnings
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn suspicious_coverage_gets_a_hint_without_modifying_data() {
        let original = vec![1; 10000];
        let snapshot = original.clone();
        assert_eq!(review(&vec![], Some(&original), 100, 100).len(), 1);
        let mut small = vec![0; 10000];
        small[50] = 1;
        assert_eq!(review(&vec![], Some(&small), 100, 100).len(), 1);
        small[1000..5000].fill(1);
        assert!(review(&vec![], Some(&small), 100, 100).is_empty());
        assert_eq!(original, snapshot);
        assert!(review(&vec![], None, 100, 100).is_empty());
    }
}
