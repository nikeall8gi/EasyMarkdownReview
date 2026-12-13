//! Windows シェル連携（管理者権限不要・HKCU のみ使用）。
//!
//! - エクスプローラー右クリックメニュー（WinMerge と同じ「左側として選択 / 比較...」＋「プレビューで開く」）
//! - スタートメニュー / デスクトップへのショートカット作成
//! - タスクバーへのピン留め（Windows 10 1809 以降は OS 仕様でアプリからの自動ピン留めが禁止されているため、
//!   可能なら試行し、できない場合は手順を案内する）

use serde::Serialize;
use std::path::{Path, PathBuf};

pub const MENU_NAME: &str = "EasyMarkdownReview";
pub const SHORTCUT_NAME: &str = "EasyMarkdownReview.lnk";

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    pub context_menu: bool,
    pub start_menu: bool,
    pub desktop: bool,
    pub taskbar: bool,
    pub exe_path: String,
}

/// 右クリックメニュー項目の定義（ファイル用・フォルダ用）。テストから参照できるよう純粋データにする。
pub fn menu_items(for_directory: bool) -> Vec<(&'static str, &'static str, &'static str)> {
    if for_directory {
        vec![
            ("01SelectLeft", "左側として選択(&L)", "--select-left"),
            ("02Compare", "比較(&C)...", "--compare"),
            ("03OpenTree", "フォルダツリーで開く(&O)", ""),
        ]
    } else {
        vec![
            ("01SelectLeft", "左側として選択(&L)", "--select-left"),
            ("02Compare", "比較(&C)...", "--compare"),
            ("03Preview", "プレビューで開く(&P)", "--preview"),
        ]
    }
}

pub fn command_line(exe: &Path, flag: &str) -> String {
    if flag.is_empty() {
        format!("\"{}\" \"%1\"", exe.display())
    } else {
        format!("\"{}\" {} \"%1\"", exe.display(), flag)
    }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{Interface, HSTRING, PCWSTR};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        IShellLinkW, SHChangeNotify, SHGetKnownFolderPath, ShellExecuteW, ShellLink, FOLDERID_Desktop, FOLDERID_Programs,
        KF_FLAG_DEFAULT, SHCNE_ASSOCCHANGED, SHCNF_IDLIST,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
    use winreg::RegKey;

    const ROOTS: [(&str, bool); 2] = [("*\\shell", false), ("Directory\\shell", true)];

    fn classes() -> std::io::Result<RegKey> {
        let (k, _) = RegKey::predef(HKEY_CURRENT_USER).create_subkey("Software\\Classes")?;
        Ok(k)
    }

    pub fn register_context_menu(exe: &Path) -> Result<(), String> {
        let classes = classes().map_err(|e| e.to_string())?;
        let icon = format!("{},0", exe.display());
        for (root, is_dir) in ROOTS {
            let (menu, _) = classes
                .create_subkey(format!("{}\\{}", root, MENU_NAME))
                .map_err(|e| format!("レジストリに書き込めません: {}", e))?;
            menu.set_value("MUIVerb", &MENU_NAME).map_err(|e| e.to_string())?;
            menu.set_value("Icon", &icon).map_err(|e| e.to_string())?;
            menu.set_value("SubCommands", &"").map_err(|e| e.to_string())?;
            for (id, label, flag) in menu_items(is_dir) {
                let (item, _) = menu.create_subkey(format!("shell\\{}", id)).map_err(|e| e.to_string())?;
                item.set_value("MUIVerb", &crate::i18n::t(label)).map_err(|e| e.to_string())?;
                item.set_value("Icon", &icon).map_err(|e| e.to_string())?;
                let (cmd, _) = item.create_subkey("command").map_err(|e| e.to_string())?;
                cmd.set_value("", &command_line(exe, flag)).map_err(|e| e.to_string())?;
            }
        }
        notify_shell();
        Ok(())
    }

    pub fn unregister_context_menu() -> Result<(), String> {
        let classes = classes().map_err(|e| e.to_string())?;
        for (root, _) in ROOTS {
            let path = format!("{}\\{}", root, MENU_NAME);
            if classes.open_subkey(&path).is_ok() {
                classes.delete_subkey_all(&path).map_err(|e| format!("削除に失敗しました: {}", e))?;
            }
        }
        notify_shell();
        Ok(())
    }

    pub fn context_menu_registered(exe: &Path) -> bool {
        let Ok(classes) = RegKey::predef(HKEY_CURRENT_USER).open_subkey_with_flags("Software\\Classes", KEY_READ) else {
            return false;
        };
        classes
            .open_subkey(format!("*\\shell\\{}\\shell\\02Compare\\command", MENU_NAME))
            .and_then(|k| k.get_value::<String, _>(""))
            .map(|v| v.to_lowercase().contains(&exe.display().to_string().to_lowercase()))
            .unwrap_or(false)
    }

    fn notify_shell() {
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    }

    fn known_folder(id: &windows::core::GUID) -> Option<PathBuf> {
        unsafe {
            let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
            let s = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const _));
            s.map(PathBuf::from)
        }
    }

    pub fn start_menu_dir() -> Option<PathBuf> {
        known_folder(&FOLDERID_Programs)
    }

    pub fn desktop_dir() -> Option<PathBuf> {
        known_folder(&FOLDERID_Desktop)
    }

    pub fn taskbar_pinned_dir() -> Option<PathBuf> {
        std::env::var_os("APPDATA")
            .map(|a| PathBuf::from(a).join("Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar"))
    }

    pub fn create_shortcut(lnk: &Path, target: &Path) -> Result<(), String> {
        let workdir = target.parent().map(|p| p.to_path_buf()).unwrap_or_default();
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let link: IShellLinkW =
                CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).map_err(|e| format!("ショートカット作成に失敗: {}", e))?;
            link.SetPath(&HSTRING::from(target.to_string_lossy().as_ref())).map_err(|e| e.to_string())?;
            link.SetWorkingDirectory(&HSTRING::from(workdir.to_string_lossy().as_ref())).map_err(|e| e.to_string())?;
            link.SetDescription(&HSTRING::from(crate::i18n::t("Markdown をプレビューで比較・レビュー"))).map_err(|e| e.to_string())?;
            link.SetIconLocation(&HSTRING::from(target.to_string_lossy().as_ref()), 0).map_err(|e| e.to_string())?;
            let pf: IPersistFile = link.cast().map_err(|e| e.to_string())?;
            pf.Save(&HSTRING::from(lnk.to_string_lossy().as_ref()), true).map_err(|e| format!("保存に失敗: {}", e))?;
        }
        Ok(())
    }

    /// 既定のブラウザ等で開く（承認済みの URL のみ渡すこと）
    pub fn shell_open(target: &str) -> Result<(), String> {
        let r = unsafe {
            ShellExecuteW(None, &HSTRING::from("open"), &HSTRING::from(target), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL)
        };
        if r.0 as isize > 32 {
            Ok(())
        } else {
            Err("開けませんでした".into())
        }
    }

    /// 旧来の taskbarpin 動詞を試す（Windows 10 1809 以降は多くの環境で無効）
    pub fn try_taskbar_pin_verb(lnk: &Path) -> bool {
        let r = unsafe {
            ShellExecuteW(
                None,
                &HSTRING::from("taskbarpin"),
                &HSTRING::from(lnk.to_string_lossy().as_ref()),
                PCWSTR::null(),
                PCWSTR::null(),
                SW_SHOWNORMAL,
            )
        };
        r.0 as isize > 32
    }
}

#[cfg(windows)]
pub use imp::*;

#[cfg(not(windows))]
mod imp_stub {
    use super::*;
    pub fn register_context_menu(_: &Path) -> Result<(), String> {
        Err("Windows 専用の機能です".into())
    }
    pub fn unregister_context_menu() -> Result<(), String> {
        Ok(())
    }
    pub fn context_menu_registered(_: &Path) -> bool {
        false
    }
    pub fn start_menu_dir() -> Option<PathBuf> {
        None
    }
    pub fn desktop_dir() -> Option<PathBuf> {
        None
    }
    pub fn taskbar_pinned_dir() -> Option<PathBuf> {
        None
    }
    pub fn create_shortcut(_: &Path, _: &Path) -> Result<(), String> {
        Err("Windows 専用の機能です".into())
    }
    pub fn shell_open(_: &str) -> Result<(), String> {
        Err("Windows 専用の機能です".into())
    }
    pub fn try_taskbar_pin_verb(_: &Path) -> bool {
        false
    }
}

#[cfg(not(windows))]
pub use imp_stub::*;

pub fn is_pinned_to_taskbar() -> bool {
    let Some(dir) = taskbar_pinned_dir() else { return false };
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten().any(|e| {
                let n = e.file_name().to_string_lossy().to_lowercase();
                n.ends_with(".lnk") && n.contains(&MENU_NAME.to_lowercase())
            })
        })
        .unwrap_or(false)
}

pub fn status(exe: &Path) -> IntegrationStatus {
    IntegrationStatus {
        context_menu: context_menu_registered(exe),
        start_menu: start_menu_dir().map(|d| d.join(SHORTCUT_NAME).exists()).unwrap_or(false),
        desktop: desktop_dir().map(|d| d.join(SHORTCUT_NAME).exists()).unwrap_or(false),
        taskbar: is_pinned_to_taskbar(),
        exe_path: exe.display().to_string(),
    }
}

pub fn set_shortcut(dir: Option<PathBuf>, exe: &Path, enabled: bool) -> Result<(), String> {
    let dir = dir.ok_or("保存先フォルダが見つかりません")?;
    let lnk = dir.join(SHORTCUT_NAME);
    if enabled {
        create_shortcut(&lnk, exe)
    } else {
        if lnk.exists() {
            std::fs::remove_file(&lnk).map_err(|e| e.to_string())?;
        }
        Ok(())
    }
}

/// タスクバーへのピン留め。戻り値: "pinned" | "manual"
pub fn pin_to_taskbar(exe: &Path) -> Result<String, String> {
    if is_pinned_to_taskbar() {
        return Ok("pinned".into());
    }
    // ピン留めにはスタートメニューのショートカットがあると確実
    set_shortcut(start_menu_dir(), exe, true)?;
    if let Some(dir) = start_menu_dir() {
        let _ = try_taskbar_pin_verb(&dir.join(SHORTCUT_NAME));
    }
    Ok(if is_pinned_to_taskbar() { "pinned".into() } else { "manual".into() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn menu_matches_winmerge_style() {
        let items = menu_items(false);
        assert_eq!(items[0].1, "左側として選択(&L)");
        assert_eq!(items[1].1, "比較(&C)...");
        assert!(items.iter().any(|i| i.2 == "--preview"));
        assert!(menu_items(true).iter().all(|i| i.2 != "--preview"));
    }

    #[test]
    fn command_line_is_quoted() {
        let c = command_line(Path::new("C:\\Program Files\\EMR\\emr.exe"), "--compare");
        assert_eq!(c, "\"C:\\Program Files\\EMR\\emr.exe\" --compare \"%1\"");
        let c = command_line(Path::new("C:\\a\\emr.exe"), "");
        assert_eq!(c, "\"C:\\a\\emr.exe\" \"%1\"");
    }
}
