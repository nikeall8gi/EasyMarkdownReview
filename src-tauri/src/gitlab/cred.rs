//! アクセストークンを Windows 資格情報マネージャーに保存する（設定ファイルには書かない）。

#[cfg(windows)]
mod platform {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};

    #[repr(C)]
    struct FileTime {
        lo: u32,
        hi: u32,
    }
    #[repr(C)]
    struct CredentialW {
        flags: u32,
        typ: u32,
        target_name: *mut u16,
        comment: *mut u16,
        last_written: FileTime,
        blob_size: u32,
        blob: *mut u8,
        persist: u32,
        attr_count: u32,
        attrs: *mut c_void,
        target_alias: *mut u16,
        user_name: *mut u16,
    }
    #[link(name = "advapi32")]
    extern "system" {
        fn CredWriteW(c: *const CredentialW, flags: u32) -> i32;
        fn CredReadW(target: *const u16, typ: u32, flags: u32, out: *mut *mut CredentialW) -> i32;
        fn CredDeleteW(target: *const u16, typ: u32, flags: u32) -> i32;
        fn CredFree(p: *const c_void);
    }
    const CRED_TYPE_GENERIC: u32 = 1;
    const CRED_PERSIST_LOCAL_MACHINE: u32 = 2;

    fn w(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    pub fn write(target: &str, user: &str, secret: &str) -> Result<(), String> {
        let mut t = w(target);
        let mut u = w(user);
        let mut c = w("EasyMarkdownReview GitLab アクセストークン");
        let mut blob = secret.as_bytes().to_vec();
        let cred = CredentialW {
            flags: 0,
            typ: CRED_TYPE_GENERIC,
            target_name: t.as_mut_ptr(),
            comment: c.as_mut_ptr(),
            last_written: FileTime { lo: 0, hi: 0 },
            blob_size: blob.len() as u32,
            blob: blob.as_mut_ptr(),
            persist: CRED_PERSIST_LOCAL_MACHINE,
            attr_count: 0,
            attrs: null_mut(),
            target_alias: null_mut(),
            user_name: u.as_mut_ptr(),
        };
        let ok = unsafe { CredWriteW(&cred, 0) } != 0;
        blob.iter_mut().for_each(|b| *b = 0);
        if ok {
            Ok(())
        } else {
            Err("資格情報マネージャーに保存できません".into())
        }
    }

    pub fn read(target: &str) -> Option<String> {
        let t = w(target);
        let mut p: *mut CredentialW = null_mut();
        unsafe {
            if CredReadW(t.as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) == 0 || p.is_null() {
                return None;
            }
            let c = &*p;
            let bytes = std::slice::from_raw_parts(c.blob, c.blob_size as usize).to_vec();
            CredFree(p as *const c_void);
            String::from_utf8(bytes).ok()
        }
    }

    pub fn delete(target: &str) {
        let t = w(target);
        unsafe {
            CredDeleteW(t.as_ptr(), CRED_TYPE_GENERIC, 0);
        }
        let _ = null::<u8>();
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn write(_: &str, _: &str, _: &str) -> Result<(), String> {
        Err("Windows でのみ利用できます".into())
    }
    pub fn read(_: &str) -> Option<String> {
        None
    }
    pub fn delete(_: &str) {}
}

/// 接続先ごとの資格情報の名前（スキーム・ホスト名・ポート・パスで区別）
///
/// https でパスの無い URL は、これまでと同じ名前のまま（保存済みのトークンをそのまま使う）。
/// http や、パスの付いた URL は別の名前にして、https で保存したトークンを http で送らない。
pub fn target_name(base: &tauri::Url) -> String {
    let port = base.port().map(|p| format!(":{}", p)).unwrap_or_default();
    let scheme = if base.scheme() == "https" { String::new() } else { format!("{}:", base.scheme()) };
    let path = base.path().trim_end_matches('/');
    format!(
        "EasyMarkdownReview:gitlab:{}{}{}{}",
        scheme,
        base.host_str().unwrap_or("").to_ascii_lowercase(),
        port,
        path
    )
}

pub fn save_token(base: &tauri::Url, token: &str) -> Result<(), String> {
    let t = token.trim();
    if t.is_empty() || t.len() > 512 || !t.chars().all(|c| c.is_ascii_graphic()) {
        return Err("アクセストークンの形式が正しくありません".into());
    }
    platform::write(&target_name(base), "token", t)
}

pub fn load_token(base: &tauri::Url) -> Option<String> {
    platform::read(&target_name(base)).filter(|s| !s.is_empty())
}

pub fn delete_token(base: &tauri::Url) {
    platform::delete(&target_name(base))
}

#[cfg(test)]
mod tests {
    use super::target_name;

    fn name(url: &str) -> String {
        target_name(&tauri::Url::parse(url).unwrap())
    }

    #[test]
    fn https_token_is_not_used_for_http() {
        // https でパスなしは、これまでと同じ名前
        assert_eq!(name("https://GitLab.example.com/"), "EasyMarkdownReview:gitlab:gitlab.example.com");
        assert_eq!(name("https://gitlab.example.com:8443"), "EasyMarkdownReview:gitlab:gitlab.example.com:8443");
        // http やパス付きは別の名前
        assert_ne!(name("http://gitlab.example.com/"), name("https://gitlab.example.com/"));
        assert_ne!(name("https://example.com/gitlab/"), name("https://example.com/"));
        assert_eq!(name("https://example.com/gitlab/"), name("https://example.com/gitlab"));
    }
}
