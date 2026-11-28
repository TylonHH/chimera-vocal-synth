# POC: eigene und vorhandene Songs auf Deutsch

Dieses Verzeichnis ist die POC-Umgebung für CHIMERA auf Deutsch: ein Front-End für deutsche
Schrift, zwei fertige Songs, ein Duett und die 9:16-Videos dazu.

## Was gebaut wurde

| Was | Wo | Status |
|---|---|---|
| Deutscher Text → IPA (Graphem-zu-Phonem) | `crates/chimera/src/phonetics/german.rs` | neu, getestet, von einem Muttersprachler noch nicht gehört |
| Deutsch als Sprache im Router (`Lang::De`) | `crates/chimera/src/phonetics/syllables.rs` | neu |
| EN/DE/TR-Umschalter, Sprechen auf Deutsch | `src/wasm/types.ts`, `src/ui/components/LangPick.tsx`, `src/ui/speech.ts` | neu |
| `chimera syllables "…" de` | `crates/chimera-cli` | neu |
| Zwei Songs + ein Duett | `poc/songs/`, `poc/bin/song.ts` | fertig gerendert |
| 9:16-Videos | `poc/out/*.mp4` | fertig |

Die Engine selbst ist unverändert: alle deutschen Laute (ʁ ç x ts pf ʃ ʒ ŋ ʔ y ø œ ɐ ə ɪ ɛ ɔ ʊ)
gibt es im Inventar schon, weil Koreanisch, Japanisch und Mandarin sie brauchten. Deutsch ist
deshalb reine Phonologie – genau der Weg, den `docs/language-front-ends.md` für eine neue Sprache
vorsieht.

## Schnellstart

```powershell
# einmalig: die Engine bauen (Docker, Linux-Container: CLI + wasm)
poc\bin\build.bat

# deutsche Silben prüfen (schnellster Test des Front-Ends)
bun poc\bin\syl.ts "Alle meine Entchen schwimmen auf dem See"

# einen Song rendern (Melodie + deutsche Lyrics als JSON)
poc\bin\chimera.bat render notes poc/songs/alle-meine-entchen.json poc/out/entchen male

# die App mit den Songs
bun x vite --port 5317
#   http://127.0.0.1:5317/            Sing / Speak: EN · DE · TR
#   http://127.0.0.1:5317/?show=nacht  Duett, zwei 3D-Köpfe
```

## Eigene Songs

**Eine Melodie tippt man nicht, man nimmt sie aus einer Notation.** Ein Song ist hier eine
ABC-Datei (das Textformat, in dem Volkslied-Archive wie abcnotation.com ihre Tausende Tunes haben)
plus die Silben in ihrer `w:`-Zeile:

```
X:1
T:Alle meine Entchen
M:2/4
L:1/8
Q:1/4=104
K:C
C D E F G2 G2 | A A A A G4 | A A A A G4 | F F F F E2 E2 | D D D D C4 |]
w: Al-le mei-ne Ent-chen schwim-men auf dem See, schwim-men auf dem See, Köpf-chen in das Was-ser, Schwänz-chen in die Höh.
```

Ein Befehl von der Datei zum 9:16-Video:

```powershell
bun poc\bin\song.ts poc\songs\alle-meine-entchen.abc both
```

Das macht: ABC → Melodie-JSON (`abc-to-notes.ts`: Tonhöhen, Notenwerte, Taktart, `Q:`-Tempo) →
Offline-Render mit Telemetrie → Duett-Show → Abfilmung der Show-Seite. Einzelteile:

```powershell
bun poc\bin\abc-to-notes.ts tune.abc poc\songs\tune.json de --bpm 96
poc\bin\chimera.bat render notes poc/songs/tune.json poc/out/tune male --tele public/shows/tune/male.tele
bun poc\bin\make-show.ts tune "Titel" "Maennerstimme:poc/songs/tune.json:poc/out/tune.wav:public/shows/tune/male.tele"
bun poc\bin\record-show.ts tune poc\out\tune-9x16.mp4
```

Von Hand geschriebene Melodien gehen weiter: `{"bpm", "lang": "de", "lyrics", "notes": [[midi, beats], …]}`
(MIDI-Nummern, Beats als Viertel; `midi <= 0` ist eine Pause, die die Phrase trennt). `~` hält einen
Vokal über die nächste Note. Eine MusicXML-Datei wandelt `bun tools/musicxml-to-notes.ts score.mxl P1 --out p1.json`.

Zwei Dinge, die man wissen muss:

- **Der Rhythmus kommt aus den Notenwerten.** Eine aus dem Gedächtnis getippte Melodie klingt falsch
  („Alle meine Entchen" ist `C D E F` als **Achtel**, nicht als Viertel) – deshalb ABC statt Tippen.
- Die **App** (Sing) singt getippte Wörter zu ihren *eingebauten* Tunes; eine eigene Melodie spielt
  nur der CLI-/Show-Weg. Wer im Browser mit eigener Melodie singen will, nimmt `?show=<id>`.
- Ein neues Show-Verzeichnis sieht der Dev-Server erst nach einem Neustart (Vite liest `public/`
  beim Start). `record-show.ts` startet sich dafür selbst einen Server auf 5390.

## Hintergrundmusik

Zwei Wege, beide per Kommandozeile:

**Strudel** (das ist strudel.cc, dieselbe Engine): eine `.strudel`-Datei ist ganz normaler
Strudel-Code — Samples, Synths, Filter, Effekte — und wird offline gerendert, nicht in Echtzeit.

```powershell
bun poc\bin\song.ts poc\songs\alle-meine-entchen.abc both --strudel poc\songs\alle-meine-entchen.strudel
bun poc\bin\strudel.ts poc\songs\tune.strudel poc\out\backing.wav --bpm 104
```

`poc\songs\alle-meine-entchen.strudel` ist die Vorlage: ein Zyklus = ein Takt, `<c2 c2 f2 c2 g2>`
wandert mit den fünf Takten des Liedes mit, Drums, Bass, Akkorde, Arpeggio. Den Code kann man in
strudel.cc einfügen, dort weiterdrehen und zurückkopieren. Gerendert wird mit
`renderPatternAudio` (OfflineAudioContext): 12 Sekunden Musik in unter einer Sekunde, deterministisch.

Zwei Eigenheiten, die man kennen muss:

- **Ein Render pro Seite.** `renderPatternAudio` tauscht den AudioContext aus; ein zweiter Render
  auf derselben Seite scheitert. `strudel.ts` öffnet deshalb für jeden Lauf eine frische Seite.
- **Delay und Hall fehlen im Offline-Render.** Strudel 1.3 baut die Effekt-Sends für den Live-Context
  und kann sie nach dem Tausch nicht verbinden (`InvalidAccessError`); mit `.delay()`/`.room()` wird
  der Render sogar still. Filter, Samples, Synths und Verzerrer funktionieren. `strudel.ts` legt
  deshalb Echo und einen Falt-Hall (`afir` mit synthetischem Impuls) in ffmpeg darüber — abschaltbar
  mit `--fx off`.

**Chiptune**, ohne Abhängigkeit: `backing.ts` legt aus derselben Melodie-Datei Dreieck-Bass,
Quadrat-Akkorde, Arpeggio und Rausch-Drums.

```powershell
bun poc\bin\song.ts poc\songs\alle-meine-entchen.abc both --music --chords "C F C F C" --drums basic
```

Akkorde: einer pro Takt (4 Beats), dann wieder von vorn; `C`, `Am`, `G7`, `F#m`, `C/E` werden
gelesen. Drums: `none`, `basic` oder `busy`. Beide Wege legen die Begleitung mit 0,35 unter die
Stimme (eine Zeile in `song.ts`).

Wer echte Schlagzeug-Gesten statt Samples will: `poc\bin\chimera.bat render beatbox` nimmt ein
Pattern (`"boots and cats"`, `"b t k s"`) und rendert es mit derselben Körperphysik wie die Stimme –
das lässt sich genauso unter den Song mischen.

Hinweis zur Lizenz: `@strudel/*` ist **AGPL-3.0**. Für dieses lokale POC unkritisch, aber die
Harness-Seite gehört nicht in den App-Build — sonst greift die Lizenz auf die App.

## Videos

Zwei Wege, beide 9:16:

```powershell
# 1. die App nimmt selbst auf: Record video auf der Sing-Seite (720×1280, H.264 + AAC)
bun poc\bin\record-sing.ts "Guten Abend, gut Nacht, von Englein bewacht" poc\out\guten-abend.mp4

# 2. ein Song oder Duett als Video: die Show-Seite abfilmen (1080×1920), Ton aus dem Render
bun poc\bin\record-show.ts nacht poc\out\nacht-9x16.mp4
```

`record-sing.ts` steuert die echte Seite (DE wählen, Text setzen, Record video drücken) und speichert
den Clip, den die App anbietet – dort kommt die Melodie aus dem eingebauten Tune, nicht aus einer
Datei. `record-show.ts` filmt `?show=<id>` mit Zeitstempeln pro Frame ab und legt die gerenderte
Mischung darunter: Bild und Ton stammen aus demselben Render.

## Was gut klingt und was noch nicht

Gut: deutsche Vokale (a e i o u ä ö ü als kurz/lang), ich/ach-Laut, sch, z, pf, Knacklaut vor
Vokal, Auslautverhärtung, -er als [ɐ], offene Silben lang.

Noch nicht:

- **eu/äu wird [ɔɪ]** gesungen; das deutsche [ɔʏ] kennt der Planer nicht. Näher wäre ein neuer
  Diphthong im Inventar (eine Zeile in `planner.rs`, `vowel_data.rs` und eine Kalibrierung).
- **ü wird [y]** (statt [ʏ]) – gleicher Vokal, nur etwas geschlossener; ʏ fehlt im Inventar.
- **Vokallänge nach Schreibung**, nicht nach Wort: „Tag" wird kurz gesungen.
- **Fremdwörter** werden deutsch gelesen („Vase" → [ˈfaːzə]).
- **keine Ausnahmenliste**: Homographen („modern"), Eigennamen und Betonung in Komposita rät das
  Front-End. Die Betonungsregel hat nur eine kleine Liste häufiger ge- / be-Wörter.
- **Kein deutscher Sprech-Rhythmus**: Speak nutzt die englische Prosodie (assen, Pausen), nur die
  Laute sind deutsch.

Das ist der Punkt, an dem ein Muttersprachler das Ohr leihen sollte: `docs/language-front-ends.md`
verlangt das für jede neue Sprache, und die Regeln sind bewusst konservativ (Duden-Lautung), nicht
bairisch oder berlinernd.

## Rechte

Die mitgelieferten Texte sind gemeinfrei („Alle meine Entchen", „Guten Abend, gut Nacht") oder
eigene Zeilen (`poc/songs/nacht-*.json`). `public/shows/` und `poc/out/` sind nicht im Git: dort
landen Aufnahmen, und für fremde Songs braucht es die Rechte.
