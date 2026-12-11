# HelperAGE – coach per build order di Age of Empires IV

App desktop (Electron) che, quando AoE4 è aperto, mostra a sinistra un **pannello trasparente** con gli step
della tua build e ti avvisa con **suoni e voce** quando:

- smetti di produrre villager (il numero non sale da N secondi);
- hai villager inattivi;
- (facoltativo) accumuli risorse senza spenderle, tranne quella che la build ti fa accumulare per lo step successivo;
- stai per raggiungere il limite di popolazione e serve una casa (con la zona “Popolazione”);
- cambia lo step della build.

## Avvio

```powershell
npm install
npm start
```

Primo utilizzo:

1. **AoE4 → Impostazioni → Grafica → Modalità finestra: Finestra senza bordi.** Con lo schermo intero esclusivo nessun overlay è visibile.
2. Avvia una partita contro l'IA, poi in HelperAGE apri **Lettura schermo** → *Cattura schermo* e passa al gioco entro 5 s.
3. Disegna i rettangoli su: numero villager (solo il contatore dei villager, non la popolazione), villager inattivi e, se vuoi, popolazione (per l'avviso delle case), orologio e risorse. Premi **Testa lettura** e regola la soglia finché i valori sono corretti; se sbaglia una sola zona, regola la sua soglia nel risultato del test.
4. Nella scheda **Build** scegli o crea una build e premi *Usa in partita*.

La prima lettura scarica il modello OCR inglese (circa 10 MB); dopo viene messo in cache in `%APPDATA%\helperage\ocr-cache`.

## Condivisione delle build

Nell'editor premi **🔗 Condividi**: la build diventa un codice testuale `HAGE1-…` (JSON compresso) da incollare su Discord, Reddit o in chat.
Chi lo riceve usa **📥 Incolla build** sotto la lista build: vede un'anteprima e la aggiunge alla propria libreria.
I codici importati vengono validati (solo campi noti, lunghezze limitate).

### Build da aoe4guides.com

**📥 Incolla build** e **Importa file…** accettano anche il JSON esportato da [aoe4guides.com](https://aoe4guides.com) (formato usato anche da RTS Overlay):

- `villager_count` diventa la condizione "Villager ≥". Se il numero non sale rispetto allo step precedente si usa il `time` (serve la zona "Orologio"), altrimenti lo step è manuale.
- `resources` (`food`, `wood`, `gold`, `stone`, `builder`) diventa la distribuzione dei villager.
- Le icone nelle note (`@resource/sheep.webp@`, `@unit_worker/villager.webp@`…) diventano emoji o nomi leggibili; i passi vuoti vengono saltati.
- Descrizione, mappa, stagione, link alla fonte e al video finiscono nelle note della build.

## Ripasso pre-partita

Il pulsante **🎓 Ripassa** apre due modalità:

- **Scorrimento**: la build avanza su un orologio simulato (1×–20×), con timeline cliccabile e voce facoltativa. Tasti: `←` `→`, `Spazio`.
- **Quiz**: vedi solo la condizione dello step, scopri la risposta (`Spazio`) e segna `1` lo sapevo / `2` da ripassare. Alla fine ottieni un punteggio e puoi ripetere solo gli errori.

Ogni step può avere un **tempo previsto** (⏱ m:ss, l'orario della guida: le build importate da aoe4guides.com e aoe4guide.it lo tengono anche sugli step a villager). In partita l'overlay mostra accanto allo step se sei in anticipo o in ritardo; il ripasso usa questi tempi e stima solo quelli mancanti (~20 s per villager a partire da 6).

## Creare l'eseguibile

```powershell
npm run dist         # Windows: HelperAGE-x.y.z-setup.exe
npm run dist:linux   # Linux:   HelperAGE-x.y.z-linux-x86_64.AppImage
```

I pacchetti finiscono in `dist/`.

L'icona dell'app nasce da `build/icon.svg`: dopo averla modificata, `npm run icons` rigenera `build/icon.png`, `build/icon.ico` e `renderer/app/icon.png`.

### Firma del codice (Windows)

Senza firma, al primo avvio SmartScreen mostra un avviso ("Editore sconosciuto"). La firma è già predisposta in
`packaging/signing.cjs` e si attiva da sola quando ci sono le credenziali; senza credenziali la build resta non firmata.
`npm run signing:check` mostra quale firma verrà usata.

Su GitHub (Settings → Secrets and variables → Actions), una delle due:

- **Azure Artifact Signing** (ex Trusted Signing). Segreti `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`;
  variabili `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_TRUSTED_SIGNING_ACCOUNT`, `AZURE_TRUSTED_SIGNING_PROFILE`,
  `AZURE_TRUSTED_SIGNING_PUBLISHER` (il nome dell'editore, esattamente come nel certificato).
- **Certificato .pfx/.p12**: segreti `WIN_CSC_LINK` (file in base64) e `WIN_CSC_KEY_PASSWORD`.

Con la variabile `HELPERAGE_FORCE_SIGNING=1` la build fallisce se la firma manca, invece di pubblicare un installer non firmato.
Niente versione portable: l'app installata si aggiorna da sola (Impostazioni → Aggiornamenti) quando esce una nuova Release.
L'AppImage va compilata su Linux (o in CI): su Windows fallisce per i permessi sui collegamenti simbolici.

### Linux

AoE4 su Linux gira tramite Steam/Proton; HelperAGE lo riconosce cercando `RelicCardinal.exe` tra i processi (`ps`).

- L'overlay è **sempre attivo** (anche con il gioco chiuso o in secondo piano): spegnilo e riaccendilo con `Ctrl+Alt+O` o con il pulsante nell'app. La scelta resta valida finché non premi di nuovo il tasto.
- Funziona al meglio in una sessione **X11**. Su Wayland la cattura dello schermo passa dal portale di sistema (può chiedere il permesso) e le scorciatoie globali possono non funzionare: in quel caso usa il pulsante nell'app.
- L'overlay trasparente richiede un compositor attivo (presente di default in GNOME e KDE).

AppImage: `chmod +x HelperAGE-*.AppImage` e avviala.

### Build automatica (GitHub Actions)

Il workflow `.github/workflows/build.yml` compila in parallelo per Windows e Linux:

- a ogni push su `main` e su ogni pull request i pacchetti sono scaricabili come **artifact** del run (tab *Actions*, conservati 14 giorni);
- pubblicando un tag `v*` viene creata una **GitHub Release** con installer e AppImage allegati (più `latest.yml`, `latest-linux.yml` e i `.blockmap`, che servono all'aggiornamento automatico). La versione sta in `package.json` e il tag deve coincidere (altrimenti la build si ferma). Un solo comando aggiorna `package.json` e `package-lock.json`, crea il commit e il tag:

```powershell
npm version patch        # 0.2.2 -> 0.2.3 (minor: 0.3.0, major: 1.0.0)
git push --follow-tags   # pubblica il commit e il tag: parte la Release
```

I tag con un trattino (es. `v0.2.0-beta.1`) vengono pubblicati come pre-release.

## Matchup Galaxy

La tua civiltà al centro e le altre in orbita per durezza del duello, dal win rate reale ranked 1v1 di AoE4 World (con poche partite il valore si avvicina al 50%). Il piano di ogni matchup usa solo dati: la fase in cui ciascuna civiltà vince di più (win rate per durata della partita, lo stesso della scheda Età della Tier List) e la durata tipica del matchup; ogni frase cita il numero da cui nasce. Per le unità c'è il collegamento alla Counter Matrix con le due civiltà già scelte. La fascia si può correggere con la propria valutazione e ogni matchup ha le sue note.

**La tua civiltà e la tua lega** sono una scelta sola per tutta l'app (Matchup, Mappe, Tier List e Counter): cambiandole in una pagina cambiano ovunque. Con “Usa in partita” su una build, la civiltà della build diventa la tua.
Motore in `renderer/app/matchups.js`, test in `test/matchups.test.js`.

## Team Builder

Quali civiltà si abbinano meglio in squadra, con i dati di AoE4 World (2v2, 3v3 e 4v4 classificati):

- **sinergia di duo**: win rate della coppia nella stessa squadra (2v2) meno la media dei win rate 2v2 delle due civiltà; con poche partite conta meno;
- **indice di squadra**: forza media nella modalità + sinergia media delle coppie, solo dati misurati;
- **ruolo (stima, fuori dall'indice)**: Fianco (posizione esterna, la prima a essere attaccata: conta la forza nelle partite brevi) e Tasca (posizione centrale, protetta dai compagni: conta la forza nelle partite lunghe), dal win rate 1v1 per durata della partita. AoE4 World non pubblica dati per posizione: il ruolo serve solo a disporre nelle posizioni le civiltà scelte dall'indice ("Completa la squadra").
- **mappa** (facoltativa): con una mappa scelta la forza delle civiltà è il loro win rate su quella mappa nella modalità (con poche partite si avvicina alla forza generale); sinergia e ruoli restano generali, perché AoE4 World non li pubblica per mappa. La schermata confronta la squadra migliore per la mappa con quella migliore in generale.

Per 3v3 e 4v4 AoE4 World non pubblica statistiche di squadra: l'indice combina la forza delle civiltà nella modalità con le coppie del 2v2. Motore in `renderer/app/teams.js`, test in `test/teams.test.js`.

## Counter Matrix

Chi contrasta chi tra le unità terrestri da combattimento (navi, assedio e lavoratori esclusi), con le statistiche attuali di AoE4 World (data.aoe4world.com) e le regole di combattimento del gioco:

- danno per colpo = max(1, danno base + bonus contro le classi del bersaglio − armatura dello stesso tipo); DPS = danno × colpi per attacco ÷ intervallo;
- scontro a parità di risorse: chi ha più gittata tira mentre il nemico si avvicina, poi lo scambio segue la legge quadratica di Lanchester.

Non considera tecnologie del fabbro, abilità, kiting o unità di supporto. Filtri per età, civiltà tua e nemica, famiglia e nome; la composizione nemica restituisce le risposte migliori. Le **unità uniche** delle due civiltà sono valutate con lo stesso motore: la media degli scontri contro tutte le unità dell'altra parte, contro chi rendono e da cosa soffrono (per quelle nemiche: con cosa rispondere), con la descrizione di AoE4 World; dal dettaglio si apre ogni scontro. Il motore è in `renderer/app/combat.js`, i test in `test/combat.test.js`.

## Mappe

La scheda **Mappe** mostra il pool classificato di ogni modalità (1v1, 2v2, 3v3, 4v4) con i soli dati reali di AoE4 World:

- **la tua civiltà sul pool**: win rate su ogni mappa e differenza dalla sua media nella modalità, con le mappe dove rende di più e quelle dove rende di meno (utile per scegliere quali escludere in classificata);
- **civiltà sulla mappa scelta**: win rate, differenza dalla propria media ("vs media") e quota delle partite, ordinabili per *Favorite qui*, *Più forti* e *Più giocate*; la tua civiltà è la riga evidenziata;
- **scheda della mappa**: immagine, partite, durata mediana confrontata con le altre mappe del pool;
- **note personali** per ogni mappa, salvate sul computer.

Con poche partite il win rate si avvicina al 50% (come nella Tier List) e la differenza dalla media si avvicina a 0, così un caso fortunato non sembra un vantaggio. Le statistiche di tutte le mappe del pool si scaricano una alla volta con una pausa e restano in cache 24 ore.
Le immagini delle mappe sono uguali in tutte le modalità: l'elenco viene dalle pagine statistiche 1v1 (partite rapide e classificate) e si scaricano solo quelle delle mappe mostrate.

Le mappe di AoE4 si generano a caso a ogni partita e le posizioni delle risorse non sono pubblicate: per questo la pagina non mostra disposizioni stimate.
Calcoli in `renderer/app/mapstats.js`, test in `test/mapstats.test.js`.

## Scorciatoie predefinite (modificabili)

| Azione | Tasti |
|---|---|
| Step successivo / precedente | `Ctrl+Alt+→` / `Ctrl+Alt+←` |
| Mostra/nascondi overlay | `Ctrl+Alt+O` |
| Reset timer e build | `Ctrl+Alt+R` |

## Come funziona

| File | Ruolo |
|---|---|
| `src/gameDetector.js` | Controlla se `RelicCardinal.exe` è in esecuzione (`tasklist` su Windows, `ps` su Linux) |
| `src/foregroundWatcher.js` | Solo Windows: controlla quale finestra è in primo piano (PowerShell), così overlay, lettura e avvisi sono attivi solo quando è il gioco |
| `src/screenStream.js` + `renderer/capture` | Flusso video dello schermo a 1 fps (aperto solo con il gioco in primo piano): a ogni lettura ritaglia solo le zone calibrate, senza screenshot completi |
| `src/vision.js` | Ritagli delle regioni → binarizzazione → OCR delle cifre (tesseract.js); salta l'OCR se la zona non è cambiata |
| `src/coach.js` | Timer di partita, avanzamento automatico degli step (per villager, tempo o risorse lette dallo schermo), barra di avanzamento, logica degli avvisi |
| `src/main.js` | Finestre, overlay click-through sempre in primo piano, IPC, scorciatoie |
| `renderer/app` | Editor delle build, impostazioni avvisi, calibrazione |
| `renderer/app/extras.js` | Condivisione delle build tramite codice e ripasso pre-partita |
| `renderer/app/buildFormat.js` | Validazione delle build e conversione dai formati aoe4guides.com e aoe4guide.it (usato da finestra e processo principale) |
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
- Gratuita, senza pubblicità, senza telemetria. Non usa loghi del gioco; le bandiere delle civiltà in Matchup Galaxy sono contenuti di Age of Empires IV usati secondo le Game Content Usage Rules di Microsoft.
- Connessioni di rete: le statistiche pubbliche di [AoE4 World](https://aoe4world.com) per Matchup Galaxy, Tier List, Counter Matrix, Team Builder e Mappe (una sola cache, salvata per 24 ore; icone delle unità e immagini delle mappe restano su disco, “Aggiorna” al massimo ogni 10 minuti) e il controllo degli aggiornamenti su GitHub. Non invia dati su di te.
- Gli strumenti di overlay per le build sono molto diffusi nella community, ma le politiche di Relic e Microsoft possono cambiare: controllale prima di usare l'app nelle partite classificate.

### Attribuzione (richiesta dalle regole se distribuisci l'app)

> Age of Empires IV © Microsoft Corporation. HelperAGE è stato creato secondo le Game Content Usage Rules di Microsoft e non è approvato da Microsoft né affiliato a Microsoft. https://www.xbox.com/en-US/developers/rules

Non usare “Age of Empires” nel nome dell'app in modo che sembri un prodotto ufficiale.
