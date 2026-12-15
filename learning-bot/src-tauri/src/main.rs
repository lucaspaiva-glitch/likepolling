#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod brain;
mod library;
mod source;

fn main() {
    app::run();
}
