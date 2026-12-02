# Kennzahlen für ein Board – vorbereitet, noch nicht gebaut

Stand v0.10.0. Dieses Papier sammelt, welche Kennzahlen FollowUp für ein Board zeigen könnte, woher die Daten kommen und was
vor dem Bau noch zu entscheiden ist. Gebaut ist davon nichts; vorbereitet ist, dass die Daten dafür ab jetzt anfallen.

## Was ab v0.10.0 aufgezeichnet wird

| Daten | Wo | Seit |
| --- | --- | --- |
| Beginn einer Karte (zum ersten Mal aus der Ideensammlung) | `cards.started_at` | v0.10.0; ältere Karten aus dem Verlauf nachgetragen |
| Abschluss (in einer Erledigt-Spalte; wieder hinaus: leer) | `cards.finished_at` | v0.10.0; ältere aus dem Eintritt in die Spalte |
| Angelegt | `cards.created_at` | v0.1.0 |
| Jede Verschiebung mit Zeit, von, nach (Kennungen der Spalten) | `history` `card.move` `{ from, to, fromId, toId }` | Zeit und Namen seit v0.4.0, Kennungen seit v0.10.0 |
| Blockiert und wieder frei | `history` `card.blocked`, `card.unblocked` | v0.6.0 |
| Schätzung je Karte und ihre Änderungen | `cards.estimate_minutes`, `history` `card.estimate` | v0.10.0 |
| Erfasste Arbeit je Karte, Person und Tag | `card_time` `{ minutes, spent_on, author }` | v0.10.0 |
| Ideensammlung, Erledigt-Spalten, WIP-Limiten | `meta.backlog_column`, `columns` | v0.10.0, v0.1.0 |

Der Verlauf hält höchstens 5000 Zeilen (`HISTORY_MAX` in `db.js`). Für Kennzahlen über lange Zeit reicht das bei einem
lebhaften Board nicht; siehe Frage 3.

## Vorschläge

| # | Kennzahl | Was sie zeigt | Daten | Aufwand |
| --- | --- | --- | --- | --- |
| K1 | **Durchlaufzeit** (Cycle Time) | Tage von Beginn bis Abschluss je Karte, als Punktwolke über die Zeit mit 50 %-, 85 %- und 95 %-Linie | `started_at`, `finished_at` | klein |
| K2 | **Vorlaufzeit** (Lead Time) | Tage vom Anlegen bis zum Abschluss | `created_at`, `finished_at` | klein |
| K3 | **Durchsatz** (Throughput) | abgeschlossene Karten je Woche, als Säulen | `finished_at` | klein |
| K4 | **Burnup** | über die Zeit: Umfang (alle Karten oder geschätzte Stunden) und Erledigtes, zwei Linien | `created_at`, `finished_at`, Schätzung | mittel |
| K5 | **Burndown** | was bis zu einem Zieldatum noch offen ist, gegen die ideale Linie; braucht ein Ziel (Datum, Umfang) | wie K4, dazu ein Ziel je Board | mittel |
| K6 | **Kumulatives Flussdiagramm** (CFD) | Zahl der Karten je Spalte über die Zeit, gestapelt; Engpässe als breiter werdende Bänder | `card.move` mit `fromId`/`toId` | mittel |
| K7 | **Alter der Arbeit** (Aging WIP) | jede Karte in Arbeit als Punkt: Spalte gegen Tage seit Beginn, mit den Linien aus K1 | `started_at`, Spalte | klein |
| K8 | **WIP über die Zeit** | Karten in Arbeit je Tag gegen die Limiten | `card.move` | mittel |
| K9 | **Flusseffizienz** | Anteil der Zeit, in der eine Karte nicht blockiert war; Zeit je Spalte | `card.blocked`/`unblocked`, `card.move` | mittel |
| K10 | **Schätzgenauigkeit** | erfasste Zeit gegen Schätzung je abgeschlossener Karte | Schätzung, `card_time` | klein |
| K11 | **Zeit je Person und Woche** | erfasste Arbeit nach Person und Tag | `card_time` | klein |
| K12 | **Prognose** (Monte Carlo) | «wann sind diese 20 Karten fertig?» aus dem Durchsatz der letzten Wochen, mit Wahrscheinlichkeiten | `finished_at` | mittel |
| K13 | **Bahnen und Tags** | K1 und K3 je Serviceklasse (Bahn) oder Tag, etwa Expedite gegen Standard | wie K1, K3 | klein, auf K1/K3 |

Empfohlene Reihenfolge: K1, K3 und K7 zuerst (sie brauchen nur Beginn und Abschluss und beantworten «wie schnell, wie viel, was
hängt»), dann K6 und K4, dann der Rest.

## Fragen vor dem Bau

1. **Wo:** eine eigene Ansicht «Kennzahlen» (Menü «Board ▾» oder ein Knopf neben dem Board), ein Dialog oder ein Ausdruck?
2. **Zeitraum:** fest (letzte 30, 90 Tage) oder wählbar; zählen Kalendertage oder Arbeitstage?
3. **Verlauf:** reicht die Grenze von 5000 Zeilen, oder sollen Verschiebungen für Kennzahlen getrennt und ohne Grenze aufbewahrt
   werden (eine eigene Tabelle `card_moves`, Schema 8)?
4. **Burndown:** woher kommen Zieldatum und Umfang (je Board, je Tag oder je Bahn)?
5. **Diagramme:** ohne Bibliothek (eigenes SVG, wie die Druckansicht) – so bleibt FollowUp ohne Abhängigkeiten.
6. **Export:** Kennzahlen auch als CSV, und für Agenten als Werkzeug (`get_metrics`)?
