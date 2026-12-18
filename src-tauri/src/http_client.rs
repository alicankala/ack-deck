use std::sync::OnceLock;

static SHARED_CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
static NO_REDIRECT_CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

pub fn shared_client() -> Result<&'static reqwest::Client, String> {
    SHARED_CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!("ACKDeck/", env!("CARGO_PKG_VERSION"), " (Windows)"))
                .build()
                .map_err(|_| "Bağlantı kurulamadı.".to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}

pub fn no_redirect_client() -> Result<&'static reqwest::Client, String> {
    NO_REDIRECT_CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(|_| "Telefon bağlantısı hazırlanamadı.".to_string())
        })
        .as_ref()
        .map_err(Clone::clone)
}
