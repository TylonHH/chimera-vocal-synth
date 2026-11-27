//! German text → sung syllables. German spelling is close to phonemic, so letters map to sounds by
//! rule and no dictionary is needed. The rules are the standard ones of German orthography, tuned
//! for singing rather than for reading aloud:
//!
//! - **ch** is [ç] after a front vowel (ich, echt, milch), [x] after a back one (ach, Buch, auch),
//!   and always [ç] in the diminutive -chen (Entchen, Mädchen).
//! - **s** is [ʃ] at the start of a syllable before p or t (Sprache, Stern), [z] at the start of a
//!   syllable before a vowel (See, lesen), [s] in a coda and in ss/ß (was, Wasser).
//! - **r** is [ʁ] at the start of a syllable (rot, Ehre) and is dropped in a coda, where it
//!   lengthens the vowel before it (Wort [voːt], mir [miː]). A final unstressed -er is its own
//!   syllable, [ɐ] (Wasser [ˈvas.ɐ], Kinder [ˈkɪn.dɐ]).
//! - a coda devoices b d g v (Auslautverhärtung: Tag [taːk], gibt [giːpt], brav [bʁaːf]).
//! - **v** is [f] (Vater, viel), **w** [v], **z** [ts], **qu** [kv], **pf** [pf], **ng** [ŋ],
//!   **nk** [ŋk], **chs** [ks], **x** [ks].
//! - a **doubled consonant** marks a short vowel and closes the syllable (Stim-me, Was-ser).
//! - a **long vowel** (aa ee oo ie, vowel + h, or one consonant before a vowel: Va-ter, Ta-ge) is
//!   sung 1.6 times as long. **ä** is [ɛ] short and [ɛː] long, **ü** [y] (the inventory has no
//!   [ʏ]: it is the same vowel, a little shorter), **ö** [œ] short and [ø] long.
//! - a word that begins with a vowel gets a **glottal stop** (Knacklaut: [ˈʔaʊs]), as German does.
//! - **stress** is the first syllable of the stem, past an unstressed prefix (be- ge- ver- er-
//!   zer- ent- emp-), and on the suffix of a loan (-ei -ie -ion -tät -ieren -ist -ismus -ent).
//!
//! Approximate, and said so: eu/äu is sung [ɔɪ] (German's [ɔʏ] is not a diphthong the planner
//! knows), a vocalized final r is dropped rather than sung [ɐ̯], and a word's length is decided by
//! its spelling, so a monosyllable with one final consonant (Tag, Weg) is sung short. A native
//! speaker has not checked the result yet.

use std::ops::Range;

use super::english::{Phrase, is_phrase_punct, split_keeping};
use super::syllables::FrontEnd;
use super::{Intonation, Segment, Syllable};

/// A long vowel lasts this many times its inherent duration (as the IPA tokenizer's ː).
const LONG: f64 = 1.6;

fn is_vowel_letter(c: char) -> bool {
    matches!(c, 'a' | 'e' | 'i' | 'o' | 'u' | 'ä' | 'ö' | 'ü' | 'y')
}

fn is_letter(c: char) -> bool {
    c.is_ascii_alphabetic() || "äöüßÄÖÜ".contains(c)
}

/// What a grapheme is, before its syllable decides the rest.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Ph {
    /// a sound the spelling names
    Fixed(&'static str),
    /// s: [ʃ] at an onset before p t, [z] at an onset, [s] in a coda
    S,
    /// ch: [ç] after a front vowel and in -chen, [x] after a back one
    Ch,
    /// r: [ʁ] at an onset, dropped (lengthening the vowel) in a coda
    R,
    /// a voiced sound a coda devoices: b d g v z s
    Devoice(&'static str),
    /// a vowel letter, realized by its syllable (stress and length)
    Vowel(char),
    /// h: [h] after a consonant or at a word's start, silent (lengthening) after a vowel
    H,
}

/// One grapheme: its letters and what it is.
struct Tok {
    letters: Range<usize>,
    ph: Ph,
    /// a vowel the spelling makes long (aa ee oo ie, or a following h)
    long: bool,
    /// a doubled consonant: it closes the syllable before it
    doubled: bool,
}

/// A syllable as token indices, before it becomes segments.
struct Syl {
    onset: Vec<usize>,
    nucleus: usize,
    coda: Vec<usize>,
}

/// German onsets (as the classes below spell them), shortest first.
#[rustfmt::skip]
const ONSETS: &[&str] = &[
    "b", "d", "f", "g", "h", "j", "k", "l", "m", "n", "p", "ʁ", "s", "ʃ", "t", "v", "ts", "χ", "pf", "kv", "ks", "ŋ",
    "bl", "bʁ", "pl", "pʁ", "kl", "kʁ", "gl", "gʁ", "fl", "fʁ", "kn", "tʁ", "dʁ", "tsv",
    "ʃp", "ʃt", "ʃl", "ʃm", "ʃn", "ʃv", "ʃʁ", "sp", "st", "pfl", "ʃpʁ", "ʃtʁ", "ʃpl",
];

/// Words in ge- and be- whose first syllable is the stem, not a prefix (gehen, besser).
const STRESSED_GE_BE: &[&str] = &[
    "gehen", "geh", "geht", "gehst", "ging", "gegangen", "geben", "gebe", "gebt", "gibt", "gib", "gab", "gelb", "gern", "gerne", "gestern", "genug", "geld", "geist", "geige", "besser", "beste", "bett", "beben",
];

/// The class a consonant token's letters stand for, for the onset list.
fn class(t: &Tok) -> &'static str {
    match t.ph {
        Ph::Fixed(p) => p,
        Ph::S => "s",
        Ph::Ch => "χ",
        Ph::R => "ʁ",
        Ph::Devoice(p) => p,
        _ => "",
    }
}

/// Longest run of `run` that a German syllable can begin with.
fn onset_len(run: &[&Tok]) -> usize {
    let n = run.len();
    let mut limit = n;
    // a doubled consonant closes the syllable before it and never opens one
    if let Some(d) = run.iter().position(|t| t.doubled) {
        limit = limit.min(n - d - 1);
    }
    for len in (1..=limit).rev() {
        let cluster: String = run[n - len..].iter().map(|t| class(t)).collect();
        if ONSETS.contains(&cluster.as_str()) {
            return len;
        }
    }
    // no legal onset: the last consonant opens the syllable (Won-der, Ak-te)
    limit.min(1)
}

/// The sounds a vowel grapheme stands for, whether written as one letter or a digraph (ie, ei, au).
const VOWEL_SOUNDS: &[&str] = &["a", "e", "i", "o", "u", "ɛ", "ø", "œ", "y", "aɪ", "aʊ", "ɔɪ"];

/// Whether a token is a syllable's nucleus.
fn is_nucleus(t: &Tok) -> bool {
    match t.ph {
        Ph::Vowel(_) => true,
        Ph::Fixed(p) => VOWEL_SOUNDS.contains(&p),
        _ => false,
    }
}

/// Split a word's tokens at its vowels.
fn syllabify(toks: &[Tok]) -> Vec<Syl> {
    let vi: Vec<usize> = toks.iter().enumerate().filter(|(_, t)| is_nucleus(t)).map(|(i, _)| i).collect();
    let mut out: Vec<Syl> = Vec::new();
    let mut start = 0;
    for (k, &v) in vi.iter().enumerate() {
        let mut end = toks.len();
        if let Some(&next) = vi.get(k + 1) {
            let run: Vec<&Tok> = toks[v + 1..next].iter().collect();
            let take = onset_len(&run);
            end = next - take;
        }
        out.push(Syl {
            onset: (start..v).collect(),
            nucleus: v,
            coda: (v + 1..end).collect(),
        });
        start = end;
    }
    out
}

/// The sound of the nearest vowel before `i` (a vowel letter, or a digraph's own sound).
fn sound_before(toks: &[Tok], i: usize) -> Option<&'static str> {
    toks[..i].iter().rev().find_map(|t| match t.ph {
        Ph::Vowel(c) => Some(vowel_sound(c)),
        Ph::Fixed(p) if p.starts_with(['a', 'e', 'i', 'o', 'u', 'ɔ', 'ɛ']) => Some(p),
        _ => None,
    })
}

/// Whether a vowel is a front one, which makes a following ch [ç] (ich, echt, euch).
fn is_front(sound: &str) -> bool {
    matches!(sound, "i" | "ɪ" | "e" | "ɛ" | "y" | "ø" | "œ" | "aɪ" | "ɔɪ")
}

/// Whether the last vowel before `i` is a front one (after it, ch is [ç]).
fn front_before(toks: &[Tok], i: usize) -> bool {
    sound_before(toks, i).is_some_and(is_front)
}

/// The sound of a ch: [ç] after a front vowel and in the diminutive -chen, [x] after a back one.
fn ch_sound(toks: &[Tok], i: usize, w: &[char]) -> &'static str {
    if w.ends_with(&['c', 'h', 'e', 'n'][..]) || front_before(toks, i) { "ç" } else { "x" }
}

/// A vowel letter's short sound.
fn vowel_sound(letter: char) -> &'static str {
    match letter {
        'a' => "a",
        'ä' => "ɛ",
        'e' => "ɛ",
        'i' => "ɪ",
        'o' => "ɔ",
        'u' => "ʊ",
        'ö' => "œ",
        // ʏ is not in the inventory; y is the same vowel, nearer close
        'ü' | 'y' => "y",
        _ => "ə",
    }
}

/// The sound a long vowel letter stands for.
fn long_vowel_sound(letter: char) -> &'static str {
    match letter {
        'a' => "a",
        'e' => "e",
        'i' => "i",
        'o' => "o",
        'u' => "u",
        'ä' => "ɛ",
        'ö' => "ø",
        'ü' | 'y' => "y",
        _ => "ə",
    }
}

/// The graphemes of a word, in order. `w` is the word lowercased, letter by letter.
fn tokenize(w: &[char]) -> Vec<Tok> {
    let mut out: Vec<Tok> = Vec::new();
    let at = |k: usize| w.get(k).copied();
    let mut i = 0;
    while i < w.len() {
        let c = w[i];
        let n1 = at(i + 1);
        let (len, ph) = match (c, n1) {
            // consonants, longest first
            ('s', Some('c')) if at(i + 2) == Some('h') => (3, Ph::Fixed("ʃ")),
            ('c', Some('h')) if at(i + 2) == Some('s') => (3, Ph::Fixed("ks")),
            ('c', Some('h')) => (2, Ph::Ch),
            ('c', Some('k')) => (2, Ph::Fixed("k")),
            ('t', Some('z')) => (2, Ph::Fixed("ts")),
            ('p', Some('f')) => (2, Ph::Fixed("pf")),
            ('p', Some('h')) => (2, Ph::Fixed("f")),
            ('t', Some('h')) => (2, Ph::Fixed("t")),
            ('d', Some('t')) => (2, Ph::Fixed("t")),
            ('n', Some('g')) => (2, Ph::Fixed("ŋ")),
            ('n', Some('k')) => (2, Ph::Fixed("ŋk")),
            ('q', Some('u')) => (2, Ph::Fixed("kv")),
            ('s', Some('s')) => (2, Ph::Devoice("s")),
            ('ß', _) => (1, Ph::Devoice("s")),
            ('b', _) => (1, Ph::Devoice("b")),
            ('d', _) => (1, Ph::Devoice("d")),
            ('g', _) => (1, Ph::Devoice("g")),
            ('v', _) => (1, Ph::Fixed("f")),
            // German z is the affricate [ts] in every position (Zeit, Herz)
            ('z', _) => (1, Ph::Fixed("ts")),
            ('s', _) => (1, Ph::S),
            ('r', _) => (1, Ph::R),
            ('h', _) => (1, Ph::H),
            ('x', _) => (1, Ph::Fixed("ks")),
            ('c', _) => (1, Ph::Fixed("k")),
            ('j', _) => (1, Ph::Fixed("j")),
            ('w', _) => (1, Ph::Fixed("v")),
            ('f', _) => (1, Ph::Fixed("f")),
            ('k', _) => (1, Ph::Fixed("k")),
            ('l', _) => (1, Ph::Fixed("l")),
            ('m', _) => (1, Ph::Fixed("m")),
            ('n', _) => (1, Ph::Fixed("n")),
            ('p', _) => (1, Ph::Fixed("p")),
            ('t', _) => (1, Ph::Fixed("t")),
            // vowels; a doubled letter is one long vowel
            ('e', Some('u')) | ('ä', Some('u')) => (2, Ph::Fixed("ɔɪ")),
            ('e', Some('i')) | ('a', Some('i')) => (2, Ph::Fixed("aɪ")),
            ('a', Some('u')) => (2, Ph::Fixed("aʊ")),
            ('i', Some('e')) => (2, Ph::Fixed("i")),
            ('a', Some('a')) => (2, Ph::Fixed("a")),
            ('e', Some('e')) => (2, Ph::Fixed("e")),
            ('o', Some('o')) => (2, Ph::Fixed("o")),
            ('a', _) => (1, Ph::Vowel('a')),
            ('ä', _) => (1, Ph::Vowel('ä')),
            ('e', _) => (1, Ph::Vowel('e')),
            ('i', _) => (1, Ph::Vowel('i')),
            ('o', _) => (1, Ph::Vowel('o')),
            ('u', _) => (1, Ph::Vowel('u')),
            ('ö', _) => (1, Ph::Vowel('ö')),
            ('ü', _) => (1, Ph::Vowel('ü')),
            // y is a vowel unless a vowel follows it (Typ, but Yoga)
            ('y', Some(n)) if is_vowel_letter(n) => (1, Ph::Fixed("j")),
            ('y', _) => (1, Ph::Vowel('y')),
            _ => (1, Ph::Fixed("")),
        };
        let long = len == 2 && matches!(ph, Ph::Fixed("a" | "e" | "i" | "o" | "ɛ" | "ø" | "y"));
        // a doubled consonant letter is one sound ("ss", "tt", "mm"); a doubled vowel is long
        let doubled = is_letter(c) && n1 == Some(c) && !matches!(ph, Ph::Vowel(_)) && !matches!(ph, Ph::Fixed(p) if VOWEL_SOUNDS.contains(&p));
        out.push(Tok {
            letters: i..i + if doubled { 2 } else { len },
            ph,
            long,
            doubled,
        });
        i += if doubled { 2 } else { len };
    }
    // h after a vowel lengthens it and is not a sound of its own; elsewhere it is [h]
    let mut k = 0;
    while k < out.len() {
        if out[k].ph == Ph::H {
            if k > 0 && matches!(out[k - 1].ph, Ph::Vowel(_) | Ph::Fixed(_)) {
                out[k - 1].long = true;
                out.remove(k);
                continue;
            }
            out[k].ph = Ph::Fixed("h");
        }
        k += 1;
    }
    out
}

/// The stressed syllable's ordinal (see the module docs' rules).
fn stressed_syllable(w: &[char], syls: &[Syl], toks: &[Tok]) -> usize {    let n = syls.len();
    if n <= 1 {
        return 0;
    }
    let word: String = w.iter().collect();
    // suffixes a loan puts the stress on: (suffix, syllables from the end)
    for (suf, back) in [("ieren", 2usize), ("iert", 1), ("ion", 1), ("tät", 1), ("ismus", 2), ("ist", 1), ("ent", 1), ("ant", 1), ("ei", 1), ("ie", 1), ("iv", 1), ("ell", 1), ("ur", 1)] {
        if word.ends_with(suf) {
            return n.saturating_sub(back);
        }
    }
    // an unstressed prefix: the stem starts after it
    for pre in ["ge", "be", "ver", "er", "zer", "ent", "emp", "miss"] {
        let cut = pre.chars().count();
        // words in ge- and be- whose first syllable is the stem (gehen, besser)
        if matches!(pre, "ge" | "be") && STRESSED_GE_BE.contains(&word.as_str()) {
            return 0;
        }
        // ent- and emp- are stems of their own in short words (Ente, Entchen, Engel)
        if matches!(pre, "ent" | "emp") && n < 3 {
            return 0;
        }
        if word.len() > cut + 1 && word.starts_with(pre) {
            if let Some(k) = syls.iter().position(|s| toks[s.nucleus].letters.start >= cut) {
                return k;
            }
        }
    }
    0
}

/// Whether an unstressed e is the schwa of an ending or the prefixes ge- and be-
fn is_schwa(c: char, k: usize, syls: &[Syl], toks: &[Tok], stressed: usize, w: &[char]) -> bool {
    if c != 'e' || k == stressed {
        return false;
    }
    // a word's last syllable: -e -en -em -el -er -es -et (Stimme, Atem, Wasser)
    if k + 1 == syls.len() {
        return true;
    }
    // "ge" or "be" as a syllable of its own, wherever it sits (gebaut, aufgegangen, besuchen)
    let a = syls[k].onset.first().map(|&i| toks[i].letters.start).unwrap_or(toks[syls[k].nucleus].letters.start);
    let b = syls[k].coda.last().map(|&i| toks[i].letters.end).unwrap_or(toks[syls[k].nucleus].letters.end);
    b - a == 2 && w.get(a + 1) == Some(&'e') && w.get(a).is_some_and(|c| matches!(c, 'g' | 'b'))
}

/// One word's syllables.
fn read_word(typed: &str) -> Vec<Syllable> {
    let w: Vec<char> = typed.to_lowercase().chars().collect();
    let shown: Vec<char> = typed.chars().collect();
    let toks = tokenize(&w);
    let set = syllabify(&toks);
    if set.is_empty() {
        return Vec::new();
    }
    let stressed = stressed_syllable(&w, &set, &toks);
    // the letters each syllable is written with, decided before a sound moves: a doubled consonant
    // is one sound but two letters ("Was-ser", "schwim-men")
    let texts: Vec<String> = set
        .iter()
        .enumerate()
        .map(|(k, s)| {
            let mut a = s.onset.first().map(|&i| toks[i].letters.start).unwrap_or(toks[s.nucleus].letters.start);
            let mut b = s.coda.last().map(|&i| toks[i].letters.end).unwrap_or(toks[s.nucleus].letters.end);
            if s.onset.first().is_some_and(|&i| toks[i].doubled) {
                a += 1;
            } else if s.onset.is_empty() && k > 0 && set[k - 1].coda.last().is_some_and(|&i| toks[i].doubled) {
                a = toks[*set[k - 1].coda.last().unwrap()].letters.start + 1;
            }
            if s.coda.last().is_some_and(|&i| toks[i].doubled) {
                b -= 1;
            }
            shown.get(a..b).map(|l| l.iter().collect()).unwrap_or_default()
        })
        .collect();
    // inside a word, a coda affricate moves into the next syllable's onset: "Köpf-chen" is
    // [kœ] [pf.çən], as German says it (Pflaume begins a syllable with [pf]). On a short note the
    // affricate is otherwise a few milliseconds at the syllable's end, under the consonant after it
    let had_coda: Vec<bool> = set.iter().map(|s| !s.coda.is_empty()).collect();
    let mut syls = set;
    for k in 1..syls.len() {
        let last = syls[k - 1].coda.last().copied();
        if let Some(i) = last {
            if matches!(toks[i].ph, Ph::Fixed("pf" | "ts" | "tʃ")) && !syls[k].onset.is_empty() {
                syls[k - 1].coda.pop();
                syls[k].onset.insert(0, i);
            }
        }
    }
    let mut out: Vec<Syllable> = Vec::with_capacity(syls.len());
    for (k, s) in syls.iter().enumerate() {
        let nuc = &toks[s.nucleus];
        // a final unstressed -er is [ɐ]: Wasser, Kinder
        let final_er = k != stressed
            && k + 1 == syls.len()
            && matches!(nuc.ph, Ph::Vowel('e'))
            && s.coda.len() == 1
            && toks[s.coda[0]].ph == Ph::R;
        // an open syllable's vowel is long and tense (Va-ter, Ta-ge, mir, da): no coda, or only an r
        // that a singer drops. A syllable whose affricate moved on was closed when its vowel was
        // sung ("Köpf"), so it stays short.
        let open = if s.coda.is_empty() {
            !had_coda[k]
        } else {
            s.coda.iter().all(|&i| toks[i].ph == Ph::R)
        };
        let (base, long) = match nuc.ph {
            Ph::Fixed(p) => (p, nuc.long),
            Ph::Vowel(_) if final_er => ("ɐ", false),
            Ph::Vowel(c) if is_schwa(c, k, &syls, &toks, stressed, &w) => ("ə", false),
            Ph::Vowel(c) if nuc.long || open => (long_vowel_sound(c), true),
            Ph::Vowel(c) => (vowel_sound(c), false),
            _ => ("ə", false),
        };
        let mut syl = Syllable {
            nucleus: Segment {
                ipa: base.to_string(),
                length: long.then_some(LONG),
                stress: Some(u8::from(k == stressed)),
                ..Default::default()
            },
            ..Default::default()
        };
        for (p, &i) in s.onset.iter().enumerate() {
            let t = &toks[i];
            let next = s.onset.get(p + 1).map(|&j| &toks[j]);
            let ipa = match t.ph {
                Ph::S if next.is_some_and(|n| matches!(n.ph, Ph::Fixed("p" | "t"))) => "ʃ",
                Ph::S => "z",
                Ph::R => "ʁ",
                Ph::Ch => ch_sound(&toks, i, &w),
                Ph::Devoice(p) => p,
                Ph::Fixed(p) => p,
                _ => "",
            };
            if !ipa.is_empty() {
                syl.onset.push(Segment::new(ipa));
            }
        }
        // a word that begins with a vowel gets the glottal stop German gives it
        if k == 0 && s.onset.is_empty() {
            syl.onset.push(Segment::new("ʔ"));
        }
        let mut r_dropped = false;
        for (p, &i) in s.coda.iter().enumerate() {
            let t = &toks[i];
            let ipa = match t.ph {
                Ph::S => "s",
                Ph::Devoice(p) => match p {
                    "b" => "p",
                    "d" => "t",
                    "g" => "k",
                    "v" | "z" => "f",
                    _ => "s",
                },
                // a coda r before a consonant keeps its [ʁ] (Stern, hart); a word-final one is
                // dropped and lengthens the vowel (mir, für), as German singers do
                Ph::R if p + 1 < s.coda.len() => "ʁ",
                Ph::R => {
                    r_dropped = true;
                    ""
                }
                Ph::Ch => ch_sound(&toks, i, &w),
                Ph::Fixed(p) => p,
                _ => "",
            };
            if !ipa.is_empty() {
                syl.coda.push(Segment::new(ipa));
            }
        }
        if r_dropped && base != "ɐ" {
            syl.nucleus.length = Some(LONG);
        }
        syl.text = texts.get(k).filter(|t| !t.is_empty()).cloned().unwrap_or_else(|| shown[nuc.letters.clone()].iter().collect());
        out.push(syl);
    }
    out
}

/// Lyrics → sung syllables with Latin script read as German ([`super::syllables::Lang::De`]);
/// other scripts are routed as usual, and no dictionary is needed.
pub fn lyrics_to_syllables(text: &str) -> Vec<Syllable> {
    super::syllables::lyrics_in(text, &|_: &str, _: bool| Vec::<Segment>::new(), &super::mandarin::MandarinLexicon::new(), super::syllables::Lang::De)
}

/// German text → phrases of segments, for Speak: punctuation breaks phrases as in English.
pub fn to_phrases(text: &str) -> Vec<Phrase> {
    let mut phrases = Vec::new();
    let mut words: Vec<String> = Vec::new();
    let mut flush = |delim: &str, words: &mut Vec<String>| {
        let mut segs: Vec<Segment> = Vec::new();
        let mut said: Vec<String> = Vec::new();
        for w in words.drain(..) {
            let syls = read_word(&w);
            for s in syls {
                segs.extend(s.onset);
                segs.push(s.nucleus);
                segs.extend(s.coda);
            }
            let Some(last) = segs.last_mut() else { continue };
            last.word_end = Some(true);
            said.push(w);
        }
        if segs.is_empty() {
            return;
        }
        let pause = if delim.contains(['.', '!', '?']) {
            0.35
        } else if !delim.is_empty() {
            0.18
        } else {
            0.3
        };
        phrases.push(Phrase { segments: segs, intonation: Intonation::Statement, pause, words: said });
    };
    for part in split_keeping(&text.replace('’', "'"), is_phrase_punct) {
        if !part.is_empty() && part.chars().all(is_phrase_punct) {
            flush(&part, &mut words);
        } else {
            words.extend(part.split(|c: char| !(is_letter(c) || c == '\'')).map(|w| w.trim_matches('\'')).filter(|w| w.chars().any(is_letter)).map(str::to_string));
        }
    }
    flush("", &mut words);
    phrases
}

/// The German front end for the lyrics router ([`super::syllables::read_lyrics`]). German is
/// written in Latin letters, so the router can't tell it from English by script: the player
/// chooses it ([`super::syllables::Lang`]).
pub struct German;

impl FrontEnd for German {
    fn starts(&self, c: char) -> bool {
        is_letter(c) || c == '\''
    }
    fn continues(&self, c: char) -> bool {
        self.starts(c) || c == '-'
    }
    fn word(&self, tok: &str) -> Vec<Syllable> {
        self.word_after(tok, None)
    }
    /// Typed hyphens split a word your way ("Ent-chen"), as in English and Turkish.
    fn word_after(&self, tok: &str, _prev: Option<&str>) -> Vec<Syllable> {
        let mut out = Vec::new();
        for part in tok.split('-').filter(|p| p.chars().any(is_letter)) {
            out.append(&mut read_word(part));
        }
        out
    }
}
