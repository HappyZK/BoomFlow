//! Silk vector core: DirectWrite + ttf-parser text outlines, usvg SVG import,
//! multi-format bitmap recognition & vectorization, bounded line/arc fitting,
//! built-in PCB standard marks, and L2A/1 + L2A/2 Allegro geometry emission.
//!
//! Adapted from SilkImport v1.0.46 (MIT License), trimmed to pure-Rust
//! deterministic algorithms without bundled ONNX/AI weights.

pub mod boolean;
mod coherent;
pub mod contour;
pub mod correction;
pub mod coverage;
pub mod curve;
pub mod denoise;
pub mod detail;
pub mod emit;
pub mod foreground;
pub mod geom;
mod grabcut;
pub mod logo;
pub mod output;
pub mod preservation;
pub mod quality;
pub mod raster;
pub mod recognition;
pub mod scene;
mod seed_partition;
pub mod selection;
pub mod svg;
pub mod text;
pub mod tracing;

pub use geom::{Polygon, Pt, Shapes};
