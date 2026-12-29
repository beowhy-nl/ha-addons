# Apps voor Home Assistant

Een verzameling apps (voorheen add-ons) voor Home Assistant. Elke app staat in
een eigen map met eigen documentatie.

| App | Wat het doet | Documentatie |
| --- | --- | --- |
| **Xtream Filter** | Filter tussen een IPTV-app en een Xtream-provider: je kiest welke categorieën de app te zien krijgt. Verkeer naar de provider gaat door een WireGuard-tunnel; video loopt nooit via Home Assistant. | [xtream_filter/DOCS.md](xtream_filter/DOCS.md) |
| **Jaarplaat** | Muziektijdlijn-spel: hoor een nummer en leg het op de goede plek in je tijdlijn. Iedereen speelt op de eigen telefoon. | [jaarplaat/DOCS.md](jaarplaat/DOCS.md) |

## Installeren

1. Ga in Home Assistant naar **Instellingen → Apps → App-winkel → ⋮ →
   Repositories** en voeg het adres van deze repository toe.
2. Kies de app die je wilt gebruiken, installeer hem en start hem.
3. Volg de stappen in de documentatie van die app.

De eerste installatie van Xtream Filter duurt een paar minuten, omdat de
WireGuard-client dan wordt gebouwd.

Deze repository heette eerder `ha-xtream-filter`. Heb je hem onder dat adres
toegevoegd, laat dat dan zo staan. Onder een ander adres ziet Home Assistant de
apps als nieuw en moet je ze opnieuw installeren en instellen.

## Ontwikkelen

Xtream Filter (Python):

```bash
pip install -r xtream_filter/requirements.txt pytest pytest-asyncio
```

```bash
pytest
```

Jaarplaat (Node.js 20 of nieuwer, zonder extra pakketten):

```bash
cd jaarplaat && npm test
```

Een app toevoegen doe je in een nieuwe map met een eigen `config.yaml`. Verhoog
bij elke wijziging het versienummer in die `config.yaml`; anders ziet Home
Assistant geen update.
