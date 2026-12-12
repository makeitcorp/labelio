//! 1비트 비트맵 -> ZPL. 프린터 내장 글꼴이나 바코드 명령은 쓰지 않는다.

use crate::mono::MonoBitmap;

pub fn encode(bitmap: &MonoBitmap, copies: u32) -> String {
    format!(
        "^XA^PW{}^LL{}^LH0,0^FO0,0{}^FS^PQ{copies}^XZ",
        bitmap.width,
        bitmap.height,
        graphic_field(bitmap)
    )
}

/// 압축을 넣게 되면 여기만 바꾼다
fn graphic_field(bitmap: &MonoBitmap) -> String {
    let total = bitmap.data.len();
    format!(
        "^GFA,{total},{total},{},{}",
        bitmap.bytes_per_row(),
        hex(&bitmap.data)
    )
}

fn hex(data: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(data.len() * 2);
    for byte in data {
        out.push(DIGITS[usize::from(byte >> 4)] as char);
        out.push(DIGITS[usize::from(byte & 0x0F)] as char);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_exact_string() {
        let bitmap = MonoBitmap {
            width: 8,
            height: 2,
            data: vec![0xA5, 0x0F],
        };
        assert_eq!(
            encode(&bitmap, 1),
            "^XA^PW8^LL2^LH0,0^FO0,0^GFA,2,2,1,A50F^FS^PQ1^XZ"
        );
    }

    #[test]
    fn pads_rows_when_width_is_not_multiple_of_eight() {
        let bitmap = MonoBitmap {
            width: 10,
            height: 2,
            data: vec![0xFF, 0xC0, 0x00, 0x40],
        };
        assert_eq!(
            encode(&bitmap, 3),
            "^XA^PW10^LL2^LH0,0^FO0,0^GFA,4,4,2,FFC00040^FS^PQ3^XZ"
        );
    }
}
