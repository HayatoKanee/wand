use anyhow::{Context, Result, ensure};
use std::{
    fs::{self, File},
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
};

/// All paths are relative and generated from a validated feature name.
/// Check every destination before touching the project.
pub(super) struct Plan<'a> {
    root: &'a Path,
    pending: Vec<(PathBuf, Vec<u8>)>,
}

impl<'a> Plan<'a> {
    pub fn new(root: &'a Path) -> Self {
        Self {
            root,
            pending: Vec::new(),
        }
    }

    pub fn add(&mut self, relative: &str, bytes: Vec<u8>) -> Result<()> {
        let path = self.root.join(relative);
        for dir in path
            .parent()
            .unwrap()
            .ancestors()
            .take_while(|dir| *dir != self.root)
        {
            match fs::symlink_metadata(dir) {
                Ok(meta) => ensure!(
                    meta.is_dir(),
                    "expected a directory, not a file or symlink at {}",
                    dir.display()
                ),
                Err(e) if e.kind() == ErrorKind::NotFound => (),
                Err(e) => return Err(e.into()),
            }
        }
        match fs::symlink_metadata(&path) {
            Ok(meta) => {
                ensure!(
                    meta.is_file() && meta.len() == bytes.len() as u64 && fs::read(&path)? == bytes,
                    "refusing to overwrite {relative}. Choose another feature name or merge your changes manually"
                );
                println!("Keep    {relative}");
            }
            Err(e) if e.kind() == ErrorKind::NotFound => {
                self.pending.push((PathBuf::from(relative), bytes))
            }
            Err(e) => return Err(e.into()),
        }
        Ok(())
    }

    pub fn apply(&self, dry_run: bool) -> Result<()> {
        let mut created = Vec::new();
        for (relative, bytes) in &self.pending {
            println!(
                "{}  {}",
                if dry_run { "Would create" } else { "Create" },
                relative.display()
            );
            if dry_run {
                continue;
            }
            let path = self.root.join(relative);
            let result = (|| {
                fs::create_dir_all(path.parent().unwrap())?;
                let mut file = File::create_new(&path)?;
                created.push(path);
                file.write_all(bytes)
            })();
            if let Err(error) = result {
                for file in created {
                    let _ = fs::remove_file(file);
                }
                return Err(error).with_context(|| format!("write {}", relative.display()));
            }
        }
        Ok(())
    }
}
