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
| Zwei Songs + ein Duett | `poc/songs/`, `poc/bin/make-show.ts` | fertig gerendert |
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

Ein Song ist eine JSON-Datei: `bpm`, `lang: "de"`, `lyrics`, und `notes` als `[midi, beats]`-Paare
(`midi <= 0` = Pause, die die Phrase trennt). Eine Silbe pro klingender Note.

```json
{
  "bpm": 100,
  "lang": "de",
  "lyrics": "Alle meine Entchen schwimmen auf dem See",
  "notes": [[60, 1], [62, 1], [64, 1], [65, 1], [67, 1], [67, 2]]
}
```

Zeilenumbrüche, Kommas und Punkte setzen Atempausen. Ein Bindestrich trennt Silben von Hand
(`Ent-chen`), `~` hält einen Vokal über die nächste Note (Melisma). Eine Melodie aus einer
MusicXML-Datei macht `bun tools/musicxml-to-notes.ts score.mxl P1 --out p1.json`.

## Videos

Zwei Wege, beide 9:16:

```powershell
# 1. die App nimmt selbst auf: Record video auf der Sing-Seite (720×1280, H.264 + AAC)
bun poc\bin\record-sing.ts "Guten Abend, gut Nacht, von Englein bewacht" poc\out\guten-abend.mp4

# 2. ein Duett als Video: das Show-Verzeichnis rendern, dann die Seite abfilmen
bun poc\bin\record-show.ts nacht poc\out\nacht-9x16.mp4
```

`record-sing.ts` steuert die echte Seite (DE wählen, Text setzen, Record video drücken) und speichert
den Clip, den die App anbietet. `record-show.ts` filmt `?show=<id>` mit Zeitstempeln pro Frame ab und
legt die gerenderte Mischung darunter – Bild und Ton kommen aus derselben Aufnahme.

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
