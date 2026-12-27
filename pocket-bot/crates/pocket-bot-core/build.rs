fn main() {
    println!("cargo:rerun-if-env-changed=POCKET_BOT_EDITION");
    match std::env::var("POCKET_BOT_EDITION") {
        Ok(id) if matches!(id.as_str(), "lucas" | "walt" | "arnold" | "alan" | "carlos") => {}
        Err(std::env::VarError::NotPresent) => {}
        _ => panic!("POCKET_BOT_EDITION must be lucas, walt, arnold, alan, or carlos"),
    }
}
