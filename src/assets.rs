use gpui_kit::{AssetSource, SharedString, assets::AllAssets};
use std::borrow::Cow;
pub struct Assets;
impl AssetSource for Assets {
    fn load(&self, path: &str) -> gpui_kit::Result<Option<Cow<'static, [u8]>>> {
        let bytes: &[u8] = match path {
            "alibaba.svg" => include_bytes!("../assets/alibaba.svg"),
            "antigravity.svg" => include_bytes!("../assets/antigravity.svg"),
            "chutes.svg" => include_bytes!("../assets/chutes.svg"),
            "claude.svg" => include_bytes!("../assets/claude.svg"),
            "codebuff.svg" => include_bytes!("../assets/codebuff.svg"),
            "commandcode.svg" => include_bytes!("../assets/commandcode.svg"),
            "copilot.svg" => include_bytes!("../assets/copilot.svg"),
            "elevenlabs.svg" => include_bytes!("../assets/elevenlabs.svg"),
            "icon.svg" => include_bytes!("../assets/icon.svg"),
            "kilo.svg" => include_bytes!("../assets/kilo.svg"),
            "minimax.svg" => include_bytes!("../assets/minimax.svg"),
            "openai.svg" => include_bytes!("../assets/openai.svg"),
            "synthetic.svg" => include_bytes!("../assets/synthetic.svg"),
            "warp.svg" => include_bytes!("../assets/warp.svg"),
            "zai.svg" => include_bytes!("../assets/zai.svg"),
            "icon.png" => include_bytes!("../assets/icon.png"),
            _ => return AllAssets.load(path),
        };
        Ok(Some(Cow::Borrowed(bytes)))
    }
    fn list(&self, path: &str) -> gpui_kit::Result<Vec<SharedString>> {
        AllAssets.list(path)
    }
}
