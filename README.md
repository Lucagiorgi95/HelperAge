# HelperAGE – coach per build order di Age of Empires IV

App desktop (Electron) che, quando AoE4 è aperto, mostra a sinistra un **pannello trasparente** con gli step
della tua build e ti avvisa con **suoni e voce** quando:

- smetti di produrre villager (il numero non sale da N secondi);
- hai villager inattivi;
- (facoltativo) accumuli risorse senza spenderle;
- cambia lo step della build.

## Avvio

```powershell
npm install
npm start
```

Primo utilizzo:

1. **AoE4 → Impostazioni → Grafica → Modalità finestra: Finestra senza bordi.** Con lo schermo intero esclusivo nessun overlay è visibile.
2. Avvia una partita contro l'IA, poi in HelperAGE apri **Lettura schermo** → *Cattura schermo* e passa al gioco entro 5 s.
3. Disegna i rettangoli su: numero villager, villager inattivi e, se vuoi, orologio e risorse. Premi **Testa lettura** e regola la soglia finché i valori sono corretti.
4. Nella scheda **Build** scegli o crea una build e premi *Usa in partita*.

La prima lettura scarica il modello OCR inglese (circa 10 MB); dopo viene messo in cache in `%APPDATA%\helperage\ocr-cache`.

## Condivisione delle build

Nell'editor premi **🔗 Condividi**: la build diventa un codice testuale `HAGE1-…` (JSON compresso) da incollare su Discord, Reddit o in chat.
Chi lo riceve usa **📥 Incolla codice** sotto la lista build: vede un'anteprima e la aggiunge alla propria libreria.
I codici importati vengono validati (solo campi noti, lunghezze limitate).

## Ripasso pre-partita

Il pulsante **🎓 Ripassa** apre due modalità:

- **Scorrimento**: la build avanza su un orologio simulato (1×–20×), con timeline cliccabile e voce facoltativa. Tasti: `←` `→`, `Spazio`.
- **Quiz**: vedi solo la condizione dello step, scopri la risposta (`Spazio`) e segna `1` lo sapevo / `2` da ripassare. Alla fine ottieni un punteggio e puoi ripetere solo gli errori.

I tempi degli step a villager sono stimati (~20 s per villager a partire da 6).

## Creare l'eseguibile

```powershell
npm run dist
```

In `dist/` trovi l'installer (`HelperAGE Setup x.y.z.exe`) e la versione portable (`HelperAGE x.y.z.exe`).
L'eseguibile non è firmato: al primo avvio Windows SmartScreen può mostrare un avviso.

### Build automatica (GitHub Actions)

Il workflow `.github/workflows/build.yml` compila gli exe su Windows:

- a ogni push su `main` e su ogni pull request gli exe sono scaricabili come **artifact** del run (tab *Actions*, conservati 14 giorni);
- pubblicando un tag `v*` viene creata una **GitHub Release** con installer e portable allegati. La versione dell'app viene presa dal tag:

```powershell
git tag v0.2.0
git push origin v0.2.0
```

I tag con un trattino (es. `v0.2.0-beta.1`) vengono pubblicati come pre-release.

## Scorciatoie predefinite (modificabili)

| Azione | Tasti |
|---|---|
| Step successivo / precedente | `Ctrl+Alt+→` / `Ctrl+Alt+←` |
| Mostra/nascondi overlay | `Ctrl+Alt+O` |
| Reset timer e build | `Ctrl+Alt+R` |

## Come funziona

| File | Ruolo |
|---|---|
| `src/gameDetector.js` | Controlla con `tasklist` se `RelicCardinal.exe` è in esecuzione |
| `src/foregroundWatcher.js` | Controlla quale finestra è in primo piano: overlay, lettura e avvisi sono attivi solo quando è il gioco |
| `src/vision.js` | Screenshot del monitor → ritaglio delle regioni → binarizzazione → OCR delle cifre (tesseract.js) |
| `src/coach.js` | Timer di partita, avanzamento automatico degli step (per villager, tempo o risorse lette dallo schermo), barra di avanzamento, logica degli avvisi |
| `src/main.js` | Finestre, overlay click-through sempre in primo piano, IPC, scorciatoie |
| `renderer/app` | Editor delle build, impostazioni avvisi, calibrazione |
| `renderer/app/extras.js` | Condivisione delle build tramite codice e ripasso pre-partita |
| `renderer/overlay` | Pannello in gioco, suoni (Web Audio) e voce (sintesi vocale di Windows) |

Dati salvati in `%APPDATA%\helperage\helperage.json`. Le build si importano ed esportano come JSON o come codice di condivisione.

### Formato di una build

```json
{
  "name": "Inglesi – Feudale veloce",
  "civ": "Inglesi",
  "villagerGoal": 100,
  "steps": [
    { "trigger": "villagers", "value": "8", "text": "Campo di raccolta legno", "food": 6, "wood": 2, "gold": 0, "stone": 0 },
    { "trigger": "time", "value": "4:30", "text": "Passa all'età feudale", "food": 10, "wood": 5, "gold": 4, "stone": 0 },
    { "trigger": "food", "value": "400", "text": "Hai il cibo per il passaggio d'età" },
    { "trigger": "manual", "value": "", "text": "Attacca quando hai 5 spearman" }
  ]
}
```

Campi della suddivisione villager (tutti facoltativi): `food`, `wood`, `gold`, `stone` e `build` (villager impegnati a costruire).

Valori di `trigger`: `villagers`, `time` (`m:ss`), `food`, `wood`, `gold`, `stone`, `manual`.

## Conformità

- **Solo lettura dei pixel dello schermo.** Nessun accesso alla memoria del gioco, nessuna modifica dei file, nessuna DLL iniettata: niente reverse engineering.
- **Nessun input automatico.** L'app non clicca e non preme tasti nel gioco; le scorciatoie globali sono registrate solo per HelperAGE.
- Gratuita, senza pubblicità, senza telemetria. Non usa loghi né asset di gioco.
- Gli strumenti di overlay per le build sono molto diffusi nella community, ma le politiche di Relic e Microsoft possono cambiare: controllale prima di usare l'app nelle partite classificate.

### Attribuzione (richiesta dalle regole se distribuisci l'app)

> Age of Empires IV © Microsoft Corporation. HelperAGE è stato creato secondo le Game Content Usage Rules di Microsoft e non è approvato da Microsoft né affiliato a Microsoft. https://www.xbox.com/en-US/developers/rules

Non usare “Age of Empires” nel nome dell'app in modo che sembri un prodotto ufficiale.
