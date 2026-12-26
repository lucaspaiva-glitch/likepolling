use pocket_bot_core::persona::{PersonaId, validate_no_private_data};

fn main() -> Result<(), String> {
    let id = std::env::args().nth(1).ok_or("Missing partner ID")?;
    let card = PersonaId::from_id(&id).ok_or("Unknown partner ID")?.card();
    validate_no_private_data(&card)?;
    println!(
        "{}",
        serde_json::to_string(&card).map_err(|error| error.to_string())?
    );
    Ok(())
}
