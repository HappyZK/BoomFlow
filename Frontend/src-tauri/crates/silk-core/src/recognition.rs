//! 主体范围与单色表达分别建模。分割器（含可选模型）只提供覆盖率，
//! 不应把分割结果直接当成丝印，也不应通过改变原图 RGB 来模拟分割。
use crate::raster::Mask;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StructureMode {
    #[default]
    Auto,
    Artwork,
    Tone,
    Lines,
    Silhouette,
}

pub struct Layers {
    /// 原图坐标下的主体范围；主体内部同背景色区域仍可属于主体。
    pub coverage: Vec<u8>,
    /// 单色油墨；浅色留白不是主体丢失。
    pub ink: Mask,
}
