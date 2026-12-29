# Jaarplaat op Home Assistant

## Installeren

1. Ga in Home Assistant naar **Instellingen > Apps > App-winkel**. Staat deze repository er nog niet bij? Kies rechtsboven bij de drie puntjes **Repositories** en voeg het adres van deze repository toe.
2. Staat **Jaarplaat** nog niet in de winkel? Kies bij de drie puntjes **Controleren op updates** en ververs de pagina.
3. Open **Jaarplaat**, kies **Installeren** en daarna **Starten**.
4. Open op de telefoon van de spelleider `http://<IP-adres van Home Assistant>:3080`.

Gebruik het IP-adres en niet `homeassistant.local`: de QR neemt het adres over waarmee je het spel opent, en sommige telefoons kennen `.local` niet.

Staat de app niet in de winkel? Ververs met Ctrl+F5. Helpt dat niet, kijk dan bij **Instellingen > Systeem > Logboeken > Supervisor**.

## Instellingen

- **Spelleiderswachtwoord:** nodig om een spel klaar te zetten. Meespelen gaat zonder wachtwoord. Leeg laten kan als je alleen thuis speelt.
- **Adres in de QR:** alleen nodig als de QR een verkeerd adres toont.
- **Poort:** standaard 3080, aan te passen bij Netwerk.

Start de app opnieuw na een wijziging.

## Ook bij vrienden thuis, via Cloudflare

1. Stel eerst een **spelleiderswachtwoord** in en start Jaarplaat opnieuw. Zonder wachtwoord weigert het spel via internet.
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

Het adres is dan voor iedereen op internet te openen. Een spel klaarzetten kan alleen met het wachtwoord, en te veel pogingen worden geblokkeerd. Het geeft geen toegang tot Home Assistant. Houd het bij familie en vrienden: Deezer staat de fragmenten alleen toe voor niet-commercieel gebruik in familiekring.

## Bijwerken

Een nieuwe versie verschijnt vanzelf bij **Instellingen**. Kies daar **Bijwerken**. Eerder gekozen playlists, gevonden jaartallen en instellingen blijven bewaard. Een spel dat bezig is, stopt bij een herstart.
