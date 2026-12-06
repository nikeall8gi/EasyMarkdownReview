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

/// 接続先ごとの資格情報の名前（ホスト名とポートで区別）
pub fn target_name(base: &tauri::Url) -> String {
    let port = base.port().map(|p| format!(":{}", p)).unwrap_or_default();
    format!("EasyMarkdownReview:gitlab:{}{}", base.host_str().unwrap_or("").to_ascii_lowercase(), port)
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
