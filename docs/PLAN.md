# Plan: Plattform online bringen (Ärzte, Labore, Krankenhäuser, Patienten)

## Stand 29.11.2026: Endanwender-Test und Android-App

Vor dem Bau der App wurde jede Funktion wie ein echter Nutzer auf einem Handy-Bildschirm (390 und 360 px, Arabisch und Englisch) durchgespielt: als Besucher, Patient, Arzt, Admin, Labor, Apotheke, Blutbank und Krankenhaus, auf einer lokalen Kopie mit Testdaten. Gefunden wurden rund 60 Punkte; die wichtigen sind behoben (PR „app-ready“):

- **Anmeldung:** Codes in arabischen Ziffern (٠١٢٣) werden angenommen; fehlende arabische Fehlermeldungen ergänzt; gesperrte Konten erfahren mit richtigem Passwort, dass sie gesperrt sind.
- **Startseite:** zeigt alle Dienste (Ärzte, Notdienst-Apotheken, Labor-Preise, Blutspende, Verzeichnis, Notrufnummern) und erkennt, wer angemeldet ist.
- **Ohne Internet:** „Meine Termine“ und „Mein Konto“ sagen „keine Verbindung“, statt leer zu bleiben oder „nicht angemeldet“ zu melden. Unbekannte Adressen zeigen eine Seite mit Weg zurück statt JSON.
- **Termine:** Wird ein Arzt gesperrt, abgeschaltet oder löscht sein Konto, werden seine kommenden Termine beendet und die Patienten informiert. Ärzte bekommen E-Mails bei neuen, verschobenen und abgesagten Terminen. Buchen für eine andere Person (z. B. das eigene Kind). Freier Tag über gebuchten Terminen wird gemeldet.
- **Einrichtungen:** Eine Leistung entfernen (z. B. „Notaufnahme 24 h“) gilt sofort; nur neue Leistungen warten auf den Admin. Pakete mit weniger als 2 Tests verschwinden aus der öffentlichen Liste. Hausbesuche: Ankunftszeit muss im gewählten Zeitfenster liegen; Absagen des Patienten gehen ans Labor.
- **Patienten:** Name im Konto änderbar; Sprache der E-Mails folgt der App; wer die App nutzt, bleibt angemeldet.
- **Handy:** Syrische Monatsnamen (كانون الأول) mit einheitlichen Ziffern, arabische Mehrzahl (صيدليتان, 3 صيدليات), größere Tippflächen, Admin-Tabelle ohne Seitwärts-Scrollen, Zurück-Taste im Admin, Rückfragen vor endgültigen Aktionen.

**Android-App** (`android/`, siehe `android/README.md`): Trusted Web Activity mit Bubblewrap, Paket `com.syriahc.app`, zeigt app.syriahc.com im Vollbild, syriahc.com als zweite Seite. Der Signier-Schlüssel liegt nur auf dem PC des Betreibers (Dokumente\SyriaHC-App). Beide Seiten veröffentlichen `/.well-known/assetlinks.json`; erst nach dem Server-Update öffnet die App ohne Adressleiste.

**Noch offen für den Store:** echte Angaben in `/privacy`, `/imprint` und `/delete-account` (Kontakt-E-Mail, Telefon, Anschrift, verantwortliche Person, Hosting-Firma und Land); Google-Play-Konto als Organisation. Syrien ist als Kontoland bei Google laut Berichten (Sept. 2026) noch nicht wählbar.

## Stand 16.11.2026 (abends): was fertig ist und was offen ist

Die Plattform läuft seit dem 07.11. auf app.syriahc.com, die Website auf syriahc.com. Alle Funktionen aus `docs/STUFE-2.md`, die acht neuen Dienste (PR #34, #35) und PR #36 (Prüf-Checkliste, Anmeldung mit E-Mail-Code, neuer Datenschutz-Entwurf) sind gebaut, getestet und auf dem Server. Was noch fehlt, hängt fast nur an Angaben und Konten, die nur du liefern kannst.

| Teil | Stand | Wer |
|---|---|---|
| A. Betreiber und Serverstandort | **Festgelegt (16.11.):** SyriaHC (صحة تك), Raqqa, Syrien; steht in `/privacy` und `/imprint`. **Offen:** Straße, Kontakt-E-Mail, Telefon, verantwortliche Person, Hosting-Firma und Land des Servers | du |
| B. Datenschutzerklärung | **Neu geschrieben (16.11.)** mit dem echten Datenfluss aller Dienste, weiter als Entwurf. **Offen:** Felder in [Klammern] füllen, rechtliche Prüfung | du + Berater |
| C. Server | ✅ erledigt | – |
| D. Domain | ✅ erledigt | – |
| E. Passwort vergessen, E-Mails | ✅ erledigt (Absender noreply@syriahc.com) | – |
| F. Website mit Plattform verbunden | ✅ erledigt (`PLATFORM_URL` gesetzt) | – |
| G. Prüfablauf | **Gebaut (16.11.):** Freigeben geht erst nach drei Häkchen (Lizenz lesbar und gültig, Lizenznummer stimmt, Rückruf erfolgt); die Häkchen stehen im Verlauf. Vier-Augen-Prinzip nicht gebaut, weil es nur einen Admin gibt | – |
| H. Test mit echten Praxen und Laboren | **Offen.** Ein Labor ist freigegeben (مخبر الأمين, Raqqa). مخبر آلاء wurde am 29.11. endgültig gelöscht | du |
| I. SMS, WhatsApp, Telegram | Code fertig. **Offen:** Konten bei einem SMS-Anbieter oder dem Telegram Gateway. Meta liefert WhatsApp nicht nach Syrien. Bis dahin melden sich Patienten per E-Mail-Code an | du |
| J. Zweiter Faktor | ✅ Admins (Code per E-Mail), Ärzte vor geteilten Gesundheitsdaten | – |
| K. Betrieb | Nächtliche Sicherung und Uptime-Prüfung laufen. **Seit 22.11.:** jede Nacht zusätzlich eine verschlüsselte Kopie in `backups/offsite/`; der Schlüssel liegt nur beim Betreiber. **Offen:** Speicher außerhalb des Servers bestellen und die Kopien dorthin bringen, Wiederherstellung einmal üben | du + Claude |
| L. Lovable-Dateien | ✅ **Gelöscht (16.11.)** aus dem lokalen Ordner; sie waren nie im Repository | – |
| Neu: Anmeldung von Ärzten und Einrichtungen | ✅ **Live (16.11.):** Die E-Mail wird mit einem Code bestätigt, bevor das Konto entsteht. Die Seite verrät nicht mehr, ob eine E-Mail schon ein Konto hat | – |
| Neu: Konto selbst löschen | **Gebaut (16.11.):** in „Mein Konto" und auf `/delete-account` (Pflicht für Google Play). Patienten sofort; Ärzte und Einrichtungen werden abgeschaltet, endgültig mit `npm run delete-account` | – |
| Neu: Betreiberseite, Hinweis „ersetzt keinen Arztbesuch" | **Gebaut (16.11.):** `/imprint`, Hinweis auf Startseite, Arztsuche und Gesundheitsakte | – |
| Neu: Schriften ohne Google | **Gebaut (16.11.):** syriahc.com und syriahealthcare.com laden ihre Schriften vom eigenen Server | – |
| Neu: Arabische Suche | **Gebaut (16.11.):** „احمد" findet „أحمد", ebenso ة/ه, ى/ي und Vokalzeichen | – |
| Neu: Gesundheitsakte herunterladen | **Gebaut (16.11.):** Knopf in der Akte, FHIR-Datei | – |
| Video-Sprechstunde | **Nicht geplant (Entscheidung 16.11.).** `VIDEO` bleibt aus; der Teil wurde aus dem Datenschutz-Entwurf genommen | – |

**Schalter, die auf deine Entscheidung warten** (in `platform/.env` auf dem Server):

| Schalter | Schaltet frei | Voraussetzung |
|---|---|---|
| `HEALTH_FILE=on` | Gesundheitsakte, Teilen mit Ärzten, Spenderregister, Medikamenten-Erinnerungen | geprüfte Datenschutzerklärung (B) |
| `PUSH_PUBLIC_KEY`, `PUSH_PRIVATE_KEY` | Benachrichtigungen auf Handy und Computer | ✅ **gesetzt (16.11.)**; nie neu erzeugen, sonst gehen alle Anmeldungen für Benachrichtigungen verloren |

**Google Play:** braucht ein Google-Konto als Organisation „SyriaHC“ (D-U-N-S-Nummer der Firma). Die App-Hülle ist gebaut (29.11., siehe unten).

### Sicherheitsaudit 16./17.11.2026

Geprüft wurden der Code (Anmeldung, Zugriffsrechte, Dateien und Schnittstellen, Browser, Server und GitHub) und die Abhängigkeiten. Dazu kamen ein Angriffstest gegen eine lokale Kopie und eine Prüfung des Live-Servers von außen, ohne ihn zu belasten.

- **Keine kritischen oder hohen Lücken.**
- **Rechte-Test:** 12 Konten rufen jede Schnittstelle mit den IDs der anderen auf. Kein einziger Aufruf kam an fremde Daten (`platform/test/zz-authz-matrix.test.js`, läuft jetzt bei jedem Testlauf mit).
- **Live-Server:** Header, TLS (nur 1.2 und 1.3), Ports (nur 22, 80, 443), Cookies, Herkunftsprüfung und CORS sind in Ordnung.

**Behoben (PR „Sicherheitsaudit“):**

| Punkt | Vorher | Jetzt |
|---|---|---|
| E-Mail-Anmeldung lahmlegen | 500 Codes für erfundene Adressen sperrten die Anmeldung für alle Patienten eine Stunde lang | Wer ein Konto hat, ist nie betroffen; neue Adressen: höchstens 20 pro Stunde und Netz |
| Admin- und Arzt-Codes erraten | Bis zu 2.400 Versuche am Tag | Höchstens 10 Codes und 30 Versuche am Tag; parallele Anfragen zählen richtig |
| Passwort-Sperre | Ein Angreifer konnte jedes Staff-Konto dauerhaft sperren | Gesperrt wird das Netz, aus dem geraten wird; das ganze Konto erst bei 50 Fehlversuchen pro Stunde aus mehreren Netzen |
| Bestätigung für Gesundheitsdaten (Ärzte) | Galt die ganzen 7 Tage einer Sitzung | Gilt 12 Stunden; ein gemerktes Gerät bestätigt sich selbst neu |
| Viele Buchungen gleichzeitig | Umging die Obergrenzen und blockierte Termine | Zählen und Buchen unter einer Sperre; ebenso bei Hausbesuchen, Warteliste, Kinderprofilen, Medikamenten und Uploads |
| Bewertungen | Ein Arzt konnte schlechte Bewertungen immer wieder melden und so verstecken | Jede Bewertung kann nur einmal gemeldet werden |
| Gesperrte Ärzte | Video, Kalenderdatei und Erinnerungen liefen weiter | Gesperrt |
| Blutspende-Aufrufe | Blieben nach Sperre oder Löschung einer Einrichtung öffentlich | Ausgeblendet; Antworten werden abgelehnt |
| Telefonnummer, Dienste, Notaufnahme | Freigegebene Profile konnten sie ohne Prüfung ändern | Warten auf einen Admin; unveränderte Felder landen nicht mehr in der Prüfung |
| PDF-Prüfung | Ein PDF konnte den Server minutenlang beschäftigen; Skripte ließen sich über mehrfache Filter verstecken | Kaputte Daten werden sofort abgelehnt; Filterketten abgelehnt, „Predictor“ entschlüsselt |
| FHIR-Schnittstelle | Ein 200-Byte-Bundle konnte 1,5 GB Speicher belegen; falsche Datentypen ergaben Serverfehler | Typ- und Größenprüfung vor dem Entpacken; klare Fehlermeldung |
| Abmelden | Das Cookie blieb im Browser stehen (ohne Folgen, die Sitzung war gelöscht) | Wird gelöscht |
| Kleinere Punkte | Name in der Code-E-Mail, Link-Prüfung bei Benachrichtigungen, Dateirechte der Website | Behoben |

**Folgepunkte (PR #41, live seit 22.11.):**

1. **Sicherungen verschlüsseln** (mittel): Jede Nacht entsteht zusätzlich eine mit age verschlüsselte Kopie in `backups/offsite/`. Nur diese Dateien dürfen den Server verlassen (Teil K). Den geheimen Schlüssel hat nur der Betreiber, nie der Server. Die unverschlüsselten Sicherungen bleiben wie bisher auf dem Server. Am 22.11. geprüft: Eine auf dem Server verschlüsselte Sicherung ließ sich mit dem Schlüssel des Betreibers öffnen und war Byte für Byte gleich.
2. **Eigener Datenbank-Benutzer `shc_app`:** Die App darf nur noch Zeilen lesen und ändern. Migrationen laufen vorher in einem eigenen kurzen Container mit dem Besitzer `shc`.
3. **Container gehärtet:** `no-new-privileges` für alle Container. Die App läuft mit schreibgeschütztem Dateisystem und ohne Linux-Rechte; Caddy darf nur noch Port 80 und 443 öffnen. Datenbank und Sicherung hängen in einem internen Netz ohne Internet, das Caddy nicht erreicht. Images sind per Digest festgelegt.
4. **GitHub Actions** sind auf Commit-SHAs festgelegt. Dependabot schlägt einmal im Monat neue Versionen für Actions und Images vor.
5. **SSH bleibt bewusst so:** nur root mit Schlüssel, Passwörter aus, fail2ban an. Ein eigener Admin-Benutzer brächte bei reiner Schlüssel-Anmeldung kaum Schutz dazu, aber die Gefahr, sich auszusperren.
6. **Caddy-Fehlerprotokoll:** geprüft am 17.11., keine Einträge.
7. **Website-Skript:** am 17.11. neu installiert; alle Dateien der Website gehören jetzt root.

---

## Ursprünglicher Plan

Stand: 22.10.2026. Fertig und in `main`: Anmeldung, Profile, Lizenz-Upload und Prüfung für Ärzte und Einrichtungen, Sprechzeiten, Terminbuchung, Arzt-Dashboard und die Übernahme auf syriahc.com. Die Plattform läuft aber noch nirgends öffentlich.

Jeder Teil unten sagt: **was** zu tun ist, **wie**, **wer** es macht (du oder Claude) und **was vorher erledigt sein muss**.

---

## Reihenfolge auf einen Blick

| Phase | Teil | Wer | Braucht vorher |
|---|---|---|---|
| 1 | A. Entscheidungen zu Betreiber und Serverstandort | du | — |
| 1 | B. Datenschutzerklärung und Datenfluss | du + Claude | A |
| 2 | C. Server mieten und einrichten | du + Claude | A |
| 2 | D. Domain app.syriahc.com auf den Server zeigen | du | C |
| 2 | E. Fehlende Funktionen: Passwort vergessen, E-Mails | Claude | — |
| 3 | F. Website mit der Plattform verbinden | du | C, D |
| 3 | G. Prüfablauf für Ärzte und Einrichtungen festlegen | du | — |
| 3 | H. Test mit 2–3 echten Praxen und Laboren | du | B–G |
| 4 | I. SMS und WhatsApp für Patienten | du + Claude | C |
| 4 | J. Zweiter Faktor beim Login für Admins und Ärzte | Claude | E |
| laufend | K. Betrieb: Backups, Überwachung, Updates | du + Claude | C |
| offen | L. Lovable-Dateien im Repository | du | — |

---

## A. Entscheidungen zu Betreiber und Serverstandort

**Was:** Bevor irgendjemand Daten abgibt, muss feststehen, wer die Plattform betreibt und wo die Daten liegen.

**Wie, zu entscheiden:**
1. **Betreiber:** Firma oder Person mit Name, Adresse und Kontakt. Diese Angaben kommen in die Datenschutzerklärung und ins Impressum.
2. **Serverstandort:**
   - *Syrien:* Daten bleiben im Land. Dafür brauchst du einen Anbieter mit Notstrom und stabilem Internet, und Backups an einem zweiten Ort in Syrien.
   - *Deutschland/EU (z. B. Hetzner):* günstig (ca. 5 €/Monat), zuverlässig, DSGVO-konform. Die Daten liegen dann aber nicht in Syrien.
3. **Rechtliche Prüfung:** Sitzt der Betreiber in Deutschland, gilt die DSGVO auch für einen Server in Syrien. Lizenzen sind personenbezogene Daten, Termingründe sind Gesundheitsdaten. Das muss ein Datenschutz-Berater klären, besonders die Übermittlung in ein Land ohne EU-Abkommen.

**Wer:** du (ggf. mit Berater).
**Ergebnis:** Betreiber-Angaben und Serverstandort stehen fest.

---

## B. Datenschutzerklärung und Datenfluss

**Was:** Die Seite `/privacy` ist ein Entwurf mit Platzhaltern in [Klammern]. Sie muss genau beschreiben, was mit den Daten passiert.

**Datenfluss heute:**
- Ein Labor oder Arzt gibt die Daten auf app.syriahc.com ein. Sie werden verschlüsselt (HTTPS) an **deinen Server** geschickt.
- Datenbank auf deinem Server: Name, Adresse, Telefon, Lizenznummer, Leistungen, Kontaktperson, E-Mail, Passwort (nur als Hash).
- Lizenz-Dokumente: AES-256-verschlüsselt auf deinem Server. Nur Admins können sie öffnen, und jedes Öffnen wird protokolliert.
- **Nach deiner Freigabe** holt GitHub zweimal täglich nur die öffentlichen Felder ab (Name, Art, Adresse, Telefon, Leistungen, Öffnungszeiten) und schreibt sie in das **öffentliche** Repository. Die Website zeigt sie an.
- Nie bei GitHub: Dokumente, Lizenznummer, Kontaktperson, E-Mail, Passwort, Prüfnotizen.

**Wie:**
1. Du nennst Claude Betreiber, Kontakt, Serverstandort und Speicherdauer (Vorschlag: Lizenzen bis 1 Jahr nach Löschung des Kontos).
2. Claude schreibt `/privacy` auf Deutsch, Englisch und Arabisch fertig und nimmt den Datenfluss oben auf.
3. Dein Berater prüft den Text.
4. *Optional:* Wenn die öffentlichen Einträge **nicht** im GitHub-Repository liegen sollen, ändert Claude die Website so, dass sie die Liste beim Aufruf direkt vom Server holt. Nachteil: Ist der Server offline, sind die Listen leer.

**Wer:** du liefert die Angaben, Claude schreibt, Berater prüft.
**Aufwand Claude:** ca. 1 Sitzung.

---

## C. Server mieten und einrichten

**Was:** Ein Linux-Server, auf dem Plattform, Datenbank und HTTPS laufen. Alles ist schon als Docker-Paket vorbereitet (`platform/docker-compose.yml`).

**Wie:**
1. Server mieten: Ubuntu 24.04, mindestens 2 GB RAM, 40 GB Festplatte, Ports 80 und 443 offen. In Deutschland z. B. Hetzner CX22, in Syrien ein Anbieter nach Entscheidung A.
2. Docker installieren und den Ordner `platform` auf den Server bringen (`git clone`).
3. `.env` anlegen (`cp .env.example .env`):
   - `APP_DOMAIN=app.syriahc.com`
   - `POSTGRES_PASSWORD`, `OTP_SECRET`, `DOCUMENT_KEY`: jeweils ein langer Zufallswert
   - **`DOCUMENT_KEY` zusätzlich sicher außerhalb des Servers aufbewahren**, z. B. im Passwort-Manager. Ohne ihn sind alle Lizenzen verloren.
4. Starten mit `docker compose up -d --build`.
5. Admin anlegen: `docker compose exec app node src/create-admin.js deine@email "Dein Name"`.
6. Prüfen: https://app.syriahc.com/api/health zeigt `{"ok":true}`.

**Wer:** du mietest den Server, Claude macht die Einrichtung mit dir zusammen (oder direkt per SSH).
**Unsicher:** Wenn der Server in Syrien steht, prüfen, ob Docker Hub und GitHub von dort erreichbar sind. Früher waren sie wegen Sanktionen gesperrt.

---

## D. Domain app.syriahc.com auf den Server zeigen

**Was:** Die Subdomain gibt es bei STRATO schon. Sie muss nur auf den neuen Server zeigen.

**Wie (STRATO → Domainverwaltung → syriahc.com → app.syriahc.com):**
1. Reiter **DNS** → **A-Record** → „andere IP-Adresse" → IP des Servers eintragen.
2. **AAAA-Record:** IPv6 des Servers eintragen oder leeren.
3. Unter **Webserver** die Umleitung bzw. den Platzhalter entfernen.
4. Bis zu 1 Stunde warten. Danach holt der Server automatisch das HTTPS-Zertifikat.

**Wer:** du. **Braucht vorher:** C (die IP-Adresse).

---

## E. Fehlende Funktionen: Passwort vergessen und E-Mails

**Was:** Zwei Lücken vor dem Start:
1. **Passwort vergessen** gibt es nicht. Ein Arzt oder Labor, das sein Passwort verliert, kommt nicht mehr ins Konto.
2. **E-Mails werden nicht verschickt.** Die Seiten versprechen „Wir benachrichtigen Sie per E-Mail", aber Freigabe, Ablehnung und Sperrung lösen keine Mail aus.

**Wie:**
1. Du richtest ein Absender-Postfach ein, z. B. `noreply@syriahc.com` bei STRATO (SMTP ist im Domainpaket enthalten) oder bei einem Versanddienst wie Brevo oder Postmark.
2. Claude baut:
   - E-Mail-Versand über SMTP, in Arabisch und Englisch
   - Mails bei Registrierung, Freigabe, „Änderungen nötig", Sperrung, und an dich bei jeder neuen Einreichung
   - „Passwort vergessen" mit einmaligem Link, 30 Minuten gültig
   - Tests dafür
3. SMTP-Zugangsdaten kommen in `.env`.

**Wer:** du das Postfach, Claude den Code.
**Aufwand Claude:** ca. 1 Sitzung. **Kann sofort starten.**

---

## F. Website mit der Plattform verbinden

**Was:** Damit freigegebene Ärzte und Einrichtungen auf syriahc.com erscheinen und dort der Link „Labor eintragen" auftaucht.

**Wie:**
1. GitHub → Repository → Settings → Secrets and variables → Actions → **Variables** → `PLATFORM_URL` = `https://app.syriahc.com`.
2. Unter Actions den Workflow „Update news and jobs" einmal von Hand starten.
3. Prüfen: syriahc.com/labs.html zeigt den Link „Labor eintragen", nach der ersten Freigabe auch den Eintrag.

**Wer:** du. **Braucht vorher:** C und D.

---

## G. Prüfablauf für Ärzte und Einrichtungen festlegen

**Was:** Die Plattform zeigt dir Lizenz-Dokument und Lizenznummer. Wie gründlich du prüfst, legst du fest. Eine automatische Prüfung bei Ärztekammer oder Gesundheitsministerium gibt es nach unserem Wissen nicht.

**Vorschlag für eine Checkliste:**
1. Lizenz-Dokument lesbar, Name stimmt mit dem Konto bzw. der Einrichtung überein, nicht abgelaufen.
2. Lizenznummer stimmt mit dem Dokument überein.
3. Rückruf unter der angegebenen Praxis- oder Labornummer.
4. Bei Zweifel: Nachfrage bei der Ärztekammer (نقابة الأطباء) oder der Gesundheitsdirektion.
5. Bei Ablehnung immer einen klaren Grund schreiben, denn den sieht der Antragsteller.

**Optional, Claude kann bauen:** die Checkliste als Häkchen im Admin-Bereich, sodass „Freigeben" erst nach allen Häkchen geht. Außerdem mehrere Admins mit Vier-Augen-Prinzip.

**Wer:** du legst fest, Claude baut auf Wunsch.

---

## H. Test mit echten Praxen und Laboren

**Was:** Vor der breiten Ankündigung 2–3 Ärzte und 1–2 Labore den ganzen Weg gehen lassen.

**Wie:**
1. Link `https://app.syriahc.com/staff` schicken.
2. Beobachten: Wo hängen sie? Welche Felder fehlen oder sind unklar?
3. Rückmeldungen an Claude geben, Claude passt Texte und Felder an.
4. Erst danach öffentlich ankündigen.

**Wer:** du. **Braucht vorher:** B bis G.

---

## I. SMS und WhatsApp für Patienten

**Was:** Patienten melden sich per Code auf dem Handy an. Ohne SMS-Anbieter können sie sich in Produktion nicht anmelden. Ärzte und Einrichtungen brauchen das nicht, sie nutzen E-Mail und Passwort.

**Wie:**
1. **SMS:** Einen Anbieter suchen, der zuverlässig an syrische Nummern (+963) liefert, und die Zugangsdaten in `.env` eintragen. Claude passt `platform/src/sms.js` an das Format des Anbieters an.
2. **WhatsApp:** In Syrien wahrscheinlich zuverlässiger und beliebter als SMS.
   - Du: WhatsApp-Business-Konto bei Meta (WhatsApp Cloud API) mit verifizierter Firma anlegen. **Zuerst bei Meta klären, ob das Senden an +963-Nummern erlaubt ist.**
   - Claude baut: Code per WhatsApp, SMS als Ersatz; Terminbestätigungen per WhatsApp.
3. Kosten: ein paar Cent pro Nachricht.

**Wer:** du die Konten, Claude den Code. **Braucht vorher:** C.

---

## J. Zweiter Faktor beim Login

**Was:** Admins sehen alle Lizenzen, deshalb sollte das Passwort allein nicht reichen.

**Wie:** Nach dem Passwort zusätzlich ein Code per E-Mail, eine Authenticator-App oder WhatsApp (wenn I fertig ist). Pflicht für Admins, freiwillig für Ärzte und Einrichtungen.

**Wer:** Claude. **Braucht vorher:** E (E-Mail-Versand).

---

## K. Betrieb: Backups, Überwachung, Updates

**Was und wie:**
1. **Backups:** Der Server legt jede Nacht eine Datenbank-Sicherung und ein Archiv der verschlüsselten Dokumente an (14 Tage). Diese Dateien regelmäßig **an einen zweiten Ort** kopieren (bei Serverstandort Syrien: zweiter Ort in Syrien). Claude kann das automatisieren.
2. **Wiederherstellung einmal üben:** Sicherung auf einem Testrechner zurückspielen und prüfen, dass Lizenzen sich mit dem `DOCUMENT_KEY` öffnen lassen.
3. **Überwachung:** Einen kostenlosen Dienst (z. B. UptimeRobot) https://app.syriahc.com/api/health alle 5 Minuten prüfen lassen, mit Alarm per E-Mail.
4. **Updates:** Nach jeder Änderung in `main` auf dem Server `git pull && docker compose up -d --build` ausführen. Datenbank-Änderungen laufen automatisch. Claude kann das später per GitHub Action automatisieren.

**Wer:** du + Claude.

---

## L. Lovable-Dateien im Repository

**Was:** In deinem lokalen Ordner liegen 10 Dateien, die nicht im Repository sind: `.prettierignore`, `.prettierrc`, `AGENTS.md`, `bun.lock`, `bunfig.toml`, `components.json`, `eslint.config.js`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`. Das ist eine Lovable-Vorlage für eine React-App. Die Website hier ist aber eine einfache HTML-Seite ohne `src/`-Ordner und ohne diese Pakete.

**Entscheidung:** Diese Dateien zu pushen könnte die Lovable-Vorschau oder den Build stören. Claude pusht sie nur, wenn du das ausdrücklich willst. Sonst können sie gelöscht oder per `.gitignore` ausgeschlossen werden.

**Wer:** du entscheidest.

---

## Was Claude sofort machen kann (ohne auf dich zu warten)

1. **E** – E-Mail-Versand und „Passwort vergessen" (sobald du ein Absender-Postfach hast; der Code geht schon vorher)
2. **G** – Prüf-Checkliste im Admin-Bereich
3. **B** – Entwurf der Datenschutzerklärung mit dem echten Datenfluss (Platzhalter für Betreiber bleiben)

## Was nur du machen kannst

1. **A** – Betreiber und Serverstandort entscheiden, Berater fragen
2. **C** – Server mieten
3. **D** – DNS bei STRATO umstellen
4. **I** – SMS-Anbieter und WhatsApp-Business-Konto
5. **L** – Entscheidung zu den Lovable-Dateien
