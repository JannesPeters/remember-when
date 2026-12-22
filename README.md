# Weißt du noch?

Ein deutsches Fotoquiz für die Familie: Auf dem Fernseher erscheinen alte Fotos, auf dem Handy tippt ihr die Antworten. Danach gehört die Bühne der Geschichte hinter dem Bild.

## So spielt ihr

Zum Ausprobieren ohne Mitspielende: auf der Startseite **Demo starten**. Oma, Opa, Lena, Mama, Papa und Onkel Ben spielen mit Beispielfotos mit und antworten automatisch; über **Handy-Ansicht** siehst du das Spiel auf Omas Handy. **Zum Ende** simuliert die restlichen Runden und zeigt direkt das Finale.

1. Auf jedem Handy **Album vorbereiten**. Alte Fotos auswählen und zu jedem eine Frage schreiben. Fragetypen: **Einzelwahl** (genau eine von drei Antworten ist richtig), **Mehrfachauswahl** (mehrere können richtig sein), **Wahr / Falsch** und **Wer hat’s fotografiert?** (alle Mitspielenden stehen automatisch zur Wahl). Unter jedem Foto wählt man den **Bonus für dieses Foto**: Normal, **2× Punkte** oder **🔥 Extra schwer**. Pro Album gibt es ein 2×-Foto und ein Extra-schwer-Foto; ist ein Bonus schon vergeben, ist er bei den anderen Fotos ausgegraut, bis man das Foto wieder auf Normal stellt. Wer keine Fotos hat, rät einfach mit. Gespeicherte Fotos bleiben im Browser, auch nach dem Neuladen.
2. Auf dem Laptop oder Fernseher **Spielleitung öffnen** und den QR-Code zeigen. Die anderen scannen ihn oder geben den achtstelligen Raumcode ein. Sie brauchen nur einen Namen. Ein fertiges Album wird beim Beitritt direkt übertragen. In der Lobby legt die Spielleitung die Erzählzeit fest (15 bis 90 Sekunden, Standard 30). Bis zu 12 Personen können mitspielen. Startet, sobald mindestens zwei Personen verbunden sind und insgesamt mindestens ein Foto im Spiel ist.
3. 2×- und Extra-schwer-Fragen starten auf TV und Handys mit einer kurzen Einblendung (bei „Bewegung reduzieren“ ohne Animation); erst danach lässt sich antworten, und die Antwortzeit beginnt. Danach bleiben Abzeichen, Rahmen und Hinweis sichtbar; Mehrfachauswahl ist mit „Mehrere Antworten möglich“ und Kästchen zum Ankreuzen gekennzeichnet. Während der Frage zeigt die Spielleitung, wer schon geantwortet hat, aber nicht, was gewählt wurde. Sobald alle verbundenen Mitspielenden geantwortet haben, wird die Frage automatisch aufgelöst; die Spielleitung kann auch vorher auflösen. Dann markiert der TV die Antworten an Ort und Stelle: die richtige grün mit Haken, gewählte falsche rot. Daneben steht, wer was gewählt hat und wie schnell, darunter der neue Punktestand mit Richtig/Falsch für alle. Wer richtig liegt, erhält einen Punkt; bei Mehrfachauswahl gibt es einen halben Punkt, wenn nur ein Teil der richtigen Antworten ohne falsche gewählt wurde. Auf einem 2×-Foto zählen alle Punkte doppelt. Bei einer Extra-schwer-Frage bekommt die fragende Person 2 Punkte, wenn niemand ganz richtig liegt, und verliert pro richtiger Antwort einen Punkt. Bei „Wer hat’s fotografiert?“ zeigt der TV während der Frage nicht, wer schon geantwortet hat, damit niemand am Aussetzen erkennt, wem das Foto gehört. Wer das Foto mitgebracht hat, setzt bei seinen eigenen Fragen aus. Nach der letzten Frage zu einem Foto kann die Spielleitung die Erzählzeit starten, pausieren, um 30 Sekunden verlängern oder überspringen. Während der Erzählzeit steht das Foto ohne Fragen und Punktestand im Mittelpunkt. Die Kopfleiste auf dem TV verschwindet vorübergehend; der Zurück-Pfeil bleibt oben links am Foto.

Verwendet möglichst dasselbe WLAN und lasst den Tab der Spielleitung geöffnet. Jede Seite hat eine eigene Adresse (z. B. `#/host/RAUMCODE`), Zurück und Neuladen funktionieren. Wer die Spielleitung verlässt, wird vorher gefragt; über dieselbe Adresse oder „Spielleitung öffnen“ geht das Spiel weiter. Bei einem Neuladen kann derselbe Browser das Spiel fortsetzen; die Handys verbinden sich automatisch erneut. Ein anderer Browser oder ein anderes Gerät übernimmt die Spielleitung nicht. Löschen der Website-Daten entfernt auch gespeicherte Alben und Spiele. Nutzt daher keinen privaten Tab.

## Lokal starten und bereitstellen

```sh
gh cfs -- npm ci --ignore-scripts
npm run dev
npm test
npm run build
```

Der Browser-Test nutzt die laufende lokale App, drei getrennte Chrome-Browserkontexte und den öffentlichen Verbindungsdienst. Startet die App auf `127.0.0.1:5173` und führt `CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" npm run test:browser` aus (unter Linux den Pfad entsprechend anpassen). Mit `SCREENSHOT_DIR=/ein/ordner` speichert der Test zusätzlich Bildschirmfotos von Spielleitung und Handy.

GitHub Pages benötigt die Quelle **GitHub Actions** unter **Settings → Pages** und einen Plan, der Pages für die Sichtbarkeit des Repos unterstützt. Für den Workflow muss **`CFS_NPMRC`** mit der npm-Konfiguration und einer für CI zugelassenen Berechtigung für den CFS-Feed aus der Lockdatei eingerichtet sein. Keine persönlichen Zugangsdaten hinterlegen. Der Workflow baut nach Änderungen an `main`; alternativ kann `dist/` auf einem statischen HTTPS-Host veröffentlicht werden.

## Gastbeiträge (optional)

Fotos mit Fragen und einem kurzen Video von jemandem, der nicht mitspielt. Sie kommen in den normalen Fotostapel, stehen nicht im Punktestand, und alle dürfen raten. In der Erzählzeit spielt nur der Fernseher das Video; die Uhr läuft so lang wie das Video, Pausieren, +30 Sekunden und Weiter gelten wie immer. Die Inhalte liegen nie im Repo, sondern auf einem eigenen statischen Host (Vercel).

1. Einen lokalen Ordner mit Fotos, Videos und einer `gast.json` anlegen: `{ "name": "…", "photos": [{ "image": "foto.jpg", "video": "video.mov", "questions": [{ "text": "…", "options": ["…", "…", "…"], "correct": 0 }] }] }` (genau eine Frage pro Foto, `correct` ist 0, 1 oder 2; auch `mode` `multi` oder `truefalse` wie im Album, aber nicht „Wer hat dieses Foto gemacht?“).
2. `node scripts/guest-pack.mjs <ordner>` (macOS) verkleinert Fotos und Videos (720p) in den ignorierten Ordner `guest-pack/` und legt `vercel.json` (noindex) und `robots.txt` dazu.
3. In `guest-pack/`: `gh cfs -- npx vercel deploy --prod`. Danach die ausgegebene Adresse `https://<projekt>.vercel.app/<ordner>/pack.json` als Actions-Secret `GUEST_PACK_URL` speichern (`gh secret set GUEST_PACK_URL`).
4. Eingeschaltet wird das Ganze über `GUEST_ENABLED` in `src/guest.js` (Standard: aus). Die normale Demo zeigt nie Gastbeiträge.

Die Adresse ist nicht geheim, nur ungelistet: Sie steckt im gebauten JavaScript.

## Was bleibt privat?

Die Website besteht nur aus statischen Dateien. Die Spielleitung allein verwaltet Fragen, Antworten, Uhr und Punkte. Spielergeräte speichern ihre Alben und ihre lokale Wiederverbindungskennung in IndexedDB. Die Spielleitung speichert ihren Spielstand und die erhaltenen Alben ebenfalls lokal. Fotos gehen verschlüsselt über WebRTC an die Spielleitung; sie werden weder auf GitHub Pages noch beim Verbindungsdienst gespeichert. PeerJS Cloud und STUN helfen beim Verbindungsaufbau; wenn nötig, kann PeerJS den verschlüsselten Verkehr über einen öffentlichen TURN-Relay weiterleiten. Ohne Internet oder bei blockiertem WebRTC kann das Spiel scheitern. Teilt den Raumcode nur mit eurer Runde.