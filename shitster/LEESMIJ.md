# Shitster

Hoor een nummer en leg het op de goede plek in je tijdlijn. Iedereen speelt op de eigen telefoon, zonder kaartjes en zonder app te installeren.

Liever op Home Assistant? Zie [DOCS.md](DOCS.md).

## Starten op een computer

1. Installeer eenmalig [Node.js](https://nodejs.org) (versie 20 of nieuwer) op een computer in je wifi.
2. Download deze repository (op GitHub: **Code > Download ZIP**), pak hem uit, open de map `shitster` en dubbelklik op `start.bat` (Windows). Op een Mac of Linux: `sh start.sh`.
3. Vraagt Windows om toegang voor het netwerk? Kies **Particuliere netwerken** toestaan, anders kunnen telefoons er niet bij.
4. Open op de telefoon van de spelleider het adres dat in het venster staat, bijvoorbeeld `http://192.168.1.20:3000`.

Dat apparaat speelt de muziek af. Koppel hem eventueel aan een speaker. Laat de computer aan zolang jullie spelen.

## Spelen

1. Plak een link naar een openbare Deezer-playlist, of een lijst met regels als `Doe Maar - De bom (1982)`. Zo'n lijst kun je door een AI laten maken.
   Eerder gekozen Deezer-playlists (de laatste 30) staan onder het invoerveld.
2. Kies het aantal kaarten om te winnen en eventueel een timer, en tik op **Spel klaarzetten**.
3. De anderen scannen de QR en vullen een naam in. Een team gebruikt samen een telefoon.
4. Zodra er genoeg nummers klaarstaan, kun je starten. De rest wordt tijdens het spel opgezocht.
5. Wie aan de beurt is, start het nummer op de eigen telefoon en geeft daarna de beurt door. De muziek komt uit het apparaat van de spelleider. Speelt de spelleider niet mee, dan toont dat apparaat een groot overzicht met de stand, bijvoorbeeld op een laptop of tv. Onder **Bediening** kan de spelleider ingrijpen als een speler wegvalt.
6. Na afloop kiest de spelleider **Nog een keer** (zelfde playlist) of **Andere playlist**. De spelers blijven in het spel en hoeven niet opnieuw te scannen.

| Munten | |
| --- | --- |
| Begin | 2 per speler, maximaal 5 |
| Verdienen | Artiest en titel hardop goed noemen; een ander keurt het goed na de onthulling |
| Ander nummer | 1 munt |
| Uitdagen | 1 munt op een andere plek, binnen 20 seconden. Goed? Dan is de kaart voor jou |
| Kaart kopen | 3 munten |

## Goed om te weten

- Leuk nummer gehoord? Tik na de onthulling op de tegel met de albumhoes of op het Spotify-logo. Spotify opent dan met een zoekopdracht, in de app of een nieuw venster. Het Deezer-logo opent het nummer in Deezer.
- Van elk nummer klinkt een fragment van 30 seconden. Deezer staat dat toe voor niet-commercieel gebruik in familiekring.
- Een nummer doet alleen mee als het jaar voldoende bevestigd is. Twijfelgevallen kan de spelleider voor de start zelf nakijken.
- Uit lange lijsten kiest het spel willekeurig 150 nummers.

## Voor wie wil sleutelen

- `npm test` test de spelregels en het inlezen van lijsten.
- Omgevingsvariabelen: `PORT` (standaard 3000), `PUBLIC_URL` (vast adres in de QR), `HOST_PASSWORD` (spelleiderswachtwoord) en `DATA_DIR` (map voor gevonden jaartallen en eerdere playlists).
- Docker: `docker build -t shitster . && docker run --init -p 3080:3000 -v shitster:/data -e HOST_PASSWORD=... shitster`
- QR-codes: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), MIT-licentie.
