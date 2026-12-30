# Shitster op Home Assistant

## Installeren

1. Ga in Home Assistant naar **Instellingen > Apps > App-winkel**. Staat deze repository er nog niet bij? Kies rechtsboven bij de drie puntjes **Repositories** en voeg het adres van deze repository toe.
2. Staat **Shitster** nog niet in de winkel? Kies bij de drie puntjes **Controleren op updates** en ververs de pagina.
3. Open **Shitster**, kies **Installeren** en daarna **Starten**.
4. Open op de telefoon van de spelleider `http://<IP-adres van Home Assistant>:3080`.

Gebruik het IP-adres en niet `homeassistant.local`: de QR neemt het adres over waarmee je het spel opent, en sommige telefoons kennen `.local` niet.

Staat de app niet in de winkel? Ververs met Ctrl+F5. Helpt dat niet, kijk dan bij **Instellingen > Systeem > Logboeken > Supervisor**.

## Instellingen

- **Spelleiderswachtwoord:** nodig om een spel klaar te zetten. Meespelen gaat zonder wachtwoord. Laat je het leeg, dan kan iedereen die het adres kent een spel klaarzetten, ook via internet.
- **Adres in de QR:** alleen nodig als de QR een verkeerd adres toont.
- **Poort:** standaard 3080, aan te passen bij Netwerk.

Start de app opnieuw na een wijziging.

## Ook bij vrienden thuis, via Cloudflare

1. Kies of je een **spelleiderswachtwoord** wilt. Zonder wachtwoord kunnen vrienden ook zelf een spel klaarzetten. Start Shitster opnieuw als je dit wijzigt.
2. Voeg bij de app **Cloudflared** een adres toe. Gebruik een eigen subdomein:

   ```yaml
   additional_hosts:
     - hostname: muziek.jouwdomein.nl
       service: http://homeassistant:3080
   ```

   `homeassistant` is de vaste interne naam waaronder apps Home Assistant bereiken; vul hier dus niet je eigen hostnaam in. Heb je bij Netwerk een andere poort gekozen, gebruik dan die in plaats van 3080.

   Laat adressen die er al staan gewoon staan. Zet `disableChunkedEncoding` niet aan.
3. Start Cloudflared opnieuw. Toegang van buiten tot Home Assistant valt dan heel even weg.
4. Open `https://muziek.jouwdomein.nl` op de telefoon van de spelleider. De QR gebruikt dat adres vanzelf.

Heb je bij Cloudflared een `tunnel_token` ingevuld? Dan beheer je de adressen in het Cloudflare-dashboard. Voeg daar bij je tunnel hetzelfde adres en dezelfde service toe.

Het adres is dan voor iedereen op internet te openen. Het geeft geen toegang tot Home Assistant.

- **Met wachtwoord:** alleen wie het kent, kan een spel klaarzetten. Te veel pogingen worden geblokkeerd.
- **Zonder wachtwoord:** iedereen met het adres kan een spel klaarzetten (hoogstens 20 per uur per adres) en ziet de eerder gekozen playlists. Playlists uit die lijst halen kan dan alleen in je eigen netwerk.

Houd het bij familie en vrienden: Deezer staat de fragmenten alleen toe voor niet-commercieel gebruik in familiekring.

## Telefoons wakker houden

Open je het spel via een `https://`-adres, dan gaan telefoons tijdens het spel niet vanzelf op slot. Een iPhone doet dit na de eerste tik op het scherm. Na de uitslag, of na een kwartier zonder dat er iets gebeurt, mag de telefoon weer slapen.

Via `http://` met het IP-adres staan browsers dit niet toe. Zet dan de schermvergrendeling van de telefoon tijdelijk langer. In de energiebesparende stand kan de telefoon het ook weigeren.

## Zien wie er speelt

In het tabblad **Logboek** van de app staat wanneer een spel start, met welke spelers en playlist, en wie er wint:

```
29-12-2026 21:40  Spel ABCD gestart met Jan, Piet, Kees (Hollandse Hits)
29-12-2026 22:15  Spel ABCD gewonnen door Piet (10 kaarten)
```

## Bijwerken

Een nieuwe versie verschijnt vanzelf bij **Instellingen**. Kies daar **Bijwerken**. Eerder gekozen playlists, gevonden jaartallen en instellingen blijven bewaard. Een spel dat bezig is, stopt bij een herstart.
