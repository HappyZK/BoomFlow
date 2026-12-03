//! Bounded-grid GrabCut variant: five full-covariance Gaussian components per
//! class, iterative component/model learning and contrast-sensitive graph cut.
//! Full-resolution colour refinement follows; no inference weights or DLLs.
//! Algorithm: Rother, Kolmogorov, Blake, SIGGRAPH 2004; OpenCV imgproc reference.
use crate::foreground::{add, cut};

#[derive(Clone)]
struct Gaussian {
    mean: [f32; 3],
    inverse: [[f32; 3]; 3],
    log_weight: f32,
}
#[derive(Clone)]
pub(crate) struct Model {
    components: Vec<Gaussian>,
}
fn squared(a: [f32; 3], b: [f32; 3]) -> f32 {
    (0..3).map(|i| (a[i] - b[i]).powi(2)).sum()
}
impl Gaussian {
    fn cost(&self, c: [f32; 3]) -> f32 {
        let d = [
            c[0] - self.mean[0],
            c[1] - self.mean[1],
            c[2] - self.mean[2],
        ];
        let q = (0..3)
            .map(|i| d[i] * (0..3).map(|j| self.inverse[i][j] * d[j]).sum::<f32>())
            .sum::<f32>();
        self.log_weight + q.max(0.) * 0.5
    }
}
impl Model {
    pub(crate) fn cost(&self, c: [f32; 3]) -> f32 {
        let min = self
            .components
            .iter()
            .map(|g| g.cost(c))
            .fold(f32::INFINITY, f32::min);
        min - self
            .components
            .iter()
            .map(|g| (-(g.cost(c) - min)).exp())
            .sum::<f32>()
            .max(1e-30)
            .ln()
    }
    fn fit(samples: &[[f32; 3]], previous: Option<&Self>) -> Self {
        let mut centers = previous
            .map(|m| m.components.iter().map(|g| g.mean).collect())
            .unwrap_or_else(|| vec![samples[0]]);
        while centers.len() < 5.min(samples.len()) {
            let next = samples
                .iter()
                .copied()
                .max_by(|a, b| {
                    let d = |p| {
                        centers
                            .iter()
                            .map(|&c| squared(p, c))
                            .fold(f32::INFINITY, f32::min)
                    };
                    d(*a).total_cmp(&d(*b))
                })
                .unwrap();
            if centers.iter().any(|&c| squared(next, c) < 1e-6) {
                break;
            }
            centers.push(next);
        }
        let mut labels = vec![0usize; samples.len()];
        for _ in 0..4 {
            let mut sums = vec![[0f64; 3]; centers.len()];
            let mut count = vec![0usize; centers.len()];
            for (i, &p) in samples.iter().enumerate() {
                let k = (0..centers.len())
                    .min_by(|&a, &b| squared(p, centers[a]).total_cmp(&squared(p, centers[b])))
                    .unwrap();
                labels[i] = k;
                count[k] += 1;
                for j in 0..3 {
                    sums[k][j] += f64::from(p[j]);
                }
            }
            for k in 0..centers.len() {
                if count[k] > 0 {
                    centers[k] = sums[k].map(|v| (v / count[k] as f64) as f32);
                }
            }
        }
        let mut count = vec![0usize; centers.len()];
        let mut cov = vec![[[0f64; 3]; 3]; centers.len()];
        for (&p, &k) in samples.iter().zip(&labels) {
            count[k] += 1;
            for i in 0..3 {
                for j in 0..3 {
                    cov[k][i][j] +=
                        f64::from(p[i] - centers[k][i]) * f64::from(p[j] - centers[k][j]);
                }
            }
        }
        let components = (0..centers.len())
            .filter(|&k| count[k] > 0)
            .map(|k| {
                let mut a = cov[k];
                for i in 0..3 {
                    for j in 0..3 {
                        a[i][j] /= count[k] as f64;
                    }
                    a[i][i] += 4.;
                }
                let cofactor = [
                    [
                        a[1][1] * a[2][2] - a[1][2] * a[2][1],
                        a[1][2] * a[2][0] - a[1][0] * a[2][2],
                        a[1][0] * a[2][1] - a[1][1] * a[2][0],
                    ],
                    [
                        a[0][2] * a[2][1] - a[0][1] * a[2][2],
                        a[0][0] * a[2][2] - a[0][2] * a[2][0],
                        a[0][1] * a[2][0] - a[0][0] * a[2][1],
                    ],
                    [
                        a[0][1] * a[1][2] - a[0][2] * a[1][1],
                        a[0][2] * a[1][0] - a[0][0] * a[1][2],
                        a[0][0] * a[1][1] - a[0][1] * a[1][0],
                    ],
                ];
                let determinant = (0..3)
                    .map(|j| a[0][j] * cofactor[0][j])
                    .sum::<f64>()
                    .max(1e-12);
                let inverse = std::array::from_fn(|i| {
                    std::array::from_fn(|j| (cofactor[j][i] / determinant) as f32)
                });
                Gaussian {
                    mean: centers[k],
                    inverse,
                    log_weight: 0.5 * determinant.ln() as f32
                        - (count[k] as f32 / samples.len() as f32).ln(),
                }
            })
            .collect();
        Self { components }
    }
}

pub(crate) fn refine(
    colors: &[[f32; 3]],
    w: usize,
    h: usize,
    marks: &[u8],
    mut labels: Vec<bool>,
) -> Option<(Vec<bool>, Model, Model)> {
    let mut pairs = Vec::with_capacity(colors.len() * 4);
    let mut differences = 0.;
    for i in 0..colors.len() {
        for (j, length) in [
            (if i % w + 1 < w { Some(i + 1) } else { None }, 1.),
            (if i / w + 1 < h { Some(i + w) } else { None }, 1.),
            (
                if i % w + 1 < w && i / w + 1 < h {
                    Some(i + w + 1)
                } else {
                    None
                },
                std::f32::consts::SQRT_2,
            ),
            (
                if i % w > 0 && i / w + 1 < h {
                    Some(i + w - 1)
                } else {
                    None
                },
                std::f32::consts::SQRT_2,
            ),
        ] {
            if let Some(j) = j {
                let d = squared(colors[i], colors[j]);
                differences += d;
                pairs.push((i, j, d, length));
            }
        }
    }
    let beta = if differences > 1e-6 {
        pairs.len() as f32 / (2. * differences)
    } else {
        0.
    };
    for p in &mut pairs {
        p.2 = 15. * (-beta * p.2).exp() / p.3;
    }
    let mut previous_fg = None;
    let mut previous_bg = None;
    for _ in 0..5 {
        let foreground: Vec<_> = colors
            .iter()
            .zip(&labels)
            .filter_map(|(&c, &l)| l.then_some(c))
            .collect();
        let background: Vec<_> = colors
            .iter()
            .zip(&labels)
            .filter_map(|(&c, &l)| (!l).then_some(c))
            .collect();
        // Hard user seeds guarantee both classes. Keep previous models if a
        // candidate unexpectedly collapses instead of inventing empty GMMs.
        if foreground.is_empty() || background.is_empty() {
            break;
        }
        let fg = Model::fit(&foreground, previous_fg.as_ref());
        let bg = Model::fit(&background, previous_bg.as_ref());
        let n = colors.len();
        let (source, sink) = (n, n + 1);
        let mut graph = vec![Vec::new(); n + 2];
        for i in 0..n {
            let (mut cf, mut cb) = (fg.cost(colors[i]), bg.cost(colors[i]));
            let offset = cf.min(cb);
            cf = (cf - offset).max(0.);
            cb = (cb - offset).max(0.);
            if marks[i] == 1 {
                cf = 0.;
                cb = 1e6;
            } else if marks[i] == 0 {
                cf = 1e6;
                cb = 0.;
            }
            add(&mut graph, source, i, cb);
            add(&mut graph, i, sink, cf);
        }
        for &(i, j, weight, _) in &pairs {
            add(&mut graph, i, j, weight);
            add(&mut graph, j, i, weight);
        }
        let next = cut(&mut graph, source, sink)[..n].to_vec();
        previous_fg = Some(fg);
        previous_bg = Some(bg);
        let same = next == labels;
        labels = next;
        if same {
            break;
        }
    }
    Some((labels, previous_fg?, previous_bg?))
}
