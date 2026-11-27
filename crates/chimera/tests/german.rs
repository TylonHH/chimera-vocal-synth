//! German G2P: letters to sounds, ch, s, r, Auslautverhärtung, syllables, long vowels and the
//! lyrics front end.
use chimera::phonetics::german::{lyrics_to_syllables, to_phrases};
use chimera::phonetics::syllables::{Lang, lyrics_in};
use chimera::phonetics::mandarin::MandarinLexicon;
use chimera::phonetics::Syllable;

/// A word's syllables as IPA, a stress mark before a stressed one, ː after a long vowel, `.`
/// between syllables.
fn shown(syls: &[Syllable]) -> String {
    syls.iter()
        .map(|s| {
            let onset: String = s.onset.iter().map(|o| o.ipa.as_str()).collect();
            let coda: String = s.coda.iter().map(|c| c.ipa.as_str()).collect();
            format!("{}{}{}{}{}", onset, if s.nucleus.stress == Some(1) { "ˈ" } else { "" }, s.nucleus.ipa, if s.nucleus.length.is_some() { "ː" } else { "" }, coda)
        })
        .collect::<Vec<_>>()
        .join(".")
}

/// One word, as `lyrics_to_syllables` reads it.
fn w(text: &str) -> String {
    shown(&lyrics_to_syllables(text))
}

#[test]
fn letters_map_to_sounds() {
    assert_eq!(w("See"), "zˈeː");
    assert_eq!(w("Tag"), "tˈak");
    assert_eq!(w("Straße"), "ʃtʁˈaː.sə");
    assert_eq!(w("Vater"), "fˈaː.tɐ");
    assert_eq!(w("Wasser"), "vˈas.ɐ");
    assert_eq!(w("Höh"), "hˈøː");
    assert_eq!(w("Bücher"), "bˈyː.çɐ");
}

#[test]
fn ch_is_front_back_or_diminutive() {
    assert_eq!(w("ich"), "ʔˈɪç");
    assert_eq!(w("Buch"), "bˈʊx");
    assert_eq!(w("Nacht"), "nˈaxt");
    assert_eq!(w("Milch"), "mˈɪlç");
    // -chen is always [ç], whatever the vowel before it
    assert_eq!(w("Entchen"), "ʔˈɛnt.çən");
    assert_eq!(w("Mädchen"), "mˈɛt.çən");
    assert_eq!(w("Schwänzchen"), "ʃvˈɛnts.çən");
}

#[test]
fn s_is_sharp_before_p_t_voiced_at_an_onset_and_s_in_a_coda() {
    assert_eq!(w("Stern"), "ʃtˈɛʁn");
    assert_eq!(w("Sprache"), "ʃpʁˈaː.xə");
    assert_eq!(w("lesen"), "lˈeː.zən");
    assert_eq!(w("was"), "vˈas");
    assert_eq!(w("nichts"), "nˈɪçts");
}

#[test]
fn a_coda_devoices_and_drops_its_r() {
    assert_eq!(w("gibt"), "gˈɪpt");
    assert_eq!(w("und"), "ʔˈʊnt");
    assert_eq!(w("brav"), "bʁˈaf");
    assert_eq!(w("für"), "fˈyː");
    assert_eq!(w("mir"), "mˈiː");
    // before a consonant the r keeps its [ʁ]
    assert_eq!(w("hart"), "hˈaʁt");
}

#[test]
fn syllables_split_before_a_single_consonant_and_at_a_doubled_one() {
    assert_eq!(w("schwimmen"), "ʃvˈɪm.ən");
    assert_eq!(w("Köpfchen"), "kˈœpf.çən");
    assert_eq!(w("Atem"), "ʔˈaː.təm");
    assert_eq!(w("Mensch"), "mˈɛnʃ");
}

#[test]
fn prefixes_and_endings_take_the_schwa() {
    assert_eq!(w("gebaut"), "gə.bˈaʊt");
    assert_eq!(w("Stimme"), "ʃtˈɪm.ə");
    assert_eq!(w("halten"), "hˈal.tən");
    // ent- is the stem of a short word and a prefix of a longer one
    assert_eq!(w("Ente"), "ʔˈɛn.tə");
}

#[test]
fn english_is_unchanged_and_german_is_a_choice() {
    let de = lyrics_in("Alle meine Entchen", &|_: &str, _: bool| Vec::new(), &MandarinLexicon::new(), Lang::De);
    assert_eq!(shown(&de), "ʔˈal.ə.mˈaɪ.nə.ʔˈɛnt.çən");
    let en = lyrics_in("Alle meine Entchen", &|_: &str, _: bool| Vec::new(), &MandarinLexicon::new(), Lang::En);
    assert_ne!(shown(&en), shown(&de));
}

#[test]
fn phrases_break_at_punctuation() {
    let phrases = to_phrases("Guten Abend, gut Nacht.");
    assert_eq!(phrases.len(), 2);
    assert!(phrases[0].segments.last().is_some_and(|s| s.word_end == Some(true)));
}
