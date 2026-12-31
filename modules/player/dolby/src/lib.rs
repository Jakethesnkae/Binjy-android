//! Turns a picture from a 4K disc into one that devices with Dolby Vision take. Discs have profile 7: the picture, a second layer on top of it, and Dolby's
//! instructions. This leaves the second layer out and rewrites the instructions as profile 8.1, with libdovi. The picture itself stays as it is.
use dolby_vision::rpu::{ConversionMode, dovi_rpu::DoviRpu};
use jni::{JNIEnv, objects::{JByteBuffer, JClass}, sys::jint};

const RULES: u8 = 62; // Dolby's instructions
const LAYER: u8 = 63; // the second layer

/// Where each part of the picture starts, with its start code, and how long that code is.
fn parts(data: &[u8]) -> Vec<(usize, usize)> {
    let (mut found, mut at) = (vec![], 0);
    while at + 3 <= data.len() {
        if data[at + 2] > 1 { at += 3 } // no start code can touch this byte
        else if data[at] == 0 && data[at + 1] == 0 && data[at + 2] == 1 {
            let long = at > 0 && data[at - 1] == 0;
            found.push(if long { (at - 1, 4) } else { (at, 3) });
            at += 3;
        } else { at += 1 }
    }
    found
}

/// The same picture as profile 8.1, or None when there's nothing to change or the instructions can't be read.
pub fn rewrite(data: &[u8]) -> Option<Vec<u8>> {
    let starts = parts(data);
    let kind = |&(at, code): &(usize, usize)| data.get(at + code).map(|b| b >> 1 & 63);
    if !starts.iter().any(|s| matches!(kind(s), Some(RULES | LAYER))) { return None }
    let mut out = Vec::with_capacity(data.len());
    out.extend_from_slice(&data[..starts[0].0]);
    for (n, start) in starts.iter().enumerate() {
        let (at, code) = *start;
        let end = starts.get(n + 1).map_or(data.len(), |s| s.0);
        match kind(start) {
            Some(LAYER) => {}
            Some(RULES) => {
                let mut rules = DoviRpu::parse_unspec62_nalu(&data[at + code..end]).ok()?;
                rules.convert_with_mode(ConversionMode::To81).ok()?;
                out.extend_from_slice(&data[at..at + code]);
                out.extend(rules.write_hevc_unspec62_nalu().ok()?);
            }
            _ => out.extend_from_slice(&data[at..end]),
        }
    }
    Some(out)
}

/// Rewrites the picture in place, and gives how long it is now. A picture that can't be rewritten stays as it was.
#[unsafe(no_mangle)]
pub extern "system" fn Java_mizly_player_Dolby_rewrite(env: JNIEnv, _: JClass, buffer: JByteBuffer, length: jint) -> jint {
    let (Ok(start), Ok(room)) = (env.get_direct_buffer_address(&buffer), env.get_direct_buffer_capacity(&buffer)) else { return length };
    if start.is_null() || length < 0 || length as usize > room { return length }
    // The decoder's own memory, which nobody else touches until it gets it back.
    let all = unsafe { std::slice::from_raw_parts_mut(start, room) };
    match std::panic::catch_unwind(|| rewrite(&all[..length as usize])) {
        Ok(Some(new)) if new.len() <= room => { all[..new.len()].copy_from_slice(&new); new.len() as jint }
        _ => length,
    }
}

#[cfg(test)]
mod test {
    use super::*;
    fn picture(rules: &[u8]) -> Vec<u8> {
        [&[0u8, 0, 0, 1, 0x40, 1, 9, 0, 0, 1, 0x26, 1, 5, 0, 0, 3, 1, 7][..], &[0, 0, 0, 1, 0x7e, 1, 0x26, 1, 8, 8], &[0, 0, 0, 1], rules].concat()
    }
    #[test]
    fn discs() {
        // Dolby's rules from both kinds of discs, from libdovi's own tests
        for from in [&include_bytes!("../test/fel_orig.bin")[..], include_bytes!("../test/mel_orig.bin")] {
            let old = [&[0x7c, 1], &from[4..]].concat();   // in a film they come with this in front
            let new = rewrite(&picture(&old)).unwrap();
            assert_eq!(new[..18], picture(&[])[..18], "the picture stays");
            assert_eq!(new[18..22], [0, 0, 0, 1]);
            assert!(!parts(&new).iter().any(|&(at, code)| new[at + code] >> 1 == LAYER), "the second layer goes");
            let (before, after) = (DoviRpu::parse_unspec62_nalu(&old).unwrap(), DoviRpu::parse_unspec62_nalu(&new[22..]).unwrap());
            assert_eq!((before.dovi_profile, after.dovi_profile), (7, 8));
            assert!(before.el_type.is_some() && after.el_type.is_none(), "nothing asks for the second layer any more");
            let (b, a) = (before.vdr_dm_data.unwrap(), after.vdr_dm_data.unwrap());
            assert_eq!((b.source_min_pq, b.source_max_pq, b.scene_refresh_flag), (a.source_min_pq, a.source_max_pq, a.scene_refresh_flag), "the brightness of the scene stays");
        }
    }
    #[test]
    fn others() {
        assert!(rewrite(&[0, 0, 0, 1, 0x26, 1, 2, 3]).is_none());
        assert!(rewrite(&picture(&[0x7c, 1, 9, 9, 9])).is_none(), "what can't be read stays as it was");
        assert!(rewrite(&[]).is_none() && rewrite(&[0, 0, 1]).is_none());
        for end in 0..60 { rewrite(&picture(include_bytes!("../test/mel_orig.bin"))[..end]); }
    }
}
