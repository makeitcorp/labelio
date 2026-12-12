//! 프린터 대신 파일에 쓴다. 프린터 없이 보낼 명령을 확인하는 용도

use std::{
    fs::File,
    io::{self, ErrorKind, Write},
    path::PathBuf,
    time::Duration,
};

use labelio_core::{
    fields::{FieldDef, Values, text},
    transport::{Connection, Transport, TransportKind},
};

pub struct ToFile;

impl TransportKind for ToFile {
    fn id(&self) -> &'static str {
        "file"
    }

    fn name(&self) -> &'static str {
        "파일로 저장"
    }

    fn bidirectional(&self) -> bool {
        false
    }

    fn fields(&self) -> Vec<FieldDef> {
        vec![FieldDef::file("path", "저장할 파일").required()]
    }

    fn create(&self, values: &Values) -> Result<Box<dyn Transport>, String> {
        Ok(Box::new(FileTransport {
            path: text(values, "path").unwrap_or_default().into(),
        }))
    }
}

struct FileTransport {
    path: PathBuf,
}

impl Transport for FileTransport {
    fn open(&self) -> Result<Box<dyn Connection>, String> {
        File::create(&self.path)
            .map(|file| Box::new(FileConnection(file)) as Box<dyn Connection>)
            .map_err(|e| format!("파일을 만들지 못했습니다: {e}."))
    }
}

struct FileConnection(File);

impl Connection for FileConnection {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        self.0.write_all(data)
    }

    fn read(&mut self, _: &mut [u8], _: &mut Duration) -> io::Result<usize> {
        Err(ErrorKind::Unsupported.into())
    }

    fn close(self: Box<Self>) -> io::Result<()> {
        self.0.sync_all()
    }
}
