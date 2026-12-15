use std::io::{self, Read};
use std::process::ExitCode;
use wand_check::validate;

fn run() -> Result<(), String> {
    let mut args = std::env::args_os().skip(1);
    let (Some(path), None) = (args.next(), args.next()) else {
        return Err("usage: wand-check <manifest.json | ->".into());
    };
    let input: Box<dyn Read> = if path == "-" {
        Box::new(io::stdin().lock())
    } else {
        Box::new(std::fs::File::open(path).map_err(|e| e.to_string())?)
    };
    let profile = serde_json::from_reader(io::BufReader::new(input)).map_err(|e| e.to_string())?;
    validate(&profile)
}

fn main() -> ExitCode {
    match run() {
        Ok(()) => {
            println!("Valid Wand profile 0.1");
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("wand-check: {error}");
            ExitCode::FAILURE
        }
    }
}
