#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod brain;
mod document;
mod library;
mod music;
mod organizer;
mod sections;
mod source;
mod voice;
mod writing;

fn main() {
    app::run();
}
